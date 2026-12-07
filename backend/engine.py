# -*- coding: utf-8 -*-
"""Background study engine for the SuperStar desktop app.

This module reuses the upstream Chaoxing API implementation but adds:
  * a thread-safe, serialisable run state for the Electron UI
  * cooperative cancellation for every long-running operation
  * per-video / per-question progress callbacks
  * automatic sign-in and desktop notifications
"""
from __future__ import annotations

import math
import threading
import time
import traceback
from concurrent.futures import ThreadPoolExecutor, as_completed
from typing import Any, Optional

from loguru import logger

from api.base import Chaoxing, StudyResult
from api.live import Live
from api.notification import NotificationFactory

TASK_LABELS = {
    "video": "视频",
    "document": "文档",
    "workid": "章节测验",
    "read": "阅读",
    "live": "直播",
}

COURSE_STATUS = {"pending", "running", "success", "partial", "failed", "skipped", "cancelled"}
CHAPTER_STATUS = {"pending", "running", "success", "skipped", "failed", "not_open", "cancelled"}
TASK_STATUS = {"pending", "running", "success", "failed", "skipped", "cancelled"}


def _now() -> float:
    return time.time()


class RunState:
    """Serialisable state for one study run."""

    def __init__(self, study_settings: dict, courses: list[dict]):
        self.id = f"run-{int(_now())}"
        self.lock = threading.RLock()
        self.cancel_event = threading.Event()
        self.running = True
        self.stopping = False
        self.started_at = _now()
        self.finished_at: Optional[float] = None
        self.study_settings = dict(study_settings)
        self.course_order: list[str] = []
        self.courses: dict[str, dict] = {}
        self.active_tasks: dict[str, dict] = {}
        self.signins: list[dict] = []
        self.errors: list[str] = []
        self.current_course_id: Optional[str] = None
        self.thread: Optional[threading.Thread] = None

        for course in courses:
            cid = str(course.get("courseId") or course.get("id") or "")
            if not cid:
                continue
            if cid in self.courses:
                continue
            self.course_order.append(cid)
            self.courses[cid] = {
                "courseId": cid,
                "title": course.get("title") or f"课程 {cid}",
                "teacher": course.get("teacher") or "",
                "clazzId": course.get("clazzId") or "",
                "cpi": course.get("cpi") or "",
                "status": "pending",
                "chapterTotal": 0,
                "chapterDone": 0,
                "chapterFailed": 0,
                "taskTotal": 0,
                "taskDone": 0,
                "taskFailed": 0,
                "progress": 0.0,
                "message": "等待开始",
                "startedAt": None,
                "finishedAt": None,
                "chapters": {},
            }

    # ------------------------------------------------------------------
    def snapshot(self, detail: bool = False) -> dict:
        with self.lock:
            courses = []
            completed = failed = 0
            total_chapters = done_chapters = failed_chapters = 0
            total_tasks = done_tasks = failed_tasks = 0
            for cid in self.course_order:
                course = self.courses[cid]
                summary = {k: v for k, v in course.items() if k != "chapters"}
                if detail:
                    summary["chapters"] = list(course["chapters"].values())
                courses.append(summary)
                if summary["status"] in {"success", "skipped"}:
                    completed += 1
                elif summary["status"] in {"failed", "partial", "cancelled"}:
                    failed += 1
                total_chapters += summary.get("chapterTotal", 0)
                done_chapters += summary.get("chapterDone", 0)
                failed_chapters += summary.get("chapterFailed", 0)
                total_tasks += summary.get("taskTotal", 0)
                done_tasks += summary.get("taskDone", 0)
                failed_tasks += summary.get("taskFailed", 0)

            progress = (done_chapters / total_chapters * 100.0) if total_chapters else 0.0
            active = sorted(self.active_tasks.values(), key=lambda x: x.get("startedAt") or 0)
            current = self.courses.get(self.current_course_id or "", None)
            return {
                "id": self.id,
                "running": self.running,
                "stopping": self.stopping,
                "startedAt": self.started_at,
                "finishedAt": self.finished_at,
                "elapsed": ((self.finished_at or _now()) - self.started_at) if self.started_at else 0,
                "settings": self.study_settings,
                "courses": courses,
                "activeTasks": active,
                "signins": list(self.signins),
                "errors": list(self.errors[-20:]),
                "currentCourse": {
                    "courseId": current["courseId"],
                    "title": current["title"],
                    "status": current["status"],
                } if current else None,
                "stats": {
                    "progress": round(progress, 2),
                    "totalCourses": len(self.course_order),
                    "completedCourses": completed,
                    "failedCourses": failed,
                    "totalChapters": total_chapters,
                    "completedChapters": done_chapters,
                    "failedChapters": failed_chapters,
                    "totalTasks": total_tasks,
                    "completedTasks": done_tasks,
                    "failedTasks": failed_tasks,
                    "runningTasks": len(active),
                    "speed": self.study_settings.get("speed", 2.0),
                },
            }

    # ------------------------------------------------------------------
    def _course(self, course_id: str) -> dict:
        return self.courses[course_id]

    def _touch_course(self, course: dict):
        done = failed = 0
        task_total = task_done = task_failed = 0
        for chapter in course["chapters"].values():
            if chapter["status"] in {"success", "skipped"}:
                done += 1
            elif chapter["status"] in {"failed", "not_open"}:
                failed += 1
            for task in chapter.get("tasks", []):
                task_total += 1
                if task["status"] in {"success", "skipped"}:
                    task_done += 1
                elif task["status"] == "failed":
                    task_failed += 1
        course["chapterDone"] = done
        course["chapterFailed"] = failed
        course["taskTotal"] = task_total
        course["taskDone"] = task_done
        course["taskFailed"] = task_failed
        total = course.get("chapterTotal") or len(course["chapters"])
        course["progress"] = round((done / total * 100.0) if total else 0.0, 2)
        if course["status"] == "running":
            if failed:
                course["status"] = "partial" if done else "failed"
            elif total and done >= total:
                course["status"] = "success"

    def _set_course(self, course: dict, status: str, message: str = ""):
        course["status"] = status
        if message:
            course["message"] = message
        if status == "running" and not course.get("startedAt"):
            course["startedAt"] = _now()
        if status in {"success", "partial", "failed", "skipped", "cancelled"}:
            course["finishedAt"] = _now()
            course["progress"] = 100.0 if status == "success" else course["progress"]
        self.current_course_id = course["courseId"] if status == "running" else self.current_course_id

    def _set_chapter(self, chapter: dict, status: str, message: str = ""):
        chapter["status"] = status
        if message:
            chapter["message"] = message
        if status == "running" and not chapter.get("startedAt"):
            chapter["startedAt"] = _now()
        if status in {"success", "skipped", "failed", "not_open", "cancelled"}:
            chapter["finishedAt"] = _now()

    def _set_task(self, task: dict, status: str, message: str = "", progress: Optional[float] = None):
        task["status"] = status
        if message:
            task["message"] = message
        if progress is not None:
            task["progress"] = round(max(0.0, min(100.0, progress)), 2)
        if status == "running" and not task.get("startedAt"):
            task["startedAt"] = _now()
        if status in {"success", "failed", "skipped", "cancelled"}:
            task["finishedAt"] = _now()
            if status == "success":
                task["progress"] = 100.0
        key = task["_key"]
        if status == "running":
            self.active_tasks[key] = self._public_task(task, course_id=task.get("_courseId", ""))
        elif key in self.active_tasks:
            self.active_tasks.pop(key, None)

    @staticmethod
    def _public_task(task: dict, course_id: str = "") -> dict:
        return {
            "key": task.get("_key"),
            "courseId": course_id or task.get("_courseId", ""),
            "courseTitle": task.get("_courseTitle", ""),
            "chapterTitle": task.get("_chapterTitle", ""),
            "type": task.get("type", ""),
            "typeLabel": TASK_LABELS.get(task.get("type", ""), "任务"),
            "title": task.get("title", ""),
            "status": task.get("status", "pending"),
            "progress": task.get("progress", 0.0),
            "message": task.get("message", ""),
            "startedAt": task.get("startedAt"),
        }


class StudyEngine:
    """Runs courses on a background thread and exposes a snapshot to the UI."""

    def __init__(self, cx: Chaoxing, courses: list[dict], study_settings: dict,
                 notification_conf: dict | None = None):
        self.cx = cx
        self.courses = courses
        self.study_settings = study_settings
        self.notification_conf = notification_conf or {}
        self.state = RunState(study_settings, courses)

    # ------------------------------------------------------------------
    def start(self) -> dict:
        self.state.thread = threading.Thread(target=self._run, name="study-run", daemon=True)
        self.state.thread.start()
        return self.state.snapshot()

    def stop(self) -> dict:
        with self.state.lock:
            if not self.state.running:
                return self.state.snapshot()
            self.state.stopping = True
            self.state.cancel_event.set()
        logger.warning("已请求停止学习任务，正在安全退出...")
        return self.state.snapshot()

    def snapshot(self, detail: bool = False) -> dict:
        return self.state.snapshot(detail=detail)

    # ------------------------------------------------------------------
    def _run(self):
        state = self.state
        try:
            if self.study_settings.get("auto_sign"):
                self._auto_sign()
            for cid in state.course_order:
                if state.cancel_event.is_set():
                    break
                course = state.courses[cid]
                with state.lock:
                    state._set_course(course, "running", "开始学习")
                try:
                    self._run_course(course)
                except Exception as exc:
                    logger.exception("课程学习异常: {}", exc)
                    with state.lock:
                        state.errors.append(f"{course['title']}: {exc}")
                        state._set_course(course, "failed", f"异常: {exc}")
                finally:
                    with state.lock:
                        state._touch_course(course)
                        if course["status"] == "running":
                            state._set_course(course, "success", "课程任务已完成")
                        course["finishedAt"] = course["finishedAt"] or _now()
            if state.cancel_event.is_set():
                for cid in state.course_order:
                    course = state.courses[cid]
                    if course["status"] in {"pending", "running"}:
                        with state.lock:
                            state._set_course(course, "cancelled", "已手动停止")
        except Exception as exc:
            logger.exception("学习任务异常: {}", exc)
            with state.lock:
                state.errors.append(str(exc))
                state.running = False
                state.finished_at = _now()
        finally:
            with state.lock:
                state.running = False
                state.stopping = False
                state.finished_at = _now()
                state.active_tasks.clear()
                if state.current_course_id:
                    state.current_course_id = None
            snap = state.snapshot()
            stats = snap["stats"]
            if state.cancel_event.is_set():
                msg = f"学习任务已停止：完成 {stats['completedChapters']}/{stats['totalChapters']} 章节"
            else:
                msg = (f"学习任务完成：{stats['completedCourses']}/{stats['totalCourses']} 门课程，"
                       f"{stats['completedChapters']}/{stats['totalChapters']} 个章节")
            logger.info(msg)
            self._notify(msg)

    # ------------------------------------------------------------------
    def _run_course(self, course: dict):
        state = self.state
        cx = self.cx
        logger.info("开始学习课程: {}", course["title"])
        point_data = cx.get_course_point(course["courseId"], course["clazzId"], course["cpi"])
        points = point_data.get("points") or []
        with state.lock:
            course["chapterTotal"] = len(points)
            course["chapters"] = {}
            for point in points:
                course["chapters"][str(point["id"])] = {
                    "id": str(point["id"]),
                    "title": point.get("title") or "",
                    "jobCount": point.get("jobCount", 1),
                    "has_finished": bool(point.get("has_finished")),
                    "need_unlock": bool(point.get("need_unlock")),
                    "status": "pending",
                    "message": "",
                    "startedAt": None,
                    "finishedAt": None,
                    "tasks": [],
                }
            state._touch_course(course)
        logger.info("课程「{}」共 {} 个章节", course["title"], len(points))

        jobs = max(1, int(self.study_settings.get("jobs", 2)))
        with ThreadPoolExecutor(max_workers=jobs, thread_name_prefix="chapter") as executor:
            futures = {
                executor.submit(self._run_chapter, course, point): point
                for point in points
            }
            for future in as_completed(futures):
                point = futures[future]
                try:
                    future.result()
                except Exception as exc:
                    logger.exception("章节处理异常 {}: {}", point.get("title"), exc)
                    with state.lock:
                        chapter = course["chapters"].get(str(point["id"]))
                        if chapter:
                            state._set_chapter(chapter, "failed", f"异常: {exc}")
                        state.errors.append(f"{course['title']} / {point.get('title')}: {exc}")
                with state.lock:
                    state._touch_course(course)
                logger.info("课程「{}」进度 {}/{}", course["title"], course["chapterDone"],
                            course["chapterTotal"])

        with state.lock:
            state._touch_course(course)
            if state.cancel_event.is_set():
                state._set_course(course, "cancelled", "已手动停止")
            elif course["chapterFailed"]:
                state._set_course(course, "partial", "部分章节未完成")
            else:
                state._set_course(course, "success", "课程任务已完成")

    # ------------------------------------------------------------------
    def _run_chapter(self, course: dict, point: dict):
        state = self.state
        chapter = course["chapters"][str(point["id"])]
        with state.lock:
            state._set_chapter(chapter, "running", "正在读取任务点")
        logger.info("当前章节: {}", point.get("title"))

        if point.get("has_finished") and not self.study_settings.get("redo_finished"):
            with state.lock:
                state._set_chapter(chapter, "success", "此前已完成")
            logger.info("章节「{}」已完成，跳过", point.get("title"))
            return "success"

        max_tries = int(self.study_settings.get("max_tries", 5))
        notopen_action = self.study_settings.get("notopen_action", "retry")
        last_status = "failed"
        for attempt in range(1, max_tries + 1):
            if state.cancel_event.is_set():
                with state.lock:
                    state._set_chapter(chapter, "cancelled", "已手动停止")
                return "cancelled"
            try:
                status, detail = self._run_chapter_once(course, point, chapter)
            except Exception as exc:
                logger.exception("章节任务异常 {}: {}", point.get("title"), exc)
                status, detail = "failed", str(exc)
            last_status = status
            if status in {"success", "skipped", "cancelled"}:
                with state.lock:
                    state._set_chapter(chapter, status,
                                       detail or ("已完成" if status == "success" else "已跳过"))
                    state._touch_course(course)
                return status
            if status == "not_open" and notopen_action == "continue":
                with state.lock:
                    state._set_chapter(chapter, "skipped", "章节未开放，已跳过")
                    state._touch_course(course)
                logger.warning("章节未开放，已跳过: {}", point.get("title"))
                return "skipped"
            if attempt < max_tries:
                delay = min(20, 2 * attempt)
                logger.warning("章节「{}」第 {}/{} 次失败（{}），{} 秒后重试",
                               point.get("title"), attempt, max_tries, detail or status, delay)
                with state.lock:
                    state._set_chapter(chapter, "pending", f"第 {attempt} 次失败，{delay}s 后重试")
                state.cancel_event.wait(delay)

        with state.lock:
            state._set_chapter(chapter, "failed", "达到最大重试次数")
            state._touch_course(course)
        logger.error("章节「{}」达到最大重试次数，标记为失败", point.get("title"))
        return last_status

    def _run_chapter_once(self, course: dict, point: dict, chapter: dict) -> tuple[str, str]:
        state = self.state
        cx = self.cx
        jobs, job_info = cx.get_job_list(course, point)
        if job_info.get("notOpen", False):
            return "not_open", "章节未开放"

        if self.study_settings.get("redo_finished") and point.get("has_finished"):
            jobs = [j for j in jobs if j.get("type") == "workid"]
            if not jobs:
                return "skipped", "重做模式下没有测验任务"

        if not jobs:
            return "success", "没有未完成的任务点"

        with state.lock:
            chapter["tasks"] = []
            for job in jobs:
                chapter["tasks"].append(self._new_task(course, chapter, job))
            state._touch_course(course)
            state._set_chapter(chapter, "running", f"共 {len(jobs)} 个任务点")

        concurrency = max(1, min(int(self.study_settings.get("task_concurrency", 3)), len(jobs)))
        results: list[str] = []
        with ThreadPoolExecutor(max_workers=concurrency, thread_name_prefix="task") as executor:
            futures = [
                executor.submit(self._run_task, course, chapter, chapter["tasks"][idx], jobs[idx], job_info)
                for idx in range(len(jobs))
            ]
            for future in as_completed(futures):
                try:
                    results.append(future.result())
                except Exception as exc:
                    logger.exception("任务点处理异常: {}", exc)
                    results.append("failed")
                with state.lock:
                    state._touch_course(course)

        if state.cancel_event.is_set():
            return "cancelled", "已手动停止"
        if "failed" in results:
            return "failed", "存在失败的任务点"
        if all(r in {"success", "skipped", "cancelled"} for r in results):
            return "success", "所有任务点已完成"
        return "failed", "任务点未全部完成"

    def _new_task(self, course: dict, chapter: dict, job: dict) -> dict:
        job_type = job.get("type", "")
        title = job.get("name") or job.get("title") or TASK_LABELS.get(job_type, "任务")
        key = f"{course['courseId']}:{chapter['id']}:{job.get('jobid') or job.get('objectid') or title}"
        return {
            "_key": key,
            "_courseId": course["courseId"],
            "_courseTitle": course["title"],
            "_chapterTitle": chapter["title"],
            "type": job_type,
            "jobid": job.get("jobid", ""),
            "title": title,
            "status": "pending",
            "progress": 0.0,
            "message": "等待处理",
            "startedAt": None,
            "finishedAt": None,
        }

    # ------------------------------------------------------------------
    def _run_task(self, course: dict, chapter: dict, task: dict, job: dict, job_info: dict) -> str:
        state = self.state
        cx = self.cx
        with state.lock:
            state._set_task(task, "running", "开始处理")
            state._touch_course(course)
        logger.info("开始任务点 [{}] {}", TASK_LABELS.get(job.get("type"), job.get("type")), task["title"])

        def progress_cb(payload: dict):
            if not isinstance(payload, dict):
                return
            message = payload.get("message") or task.get("message", "")
            progress = payload.get("progress")
            with state.lock:
                if state.cancel_event.is_set():
                    return
                state._set_task(task, "running", message, progress)
                state.active_tasks[task["_key"]] = state._public_task(task, course_id=course["courseId"])

        try:
            job_type = job.get("type")
            if job_type == "video":
                result = cx.study_video(
                    course, job, job_info, _speed=self.study_settings.get("speed", 2.0),
                    _type="Video", _progress_cb=progress_cb, _stop_event=state.cancel_event,
                )
                if result.is_failure() and not result.is_cancelled():
                    logger.warning("视频任务失败，尝试按音频任务处理: {}", task["title"])
                    result = cx.study_video(
                        course, job, job_info, _speed=self.study_settings.get("speed", 2.0),
                        _type="Audio", _progress_cb=progress_cb, _stop_event=state.cancel_event,
                    )
            elif job_type == "document":
                result = cx.study_document(course, job)
            elif job_type == "workid":
                result = cx.study_work(course, job, job_info,
                                       _progress_cb=progress_cb, _stop_event=state.cancel_event)
            elif job_type == "read":
                result = cx.study_read(course, job, job_info)
            elif job_type == "live":
                result = self._run_live(course, job, job_info, progress_cb)
            else:
                logger.error("未知任务类型: {}", job_type)
                result = StudyResult.ERROR
        except Exception as exc:
            logger.exception("任务点异常 {}: {}", task["title"], exc)
            result = StudyResult.ERROR

        with state.lock:
            if result.is_cancelled():
                state._set_task(task, "cancelled", "已手动停止")
            elif result.is_success():
                state._set_task(task, "success", "任务完成")
            else:
                state._set_task(task, "failed", "任务失败")
            state._touch_course(course)
        logger.info("任务点结束 [{}] {} -> {}", TASK_LABELS.get(job.get("type", ""), job.get("type", "")),
                    task["title"], result.name)
        return "cancelled" if result.is_cancelled() else ("success" if result.is_success() else "failed")

    # ------------------------------------------------------------------
    def _run_live(self, course: dict, job: dict, job_info: dict, progress_cb) -> StudyResult:
        state = self.state
        cx = self.cx
        try:
            defaults = {
                "userid": cx.get_uid(),
                "clazzId": course.get("clazzId"),
                "knowledgeid": job_info.get("knowledgeid"),
            }
            live = Live(attachment=job, defaults=defaults, course_id=course.get("courseId"))
            status = live.get_status()
            duration = 0
            try:
                duration = int(status.get("temp", {}).get("data", {}).get("duration", 0) or 0)
            except Exception:
                duration = 0
            if not duration:
                duration = 30 * 60
            speed = float(self.study_settings.get("speed", 1.0) or 1.0)
            total_minutes = max(1, math.ceil(duration / speed / 60))
            logger.info("直播「{}」预计需要 {} 分钟（{} 倍速）", live.name, total_minutes, speed)
            for index in range(total_minutes):
                if state.cancel_event.is_set():
                    return StudyResult.CANCELLED
                live.do_finish()
                progress_cb({
                    "kind": "task_progress",
                    "progress": (index + 1) / total_minutes * 100.0,
                    "message": f"已观看 {index + 1}/{total_minutes} 分钟",
                })
                if index + 1 < total_minutes:
                    state.cancel_event.wait(max(1.0, 59 / speed))
            return StudyResult.SUCCESS
        except Exception as exc:
            logger.exception("直播任务异常: {}", exc)
            return StudyResult.ERROR

    # ------------------------------------------------------------------
    def _auto_sign(self):
        state = self.state
        logger.info("开始自动签到检查...")
        for cid in state.course_order:
            if state.cancel_event.is_set():
                break
            course = state.courses[cid]
            try:
                activities = self.cx.get_activity_list(course)
            except Exception as exc:
                logger.warning("获取签到活动失败 {}: {}", course["title"], exc)
                continue
            for activity in activities or []:
                try:
                    active_type = int(activity.get("activeType", 0) or 0)
                except Exception:
                    active_type = 0
                if active_type != 2 or int(activity.get("status", 0) or 0) != 1:
                    continue
                name = activity.get("name", "") or "签到"
                try:
                    self.cx.pre_sign(course, activity.get("id"))
                    result = self.cx.sign_in_normal(course, activity.get("id"), name=name)
                    record = {
                        "courseId": cid,
                        "courseTitle": course["title"],
                        "name": name,
                        "result": str(result)[:200],
                        "ok": "success" in str(result).lower() or "签到成功" in str(result),
                    }
                    with state.lock:
                        state.signins.append(record)
                    logger.info("签到「{}」 -> {}", name, result)
                except Exception as exc:
                    logger.warning("签到失败「{}」: {}", name, exc)
        logger.info("自动签到检查完成")

    def _notify(self, message: str):
        conf = self.notification_conf or {}
        if not conf.get("provider") or not conf.get("url"):
            return
        try:
            service = NotificationFactory.create_service(conf)
            service.send(f"SuperStar 学习助手：{message}")
        except Exception as exc:
            logger.warning("发送外部通知失败: {}", exc)
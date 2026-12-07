# -*- coding: utf-8 -*-
"""Local HTTP API used by the SuperStar Electron renderer.

The server binds to loopback only and requires a per-launch token supplied by
the Electron main process.  It is started by ``electron/main.js``.
"""
from __future__ import annotations

import argparse
import io
import json
import os
import platform
import sys
import threading
import time
import traceback
from collections import deque
from typing import Any, Optional

import uvicorn
from fastapi import FastAPI, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

APP_VERSION = "2.0.0"
STARTED_AT = time.time()


def _parse_args():
    parser = argparse.ArgumentParser(description="SuperStar desktop backend")
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--token", type=str, required=True)
    parser.add_argument("--data-dir", type=str, required=True)
    return parser.parse_args()


ARGS = _parse_args()
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.abspath(ARGS.data_dir)
os.makedirs(DATA_DIR, exist_ok=True)
os.chdir(DATA_DIR)
os.environ.setdefault("SUPERSTAR_LOG_FILE", os.path.join(DATA_DIR, "chaoxing.log"))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)


# ---------------------------------------------------------------------------
# Imports that must happen after chdir (they create log/cache files relative
# to the data directory).
# ---------------------------------------------------------------------------
from api.base import Account, Chaoxing, SessionManager  # noqa: E402
from api.answer import PROVIDER_REGISTRY, Tiku  # noqa: E402
from api.config import GlobalConst as gc  # noqa: E402
from api.logger import logger  # noqa: E402
from api.notification import NotificationFactory  # noqa: E402
from engine import StudyEngine  # noqa: E402
from settings import (  # noqa: E402
    DEFAULT_SETTINGS,
    SUPPORTED_NOTIFICATIONS,
    SUPPORTED_PROVIDERS,
    SettingsStore,
)


# ---------------------------------------------------------------------------
# Log buffer exposed to the renderer
# ---------------------------------------------------------------------------
LEVEL_ORDER = {
    "TRACE": 5,
    "DEBUG": 10,
    "INFO": 20,
    "SUCCESS": 25,
    "WARNING": 30,
    "ERROR": 40,
    "CRITICAL": 50,
}


class LogStore:
    entries: deque = deque(maxlen=8000)
    last_seq = 0
    lock = threading.Lock()

    @classmethod
    def sink(cls, message):
        record = message.record
        level_name = record["level"].name
        try:
            with cls.lock:
                cls.last_seq += 1
                cls.entries.append(
                    {
                        "seq": cls.last_seq,
                        "time": record["time"].timestamp(),
                        "timeText": record["time"].strftime("%H:%M:%S"),
                        "level": level_name,
                        "levelNo": LEVEL_ORDER.get(level_name, 20),
                        "module": record["name"],
                        "message": record["message"],
                    }
                )
        except Exception:  # pragma: no cover - logging must never crash
            pass

    @classmethod
    def since(cls, after: int = 0, limit: int = 300, level: str = "DEBUG",
              search: str = "") -> list[dict]:
        min_level = LEVEL_ORDER.get((level or "DEBUG").upper(), 10)
        search = (search or "").strip().lower()
        with cls.lock:
            items = list(cls.entries)
        result = []
        for item in items:
            if item["seq"] <= after:
                continue
            if item["levelNo"] < min_level:
                continue
            if search and search not in item["message"].lower():
                continue
            result.append(item)
        return result[-max(1, min(2000, limit)):]

    @classmethod
    def clear(cls):
        with cls.lock:
            cls.entries.clear()


logger.add(LogStore.sink, level="DEBUG", format="{message}", enqueue=False, colorize=False)


# ---------------------------------------------------------------------------
# App state
# ---------------------------------------------------------------------------
class AppState:
    def __init__(self):
        self.lock = threading.RLock()
        self.cx: Optional[Chaoxing] = None
        self.tiku: Optional[Tiku] = None
        self.logged_in = False
        self.username = ""
        self.uid = ""
        self.login_mode = "password"
        self.login_at: Optional[float] = None
        self.courses: list[dict] = []
        self.chapter_cache: dict[str, dict] = {}
        self.engine: Optional[StudyEngine] = None
        self.last_error = ""

    def clear_session(self):
        with self.lock:
            self.cx = None
            self.tiku = None
            self.logged_in = False
            self.username = ""
            self.uid = ""
            self.login_at = None
            self.courses = []
            self.chapter_cache.clear()

    def engine_running(self) -> bool:
        engine = self.engine
        if not engine:
            return False
        try:
            return bool(engine.snapshot().get("running"))
        except Exception:
            return False


STATE = AppState()
STORE = SettingsStore(DATA_DIR)


def _empty_run() -> dict:
    return {
        "id": None,
        "available": False,
        "running": False,
        "stopping": False,
        "startedAt": None,
        "finishedAt": None,
        "elapsed": 0,
        "settings": {},
        "courses": [],
        "activeTasks": [],
        "signins": [],
        "errors": [],
        "currentCourse": None,
        "stats": {
            "progress": 0,
            "totalCourses": 0,
            "completedCourses": 0,
            "failedCourses": 0,
            "totalChapters": 0,
            "completedChapters": 0,
            "failedChapters": 0,
            "totalTasks": 0,
            "completedTasks": 0,
            "failedTasks": 0,
            "runningTasks": 0,
            "speed": 1.0,
        },
    }


def _require_login() -> Chaoxing:
    if not STATE.logged_in or STATE.cx is None:
        raise HTTPException(status_code=401, detail="尚未登录，请先登录学习通账号")
    return STATE.cx


def _build_tiku(conf: dict | None = None) -> Tiku:
    tiku_conf = conf or STORE.tiku_conf()
    tiku = Tiku()
    tiku.config_set(tiku_conf)
    tiku = tiku.get_tiku_from_config()
    tiku.init_tiku()
    learning = STORE.learning()
    if learning.get("no_cache"):
        tiku.USE_CACHE = False
    return tiku


def _course_public(course: dict) -> dict:
    cid = str(course.get("courseId", ""))
    try:
        color = sum(ord(ch) for ch in cid) % 6
    except Exception:
        color = 0
    return {
        "courseId": cid,
        "id": course.get("id") or cid,
        "clazzId": course.get("clazzId", ""),
        "cpi": course.get("cpi", ""),
        "title": course.get("title", ""),
        "teacher": course.get("teacher", ""),
        "desc": course.get("desc", ""),
        "color": color,
        "chapterTotal": course.get("chapterTotal", 0),
        "chapterFinished": course.get("chapterFinished", 0),
        "progress": course.get("progress"),
    }


def _enrich_course_progress(cx: Chaoxing, course_ids: list[str]):
    """Fetch chapter progress for courses in the background.

    Course lists are returned immediately after login; this enrichment makes
    the dashboard cards show real progress without delaying the login response.
    """
    def work(course_id: str):
        try:
            course = _find_course(course_id)
            data = cx.get_course_point(course["courseId"], course["clazzId"], course["cpi"])
            points = data.get("points") or []
            finished = sum(1 for p in points if p.get("has_finished"))
            with STATE.lock:
                for item in STATE.courses:
                    if str(item.get("courseId")) == str(course_id):
                        item["chapterTotal"] = len(points)
                        item["chapterFinished"] = finished
                        item["progress"] = round(finished / len(points) * 100, 1) if points else 0
                STATE.chapter_cache[str(course_id)] = {
                    "ts": time.time(),
                    "data": {
                        "course": next((dict(c) for c in STATE.courses
                                        if str(c.get("courseId")) == str(course_id)), dict(course)),
                        "points": points,
                        "hasLocked": bool(data.get("hasLocked")),
                        "summary": {
                            "total": len(points),
                            "finished": finished,
                            "remaining": len(points) - finished,
                            "locked": bool(data.get("hasLocked")),
                        },
                        "cachedAt": time.time(),
                    },
                }
        except Exception as exc:
            logger.debug("同步课程进度失败 {}: {}", course_id, exc)

    if not course_ids:
        return
    from concurrent.futures import ThreadPoolExecutor
    logger.info("正在后台同步 {} 门课程的章节进度...", len(course_ids))
    with ThreadPoolExecutor(max_workers=3, thread_name_prefix="progress") as pool:
        list(pool.map(work, course_ids))
    logger.info("课程章节进度同步完成")


def _find_course(course_id: str) -> dict:
    for course in STATE.courses:
        if str(course.get("courseId")) == str(course_id):
            return course
    raise HTTPException(status_code=404, detail=f"课程 {course_id} 不在当前账号的课程列表中")


def _wait_engine_stopped(timeout: float = 10.0):
    engine = STATE.engine
    if not engine:
        return
    try:
        engine.stop()
    except Exception:
        pass
    deadline = time.time() + timeout
    while time.time() < deadline and STATE.engine_running():
        time.sleep(0.2)


# ---------------------------------------------------------------------------
app = FastAPI(title="SuperStar Desktop Backend", version=APP_VERSION, docs_url=None, redoc_url=None)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def token_guard(request: Request, call_next):
    if request.method == "OPTIONS":
        return await call_next(request)
    if request.url.path.startswith("/api/"):
        if request.headers.get("X-App-Token") != ARGS.token:
            return JSONResponse({"detail": "unauthorized"}, status_code=401)
    return await call_next(request)


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "app": "SuperStar Desktop",
        "version": APP_VERSION,
        "uptime": round(time.time() - STARTED_AT, 1),
        "python": platform.python_version(),
        "platform": platform.platform(),
        "loggedIn": STATE.logged_in,
        "engineRunning": STATE.engine_running(),
        "dataDir": DATA_DIR,
    }


@app.get("/api/meta")
def meta():
    return {
        "version": APP_VERSION,
        "providers": SUPPORTED_PROVIDERS,
        "notifications": SUPPORTED_NOTIFICATIONS,
        "defaults": DEFAULT_SETTINGS,
        "providerOrder": list(PROVIDER_REGISTRY.keys()),
        "dataDir": DATA_DIR,
    }


@app.get("/api/settings")
def get_settings():
    return {"settings": STORE.snapshot()}


@app.put("/api/settings")
async def update_settings(request: Request):
    try:
        patch = await request.json()
    except Exception:
        raise HTTPException(status_code=400, detail="请求体必须是 JSON")
    if not isinstance(patch, dict):
        raise HTTPException(status_code=400, detail="请求体必须是 JSON 对象")

    tiku_patch = patch.get("tiku") or {}
    provider = str(tiku_patch.get("provider", "") or "").strip()
    if provider:
        unknown = [p.strip() for p in provider.split(",") if p.strip() and p.strip() not in PROVIDER_REGISTRY]
        if unknown:
            raise HTTPException(status_code=400, detail=f"未知题库: {', '.join(unknown)}")

    saved = STORE.update(patch)
    return {"ok": True, "settings": saved, "note": "设置已保存，将在下次学习任务中生效"}


@app.post("/api/auth/login")
async def login(request: Request):
    try:
        body = await request.json()
        if not isinstance(body, dict):
            body = {}
    except Exception:
        raise HTTPException(status_code=400, detail="请求体必须是 JSON")
    if STATE.engine_running():
        raise HTTPException(status_code=409, detail="学习任务正在运行，请先停止任务再切换账号")

    use_cookies = bool(body.get("useCookies"))
    username = str(body.get("username", "") or "").strip()
    password = str(body.get("password", "") or "")
    cookie_string = str(body.get("cookie", "") or "").strip()
    remember = bool(body.get("remember", True))

    if use_cookies:
        if not cookie_string:
            raise HTTPException(status_code=400, detail="请粘贴学习通 Cookie")
    else:
        if not username or not password:
            raise HTTPException(status_code=400, detail="请输入手机号和密码")

    warnings: list[str] = []
    _wait_engine_stopped()
    SessionManager.reset()
    try:
        if os.path.exists(gc.COOKIES_PATH):
            os.remove(gc.COOKIES_PATH)
    except Exception:
        pass

    if use_cookies:
        with open(gc.COOKIES_PATH, "w", encoding="utf-8") as fp:
            fp.write(cookie_string)
        username = username or "Cookie 用户"

    try:
        tiku = _build_tiku()
    except Exception as exc:
        logger.exception("题库初始化失败: {}", exc)
        tiku = Tiku()
        tiku.config_set(STORE.tiku_conf())
        tiku.DISABLE = True
        warnings.append(f"题库初始化失败：{exc}")

    if tiku.DISABLE:
        warnings.append("题库未启用：章节测验任务会被跳过，可在「题库中心」配置后重新开始")
    else:
        warnings.append(f"题库已就绪：{getattr(tiku, 'name', '自定义题库')}")

    cx = Chaoxing(account=Account(username if not use_cookies else "", password if not use_cookies else ""),
                  tiku=tiku, query_delay=STORE.tiku_conf().get("delay", 1.0))
    try:
        result = cx.login(login_with_cookies=use_cookies)
    except Exception as exc:
        logger.exception("登录请求异常: {}", exc)
        SessionManager.reset()
        raise HTTPException(status_code=502, detail=f"登录请求失败：{exc}")

    if not result.get("status"):
        SessionManager.reset()
        STATE.last_error = str(result.get("msg", "登录失败"))
        raise HTTPException(status_code=401, detail=f"登录失败：{result.get('msg', '账号或密码错误')}")

    try:
        uid = cx.get_uid()
    except Exception:
        uid = ""

    courses: list[dict] = []
    try:
        raw_courses = cx.get_course_list()
        courses = [_course_public(c) for c in raw_courses]
        logger.info("登录成功，自动获取到 {} 门课程", len(courses))
    except Exception as exc:
        logger.exception("自动获取课程列表失败: {}", exc)
        warnings.append(f"登录成功，但自动获取课程列表失败：{exc}。可在课程页点击「刷新课程」重试。")

    with STATE.lock:
        STATE.cx = cx
        STATE.tiku = tiku
        STATE.logged_in = True
        STATE.username = username
        STATE.uid = uid
        STATE.login_mode = "cookie" if use_cookies else "password"
        STATE.login_at = time.time()
        STATE.courses = courses
        STATE.chapter_cache.clear()
        STATE.last_error = ""

    if not use_cookies:
        STORE.update({"account": {"lastUsername": username if remember else ""}})

    threading.Thread(
        target=_enrich_course_progress,
        args=(cx, [c["courseId"] for c in courses]),
        daemon=True,
        name="course-progress",
    ).start()

    return {
        "ok": True,
        "user": {
            "username": username,
            "uid": uid,
            "loginMode": STATE.login_mode,
            "loginAt": STATE.login_at,
        },
        "courses": courses,
        "warnings": warnings,
        "tiku": {
            "enabled": not bool(tiku.DISABLE),
            "name": getattr(tiku, "name", ""),
            "provider": STORE.tiku_conf().get("provider", ""),
        },
    }


@app.post("/api/auth/logout")
def logout():
    _wait_engine_stopped(timeout=6.0)
    SessionManager.reset()
    try:
        if os.path.exists(gc.COOKIES_PATH):
            os.remove(gc.COOKIES_PATH)
    except Exception:
        pass
    STATE.clear_session()
    return {"ok": True}


@app.get("/api/auth/state")
def auth_state():
    tiku_conf = STORE.tiku_conf()
    return {
        "loggedIn": STATE.logged_in,
        "user": {
            "username": STATE.username,
            "uid": STATE.uid,
            "loginMode": STATE.login_mode,
            "loginAt": STATE.login_at,
        },
        "courseCount": len(STATE.courses),
        "tiku": {
            "enabled": bool(STATE.tiku and not STATE.tiku.DISABLE),
            "name": getattr(STATE.tiku, "name", "") if STATE.tiku else "",
            "provider": tiku_conf.get("provider", ""),
        },
    }


@app.post("/api/courses/refresh")
def refresh_courses():
    cx = _require_login()
    try:
        raw_courses = cx.get_course_list()
    except Exception as exc:
        logger.exception("刷新课程列表失败: {}", exc)
        raise HTTPException(status_code=502, detail=f"刷新课程失败：{exc}")
    with STATE.lock:
        STATE.courses = [_course_public(c) for c in raw_courses]
        STATE.chapter_cache.clear()
    threading.Thread(
        target=_enrich_course_progress,
        args=(cx, [c["courseId"] for c in STATE.courses]),
        daemon=True,
        name="course-progress",
    ).start()
    return {"ok": True, "courses": STATE.courses, "count": len(STATE.courses)}


@app.get("/api/courses")
def list_courses():
    return {"courses": STATE.courses, "count": len(STATE.courses), "loggedIn": STATE.logged_in}


@app.get("/api/courses/{course_id}/chapters")
def course_chapters(course_id: str, refresh: bool = Query(False)):
    cx = _require_login()
    course = _find_course(course_id)
    cached = STATE.chapter_cache.get(str(course_id))
    if cached and not refresh and time.time() - cached.get("ts", 0) < 300:
        return cached["data"]

    try:
        data = cx.get_course_point(course["courseId"], course["clazzId"], course["cpi"])
    except Exception as exc:
        logger.exception("读取章节失败: {}", exc)
        raise HTTPException(status_code=502, detail=f"读取章节失败：{exc}")

    points = data.get("points") or []
    finished = sum(1 for p in points if p.get("has_finished"))
    payload = {
        "course": {
            **course,
            "chapterTotal": len(points),
            "chapterFinished": finished,
            "progress": round(finished / len(points) * 100, 1) if points else 0,
        },
        "points": points,
        "hasLocked": bool(data.get("hasLocked")),
        "summary": {
            "total": len(points),
            "finished": finished,
            "remaining": len(points) - finished,
            "locked": bool(data.get("hasLocked")),
        },
        "cachedAt": time.time(),
    }
    STATE.chapter_cache[str(course_id)] = {"ts": time.time(), "data": payload}
    return payload


@app.post("/api/sign/run")
async def run_sign(request: Request):
    cx = _require_login()
    try:
        body = await request.json()
        if not isinstance(body, dict):
            body = {}
    except Exception:
        body = {}
    course_ids = body.get("courseIds") or [c["courseId"] for c in STATE.courses]
    records = []
    for cid in course_ids:
        try:
            course = _find_course(cid)
        except HTTPException:
            continue
        try:
            activities = cx.get_activity_list(course)
        except Exception as exc:
            records.append({"courseId": cid, "courseTitle": course["title"], "ok": False,
                            "name": "获取活动", "result": str(exc)})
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
                cx.pre_sign(course, activity.get("id"))
                result = cx.sign_in_normal(course, activity.get("id"), name=name)
                records.append({
                    "courseId": cid,
                    "courseTitle": course["title"],
                    "name": name,
                    "result": str(result),
                    "ok": "success" in str(result).lower() or "成功" in str(result),
                })
            except Exception as exc:
                records.append({"courseId": cid, "courseTitle": course["title"], "name": name,
                                "result": str(exc), "ok": False})
    if not records:
        records.append({"courseId": "", "courseTitle": "", "name": "签到", "result": "未发现可签到的活动", "ok": False})
    return {"ok": True, "records": records}


@app.post("/api/study/start")
async def study_start(request: Request):
    cx = _require_login()
    if STATE.engine_running():
        raise HTTPException(status_code=409, detail="已有学习任务正在运行")

    try:
        body = await request.json()
        if not isinstance(body, dict):
            body = {}
    except Exception:
        body = {}

    course_ids = [str(x) for x in (body.get("courseIds") or []) if str(x).strip()]
    if not course_ids:
        course_ids = [str(c["courseId"]) for c in STATE.courses]
    selected = []
    for cid in course_ids:
        selected.append(_find_course(cid))
    if not selected:
        raise HTTPException(status_code=400, detail="请至少选择一门课程")

    learning = STORE.learning()
    overrides = {
        "speed": body.get("speed", learning["speed"]),
        "jobs": body.get("jobs", learning["jobs"]),
        "notopenAction": body.get("notopenAction", learning["notopen_action"]),
        "redoFinished": body.get("redoFinished", learning["redo_finished"]),
        "noCache": body.get("noCache", learning["no_cache"]),
        "autoSign": body.get("autoSign", learning["auto_sign"]),
        "maxTries": body.get("maxTries", learning["max_tries"]),
        "taskConcurrency": body.get("taskConcurrency", learning["task_concurrency"]),
    }
    try:
        STORE.update({"learning": overrides})
    except Exception as exc:
        logger.warning("保存学习设置失败: {}", exc)
    learning = STORE.learning()

    try:
        tiku = _build_tiku()
    except Exception as exc:
        logger.exception("题库初始化失败: {}", exc)
        tiku = Tiku()
        tiku.config_set(STORE.tiku_conf())
        tiku.DISABLE = True
        raise HTTPException(status_code=400, detail=f"题库初始化失败：{exc}")

    cx.tiku = tiku
    cx.force_redo = bool(learning["redo_finished"])
    cx.kwargs["query_delay"] = STORE.tiku_conf().get("delay", 0)
    STATE.tiku = tiku

    engine = StudyEngine(
        cx, selected, learning,
        notification_conf=STORE.notification_conf(),
    )
    STATE.engine = engine
    snapshot = engine.start()
    logger.info("学习任务已启动：{} 门课程，{} 倍速，{} 并发章节",
                len(selected), learning["speed"], learning["jobs"])
    return {"ok": True, "run": snapshot}


@app.post("/api/study/stop")
def study_stop():
    if not STATE.engine:
        return {"ok": True, "run": _empty_run()}
    snapshot = STATE.engine.stop()
    return {"ok": True, "run": snapshot}


@app.get("/api/study/state")
def study_state(detail: bool = Query(False)):
    if not STATE.engine:
        return _empty_run()
    snapshot = STATE.engine.snapshot(detail=detail)
    snapshot["available"] = True
    return snapshot


@app.get("/api/logs")
def get_logs(after: int = Query(0, ge=0), limit: int = Query(300, ge=1, le=2000),
             level: str = Query("DEBUG"), search: str = Query("")):
    entries = LogStore.since(after=after, limit=limit, level=level, search=search)
    return {
        "entries": entries,
        "lastSeq": LogStore.last_seq,
        "count": len(entries),
    }


@app.delete("/api/logs")
def clear_logs():
    LogStore.clear()
    return {"ok": True}


@app.get("/api/cache")
def cache_info():
    path = os.path.join(DATA_DIR, "cache.json")
    count = 0
    size = 0
    if os.path.exists(path):
        try:
            size = os.path.getsize(path)
            with open(path, "r", encoding="utf-8") as fp:
                count = len(json.load(fp) or {})
        except Exception:
            pass
    return {"exists": os.path.exists(path), "count": count, "size": size, "path": path}


@app.delete("/api/cache")
def clear_cache():
    path = os.path.join(DATA_DIR, "cache.json")
    try:
        if os.path.exists(path):
            backup = path + f".bak.{int(time.time())}"
            os.replace(path, backup)
            logger.info("答题缓存已备份到 {}", os.path.basename(backup))
        return {"ok": True, "message": "答题缓存已清空"}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"清空缓存失败：{exc}")


@app.post("/api/tiku/test")
async def tiku_test(request: Request):
    try:
        body = await request.json()
        if not isinstance(body, dict):
            body = {}
    except Exception:
        body = {}
    if isinstance(body.get("tiku"), dict):
        merged = STORE.snapshot()
        merged["tiku"] = {**merged.get("tiku", {}), **body["tiku"]}
        tmp = SettingsStore.__new__(SettingsStore)
        tmp.data_dir = DATA_DIR
        tmp.path = os.path.join(DATA_DIR, "settings.json")
        tmp._lock = threading.RLock()
        tmp._data = merged
        conf = tmp.tiku_conf()
    else:
        conf = STORE.tiku_conf()
    provider = str(conf.get("provider", "") or "").strip()
    if not provider:
        return {"ok": False, "message": "尚未配置题库 provider，请先选择题库"}
    try:
        tiku = Tiku()
        tiku.config_set(conf)
        tiku = tiku.get_tiku_from_config()
        tiku.init_tiku()
    except Exception as exc:
        logger.exception("题库初始化失败: {}", exc)
        return {"ok": False, "message": f"题库初始化失败：{exc}"}
    if tiku.DISABLE:
        return {"ok": False, "message": "题库初始化后处于停用状态，请检查 Token / Key / URL 配置"}
    try:
        ok = tiku.check_llm_connection()
    except Exception as exc:
        return {"ok": False, "message": f"连接检查异常：{exc}"}
    return {
        "ok": bool(ok),
        "message": "连接检查成功" if ok else "连接检查失败，请检查网络与接口配置",
        "name": getattr(tiku, "name", provider),
        "provider": provider,
    }


@app.post("/api/notification/test")
async def notification_test(request: Request):
    try:
        body = await request.json()
        if not isinstance(body, dict):
            body = {}
    except Exception:
        body = {}
    conf = body.get("notification") if isinstance(body.get("notification"), dict) else STORE.notification_conf()
    if not conf.get("provider") or not conf.get("url"):
        return {"ok": False, "message": "请先配置通知 provider 和 URL"}
    try:
        service = NotificationFactory.create_service(conf)
        service.send("SuperStar 学习助手：通知测试成功")
        return {"ok": True, "message": "测试通知已发送"}
    except Exception as exc:
        logger.exception("测试通知失败: {}", exc)
        return {"ok": False, "message": f"发送失败：{exc}"}


@app.get("/api/deps")
def deps():
    modules = {
        "requests": "requests",
        "beautifulsoup4": "bs4",
        "lxml": "lxml",
        "loguru": "loguru",
        "openai": "openai",
        "httpx": "httpx",
        "tqdm": "tqdm",
        "fonttools": "fontTools",
        "pyaes": "pyaes",
        "chardet": "chardet",
    }
    result = {}
    for display, module in modules.items():
        try:
            __import__(module)
            result[display] = True
        except Exception:
            result[display] = False
    return {"ok": all(result.values()), "modules": result, "python": platform.python_version()}


@app.exception_handler(Exception)
async def unhandled_exception(request: Request, exc: Exception):
    logger.error("未处理异常 {} {}: {}", request.method, request.url.path, exc)
    logger.debug(traceback.format_exc())
    return JSONResponse(status_code=500, content={"detail": f"服务内部错误：{exc}"})


def main():
    print(json.dumps({"event": "ready", "port": ARGS.port, "pid": os.getpid()}), flush=True)
    uvicorn.run(app, host="127.0.0.1", port=ARGS.port, log_level="warning", access_log=False)


if __name__ == "__main__":
    main()
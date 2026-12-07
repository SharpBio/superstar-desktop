# -*- coding: utf-8 -*-
"""Offline smoke test for the study engine (no Chaoxing network calls)."""
from __future__ import annotations

import os
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND = os.path.join(ROOT, "backend")
sys.path.insert(0, BACKEND)
TMP = tempfile.mkdtemp(prefix="superstar-test-")
os.chdir(TMP)
os.environ["SUPERSTAR_LOG_FILE"] = os.path.join(TMP, "test.log")

from api.base import StudyResult  # noqa: E402
from engine import StudyEngine  # noqa: E402


class FakeChaoxing:
    def __init__(self):
        self.force_redo = False
        self.kwargs = {}
        self.stopped = False

    def get_course_point(self, course_id, clazz_id, cpi):
        return {
            "hasLocked": False,
            "points": [
                {"id": "101", "title": "第一章 绪论", "jobCount": 2, "has_finished": False, "need_unlock": False},
                {"id": "102", "title": "第二章 已完成", "jobCount": 1, "has_finished": True, "need_unlock": False},
                {"id": "103", "title": "第三章 阅读", "jobCount": 1, "has_finished": False, "need_unlock": False},
            ],
        }

    def get_job_list(self, course, point):
        if point["id"] == "101":
            return (
                [
                    {"type": "video", "jobid": "v1", "name": "视频 1", "objectid": "obj1"},
                    {"type": "workid", "jobid": "w1"},
                ],
                {"ktoken": "k", "cpi": "cpi", "knowledgeid": "101"},
            )
        if point["id"] == "103":
            return ([{"type": "read", "jobid": "r1", "title": "阅读材料"}], {"knowledgeid": "103"})
        return ([], {})

    def study_video(self, course, job, job_info, _speed=1.0, _type="Video",
                    _progress_cb=None, _stop_event=None):
        for i in range(5):
            if _stop_event is not None and _stop_event.is_set():
                return StudyResult.CANCELLED
            if _progress_cb:
                _progress_cb({"kind": "task_progress", "progress": (i + 1) * 20, "message": f"进度 {i + 1}/5"})
            time.sleep(0.02)
        return StudyResult.SUCCESS

    def study_work(self, course, job, job_info, _progress_cb=None, _stop_event=None):
        for i in range(3):
            if _stop_event is not None and _stop_event.is_set():
                return StudyResult.CANCELLED
            if _progress_cb:
                _progress_cb({"kind": "task_progress", "progress": (i + 1) / 3 * 100,
                              "message": f"答题 {i + 1}/3"})
            time.sleep(0.02)
        return StudyResult.SUCCESS

    def study_read(self, course, job, job_info):
        return StudyResult.SUCCESS

    def study_document(self, course, job):
        return StudyResult.SUCCESS

    def get_uid(self):
        return "1000"

    def get_activity_list(self, course):
        return []


def wait(engine, timeout=10):
    deadline = time.time() + timeout
    while time.time() < deadline:
        snap = engine.snapshot()
        if not snap["running"]:
            return snap
        time.sleep(0.05)
    raise AssertionError("engine did not finish in time")


def main():
    courses = [{
        "courseId": "2001", "title": "测试课程", "teacher": "测试老师",
        "clazzId": "3001", "cpi": "4001",
    }]
    settings = {
        "speed": 2.0, "jobs": 2, "notopen_action": "retry",
        "redo_finished": False, "no_cache": True, "auto_sign": False,
        "max_tries": 2, "task_concurrency": 2,
    }
    engine = StudyEngine(FakeChaoxing(), courses, settings, notification_conf={})
    snap = engine.start()
    assert snap["running"] is True
    final = wait(engine)
    assert final["running"] is False, final
    stats = final["stats"]
    assert stats["totalChapters"] == 3, stats
    assert stats["completedChapters"] == 3, stats
    assert stats["totalTasks"] == 3, stats
    assert stats["completedTasks"] == 3, stats
    assert final["courses"][0]["status"] == "success", final["courses"][0]
    assert final["errors"] == [], final["errors"]

    # Cancellation path: a fresh engine must stop cooperatively and end quickly.
    engine2 = StudyEngine(FakeChaoxing(), courses, settings, notification_conf={})
    engine2.start()
    time.sleep(0.01)
    engine2.stop()
    final2 = wait(engine2)
    assert final2["running"] is False
    assert final2["stopping"] is False

    print("ENGINE_SMOKE_OK", stats)
    print("CANCEL_SMOKE_OK")


if __name__ == "__main__":
    main()
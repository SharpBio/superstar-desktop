# -*- coding: utf-8 -*-
"""Offline API integration test for backend/server.py.

Uses a fake Chaoxing client so login, course auto-discovery, chapter reading
and run orchestration can be verified without real credentials or network.
"""
from __future__ import annotations

import os
import sys
import tempfile

from fastapi.testclient import TestClient

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND = os.path.join(ROOT, "backend")
sys.path.insert(0, BACKEND)
TMP = tempfile.mkdtemp(prefix="superstar-api-")
sys.argv = ["server.py", "--port", "0", "--token", "test-token", "--data-dir", TMP]

import server  # noqa: E402


class FakeTiku:
    DISABLE = False
    name = "FakeTiku"

    def config_set(self, config):
        self._conf = config

    def init_tiku(self):
        pass

    def get_submit_params(self):
        return "1"

    def judgement_select(self, answer):
        return True

    def query(self, question):
        return None

    USE_CACHE = True
    COVER_RATE = 0.9


class FakeChaoxing:
    last = None

    def __init__(self, account=None, tiku=None, **kwargs):
        self.account = account
        self.tiku = tiku
        self.kwargs = kwargs
        self.force_redo = False
        FakeChaoxing.last = self

    def login(self, login_with_cookies=False):
        return {"status": True, "msg": "登录成功"}

    def get_uid(self):
        return "10001"

    def get_course_list(self):
        return [
            {
                "courseId": "1001",
                "clazzId": "2001",
                "cpi": "3001",
                "title": "测试课程 A",
                "teacher": "老师 A",
                "desc": "",
                "id": "c-1001",
                "info": "",
                "roleid": "1",
            },
            {
                "courseId": "1002",
                "clazzId": "2002",
                "cpi": "3002",
                "title": "测试课程 B",
                "teacher": "老师 B",
                "desc": "",
                "id": "c-1002",
                "info": "",
                "roleid": "1",
            },
        ]

    def get_course_point(self, course_id, clazz_id, cpi):
        return {
            "hasLocked": False,
            "points": [
                {"id": "p1", "title": "第一章", "jobCount": 1, "has_finished": True, "need_unlock": False},
                {"id": "p2", "title": "第二章", "jobCount": 2, "has_finished": False, "need_unlock": False},
            ],
        }

    def get_activity_list(self, course):
        return []


class FakeEngine:
    def __init__(self, cx, courses, settings, notification_conf=None):
        self.cx = cx
        self.courses = courses
        self.settings = settings
        self._running = False
        self._snapshot = {
            "id": "fake-run",
            "running": True,
            "stopping": False,
            "startedAt": 1,
            "finishedAt": None,
            "elapsed": 0,
            "settings": settings,
            "courses": [{"courseId": c["courseId"], "title": c["title"], "status": "running"} for c in courses],
            "activeTasks": [],
            "signins": [],
            "errors": [],
            "currentCourse": None,
            "stats": {"progress": 0, "totalCourses": len(courses), "completedCourses": 0,
                      "failedCourses": 0, "totalChapters": 0, "completedChapters": 0,
                      "failedChapters": 0, "totalTasks": 0, "completedTasks": 0,
                      "failedTasks": 0, "runningTasks": 0, "speed": 2},
        }

    def start(self):
        self._running = True
        return self.snapshot()

    def stop(self):
        self._running = False
        self._snapshot["running"] = False
        return self.snapshot()

    def snapshot(self, detail=False):
        return dict(self._snapshot)


server.FakeChaoxing = FakeChaoxing


def main():
    client = TestClient(server.app)
    headers = {"X-App-Token": "test-token"}

    # Token guard
    assert client.get("/api/health").status_code == 401
    health = client.get("/api/health", headers=headers)
    assert health.status_code == 200 and health.json()["ok"] is True

    # Settings/meta
    meta = client.get("/api/meta", headers=headers).json()
    assert any(p["id"] == "AI" for p in meta["providers"])
    settings = client.get("/api/settings", headers=headers).json()["settings"]
    assert settings["learning"]["speed"] == 2.0

    # Patch factories so login works offline.
    server._build_tiku = lambda conf=None: FakeTiku()
    server.Chaoxing = FakeChaoxing
    server.StudyEngine = FakeEngine

    login = client.post("/api/auth/login", headers=headers,
                        json={"username": "13800000000", "password": "secret", "remember": False})
    assert login.status_code == 200, login.text
    payload = login.json()
    assert payload["ok"] is True
    assert payload["user"]["uid"] == "10001"
    assert len(payload["courses"]) == 2
    assert payload["courses"][0]["courseId"] == "1001"

    courses = client.get("/api/courses", headers=headers).json()
    assert courses["count"] == 2

    chapters = client.get("/api/courses/1001/chapters", headers=headers)
    assert chapters.status_code == 200, chapters.text
    assert chapters.json()["summary"]["total"] == 2
    assert chapters.json()["summary"]["finished"] == 1

    # Start a fake run
    start = client.post("/api/study/start", headers=headers, json={
        "courseIds": ["1001"], "speed": 1.8, "jobs": 2, "notopenAction": "retry",
        "redoFinished": False, "noCache": False, "autoSign": False,
        "maxTries": 3, "taskConcurrency": 2,
    })
    assert start.status_code == 200, start.text
    assert start.json()["run"]["running"] is True

    state = client.get("/api/study/state", headers=headers).json()
    assert state["available"] is True and state["running"] is True

    stop = client.post("/api/study/stop", headers=headers, json={})
    assert stop.status_code == 200 and stop.json()["run"]["running"] is False

    # Unknown provider is rejected before hitting the network.
    bad = client.put("/api/settings", headers=headers, json={"tiku": {"provider": "Nope"}})
    assert bad.status_code == 400

    # Tiku test with no provider returns a helpful failure, not a crash.
    tiku_test = client.post("/api/tiku/test", headers=headers, json={"tiku": {}}).json()
    assert tiku_test["ok"] is False

    logout = client.post("/api/auth/logout", headers=headers)
    assert logout.status_code == 200 and logout.json()["ok"] is True
    assert client.get("/api/auth/state", headers=headers).json()["loggedIn"] is False

    print("API_SMOKE_OK")


if __name__ == "__main__":
    main()
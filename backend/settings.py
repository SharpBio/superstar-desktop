# -*- coding: utf-8 -*-
"""Persistent settings for the SuperStar desktop app.

The desktop UI stores a single JSON document inside the app's data directory.
The backend converts the relevant parts into the dictionaries expected by the
upstream ``api.answer.Tiku`` and ``main.py`` logic.
"""
from __future__ import annotations

import copy
import json
import os
import threading
from typing import Any

DEFAULT_SETTINGS: dict[str, Any] = {
    "version": 1,
    "account": {
        "lastUsername": "",
    },
    "learning": {
        "speed": 2.0,
        "jobs": 2,
        "notopenAction": "retry",
        "redoFinished": False,
        "noCache": False,
        "autoSign": False,
        "maxTries": 5,
        "taskConcurrency": 3,
    },
    "tiku": {
        "provider": "",
        "check_llm_connection": "true",
        "submit": "false",
        "cover_rate": 0.9,
        "delay": 1.0,
        "use_cache": "true",
        "true_list": "正确,对,√,是",
        "false_list": "错误,错,×,否,不对,不正确",
        "tokens": "",
        "go_authorization": "",
        "url": "",
        "endpoint": "",
        "key": "",
        "model": "",
        "min_interval_seconds": 3,
        "http_proxy": "",
        "siliconflow_key": "",
        "siliconflow_model": "deepseek-ai/DeepSeek-V3",
        "siliconflow_endpoint": "https://api.siliconflow.cn/v1/chat/completions",
        "likeapi_search": "false",
        "likeapi_vision": "true",
        "likeapi_model": "glm-4.5-air",
        "likeapi_retry": "true",
        "likeapi_retry_times": 3,
        "go_min_interval": 1.0,
        "go_retry_times": 3,
        "go_retry_backoff": 1.2,
    },
    "notification": {
        "provider": "",
        "url": "",
        "tg_chat_id": "",
    },
}

SUPPORTED_PROVIDERS = [
    {"id": "AI", "name": "AI 大模型", "desc": "OpenAI 兼容接口，适合理解型题目", "needs": ["endpoint", "key", "model"]},
    {"id": "SiliconFlow", "name": "硅基流动", "desc": "国内直连，模型便宜", "needs": ["siliconflow_key", "siliconflow_model"]},
    {"id": "TikuYanxi", "name": "言溪题库", "desc": "免费题库，注册获取 Token", "needs": ["tokens"]},
    {"id": "TikuGo", "name": "GO 题库", "desc": "免费题库，可申请免限流 Token", "needs": []},
    {"id": "TikuLike", "name": "LIKE 知识库", "desc": "付费题库，支持图片题", "needs": ["tokens"]},
    {"id": "TikuAdapter", "name": "TikuAdapter", "desc": "自建题库服务", "needs": ["url"]},
]

SUPPORTED_NOTIFICATIONS = [
    {"id": "ServerChan", "name": "Server 酱", "desc": "微信推送"},
    {"id": "Qmsg", "name": "Qmsg 酱", "desc": "QQ 推送"},
    {"id": "Bark", "name": "Bark", "desc": "iOS 推送"},
    {"id": "Telegram", "name": "Telegram", "desc": "Bot 推送，需要 chat_id"},
]


def _merge(base: dict, patch: dict) -> dict:
    result = copy.deepcopy(base)
    for key, value in (patch or {}).items():
        if isinstance(value, dict) and isinstance(result.get(key), dict):
            result[key] = _merge(result[key], value)
        else:
            result[key] = value
    return result


def _as_bool_string(value: Any) -> str:
    if isinstance(value, str):
        return "true" if value.strip().lower() in {"1", "true", "yes", "y", "on"} else "false"
    return "true" if bool(value) else "false"


class SettingsStore:
    def __init__(self, data_dir: str):
        self.data_dir = os.path.abspath(data_dir)
        self.path = os.path.join(self.data_dir, "settings.json")
        self._lock = threading.RLock()
        self._data = copy.deepcopy(DEFAULT_SETTINGS)
        self.load()

    def load(self) -> dict:
        with self._lock:
            try:
                if os.path.exists(self.path):
                    with open(self.path, "r", encoding="utf-8") as fp:
                        raw = json.load(fp)
                    self._data = _merge(DEFAULT_SETTINGS, raw)
            except Exception:
                # A broken settings file must never prevent the app from opening.
                self._data = copy.deepcopy(DEFAULT_SETTINGS)
            return copy.deepcopy(self._data)

    def save(self, data: dict | None = None) -> dict:
        with self._lock:
            if data is not None:
                self._data = _merge(DEFAULT_SETTINGS, data)
            os.makedirs(self.data_dir, exist_ok=True)
            tmp = self.path + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fp:
                json.dump(self._data, fp, ensure_ascii=False, indent=2)
            os.replace(tmp, self.path)
            return copy.deepcopy(self._data)

    def update(self, patch: dict) -> dict:
        with self._lock:
            self._data = _merge(self._data, patch or {})
            return self.save()

    def snapshot(self) -> dict:
        with self._lock:
            return copy.deepcopy(self._data)

    # ------------------------------------------------------------------
    # Converters for legacy code
    # ------------------------------------------------------------------
    def learning(self) -> dict:
        raw = self.snapshot().get("learning", {})
        learning = {
            "speed": min(2.0, max(1.0, float(raw.get("speed", 2.0) or 1.0))),
            "jobs": max(1, min(8, int(raw.get("jobs", 2) or 2))),
            "notopen_action": str(raw.get("notopenAction", "retry") or "retry"),
            "redo_finished": bool(raw.get("redoFinished", False)),
            "no_cache": bool(raw.get("noCache", False)),
            "auto_sign": bool(raw.get("autoSign", False)),
            "max_tries": max(1, min(10, int(raw.get("maxTries", 5) or 5))),
            "task_concurrency": max(1, min(5, int(raw.get("taskConcurrency", 3) or 3))),
        }
        if learning["notopen_action"] not in {"retry", "continue"}:
            learning["notopen_action"] = "retry"
        return learning

    def tiku_conf(self) -> dict[str, Any]:
        raw = self.snapshot().get("tiku", {})
        conf = {
            "provider": str(raw.get("provider", "") or "").strip(),
            "check_llm_connection": _as_bool_string(raw.get("check_llm_connection", True)),
            "submit": _as_bool_string(raw.get("submit", False)),
            "cover_rate": max(0.0, min(1.0, float(raw.get("cover_rate", 0.9) or 0.9))),
            "delay": max(0.0, float(raw.get("delay", 1.0) or 0.0)),
            "use_cache": _as_bool_string(raw.get("use_cache", True)),
            "true_list": str(raw.get("true_list", "正确,对,√,是") or "正确,对,√,是"),
            "false_list": str(raw.get("false_list", "错误,错,×,否,不对,不正确") or "错误,错,×,否,不对,不正确"),
            "min_interval_seconds": max(0.0, float(raw.get("min_interval_seconds", 3) or 0.0)),
            "tokens": str(raw.get("tokens", "") or ""),
            "go_authorization": str(raw.get("go_authorization", "") or ""),
            "url": str(raw.get("url", "") or ""),
            "endpoint": str(raw.get("endpoint", "") or "").strip(),
            "key": str(raw.get("key", "") or "").strip(),
            "model": str(raw.get("model", "") or "").strip(),
            "http_proxy": str(raw.get("http_proxy", "") or "").strip(),
            "siliconflow_key": str(raw.get("siliconflow_key", "") or "").strip(),
            "siliconflow_model": str(raw.get("siliconflow_model", "") or "").strip(),
            "siliconflow_endpoint": str(raw.get("siliconflow_endpoint", "") or "").strip(),
            "likeapi_search": _as_bool_string(raw.get("likeapi_search", False)),
            "likeapi_vision": _as_bool_string(raw.get("likeapi_vision", True)),
            "likeapi_model": str(raw.get("likeapi_model", "glm-4.5-air") or "glm-4.5-air"),
            "likeapi_retry": _as_bool_string(raw.get("likeapi_retry", True)),
            "likeapi_retry_times": max(0, int(raw.get("likeapi_retry_times", 3) or 0)),
            "go_min_interval": max(0.0, float(raw.get("go_min_interval", 1.0) or 0.0)),
            "go_retry_times": max(0, int(raw.get("go_retry_times", 3) or 0)),
            "go_retry_backoff": max(1.0, float(raw.get("go_retry_backoff", 1.2) or 1.2)),
        }
        return conf

    def notification_conf(self) -> dict:
        raw = self.snapshot().get("notification", {})
        return {
            "provider": str(raw.get("provider", "") or "").strip(),
            "url": str(raw.get("url", "") or "").strip(),
            "tg_chat_id": str(raw.get("tg_chat_id", "") or "").strip(),
        }
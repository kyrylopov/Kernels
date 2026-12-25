"""Kernel Code profile. Registry, preferences, task history and change snapshots."""
from __future__ import annotations

import hashlib
import json
import os
import re
import tempfile
import threading
import time
import uuid
from pathlib import Path

from backend import core
from backend.services.code.project_fs import ProjectFS, checked_bytes, checked_stat, exact_child, relative_name

MAX_TASK_FILE_BYTES = 48 * 1024**2
MAX_JSON_FILE_BYTES = MAX_TASK_FILE_BYTES
# Shared by all windows and by the commit phase of file operations. Never wait for
# a user decision, the model or an external command while holding this lock.
PROFILE_LOCK = threading.RLock()


def _safe_id(value):
    if not isinstance(value, str) or not re.fullmatch(r"[a-zA-Z0-9_-]{1,64}", value):
        raise ValueError("Некорректный идентификатор Kernel Code.")
    return relative_name(value)


def _project_id(path):
    # Keep the existing project key for a closed project reopened at the same path.
    return hashlib.sha1(os.path.normcase(str(path)).encode("utf-8")).hexdigest()[:16]


def _atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temp = Path(stream.name)
        try:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        except BaseException:
            stream.close()
            temp.unlink(missing_ok=True)
            raise
    try:
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def _read_json(path, default=None):
    try:
        data = json.loads(checked_bytes(path, MAX_JSON_FILE_BYTES).decode("utf-8"))
    except FileNotFoundError:
        return default
    except ValueError as exc:
        raise ValueError(f"Файл {path.name} повреждён или слишком велик.") from exc
    if not isinstance(data, dict):
        raise ValueError(f"Некорректный формат {path.name}.")
    return data


def _write_json(path, value, limit=MAX_JSON_FILE_BYTES):
    if not isinstance(value, dict):
        raise TypeError("Ожидается объект JSON.")
    raw = json.dumps(value, ensure_ascii=False, allow_nan=False).encode("utf-8")
    if len(raw) > limit:
        raise RuntimeError("Превышен размер файла Kernel Code. Уменьшите вложения или создайте новую задачу.")
    _atomic_write(path, raw)


class CodeStore:
    def __init__(self):
        profile = Path(core.data_dir())
        if profile.resolve() != profile:
            raise PermissionError("Хранилище перенаправлено.")
        self.root = exact_child(profile, "kernel_code")
        self.root.mkdir(exist_ok=True)
        self._root_info = checked_stat(self.root)
        self.projects_file = self.root / "projects.json"
        self.settings_file = self.root / "settings.json"
        self.backups_dir = self.root / "backups"

    def _path(self, *parts):
        if not os.path.samestat(checked_stat(self.root), self._root_info):
            raise PermissionError("Хранилище Kernel Code подменено.")
        return exact_child(self.root, "/".join(parts))

    def project_dir(self, project_id):
        return self._path("projects", _safe_id(project_id))

    def tasks_dir(self, project_id):
        return self._path("projects", _safe_id(project_id), "tasks")

    def task_path(self, project_id, task_id):
        return self._path("projects", _safe_id(project_id), "tasks", _safe_id(task_id) + ".json")

    def task_backup_dir(self, project_id, task_id):
        # A compact compound key keeps backup paths within Win32 MAX_PATH even
        # when the profile base includes a long sandbox directory prefix.
        pair = _safe_id(project_id) + ":" + _safe_id(task_id)
        key = hashlib.sha256(pair.encode("ascii")).hexdigest()[:24]
        return self._path("backups", key)

    def change_folder(self, project_id, task_id, change_id):
        key = self.task_backup_dir(project_id, task_id).name
        return self._path("backups", key, _safe_id(change_id))

    def backup_path(self, project_id, task_id, change_id, rel_path):
        key = self.task_backup_dir(project_id, task_id).name
        return self._path("backups", key, _safe_id(change_id), relative_name(rel_path))

    def load_settings(self):
        with PROFILE_LOCK:
            return _read_json(self._path("settings.json"), {})

    def save_settings(self, data):
        with PROFILE_LOCK:
            self.load_settings()
            _write_json(self._path("settings.json"), data)

    def get_code_model(self):
        model = self.load_settings().get("model")
        return model if isinstance(model, str) and model else None

    def set_code_model(self, model):
        with PROFILE_LOCK:
            self.save_settings({**self.load_settings(), "model": model or None})

    @staticmethod
    def _check_registry(data):
        projects = data.get("projects")
        if not isinstance(projects, list):
            raise ValueError("Повреждён список проектов.")
        ids = set()
        for project in projects:
            if not isinstance(project, dict) or not isinstance(project.get("path"), str):
                raise ValueError("Некорректная запись проекта.")
            pid = _safe_id(project.get("id"))
            if (pid in ids or not Path(project["path"]).is_absolute()
                    or pid != _project_id(project["path"])):
                raise ValueError("Путь не соответствует идентификатору проекта.")
            ids.add(pid)
            if project.get("last_task_id") is not None:
                _safe_id(project["last_task_id"])
        if data.get("active_project_id") is not None and data["active_project_id"] not in ids:
            raise ValueError("Активный проект отсутствует в списке.")
        return data

    def load_projects(self):
        with PROFILE_LOCK:
            empty = {"projects": [], "active_project_id": None}
            return self._check_registry(_read_json(self._path("projects.json"), empty))

    def save_projects(self, data):
        with PROFILE_LOCK:
            self.load_projects()
            _write_json(self._path("projects.json"), self._check_registry(data))

    def list_projects(self):
        return self.load_projects()["projects"]

    def get_project(self, project_id):
        pid = _safe_id(project_id)
        project = next((p for p in self.list_projects() if p["id"] == pid), None)
        if project is not None:
            self.project_dir(pid)
            fs = ProjectFS(project["path"])
            if fs.identity != project.get("identity"):
                raise PermissionError("Папка проекта заменена. Выберите проект заново.")
        return project

    def add_project(self, path, analysis=None):
        fs = ProjectFS(path)
        root = str(fs.root)
        pid = _project_id(root)
        # Match the original folder, even after close_project removed its registry entry.
        with PROFILE_LOCK:
            data = self.load_projects()
            project = next((p for p in data["projects"] if p["id"] == pid), None)
            marker = self._path("projects", pid, "identity.json")
            identity = {"path": os.path.normcase(root), "identity": fs.identity}
            if _read_json(marker, identity) != identity or (project and project.get("identity") != fs.identity):
                raise PermissionError("Путь уже связан с другой папкой проекта.")
            if not marker.exists():
                _write_json(marker, identity)
            if project is None:
                project = {"id": pid, "name": fs.root.name, "path": root,
                           "identity": fs.identity, "last_task_id": None, "analysis": {}}
                data["projects"].append(project)
            project["opened_at"] = time.time()
            if analysis is not None:
                project["analysis"] = {key: value for key, value in analysis.items() if key != "readme"}
            data["active_project_id"] = pid
            self.save_projects(data)
            return project

    def update_project(self, project_id, **fields):
        if set(fields) - {"last_task_id", "analysis", "name"}:
            raise ValueError("Нельзя менять идентификатор и корень проекта.")
        with PROFILE_LOCK:
            data = self.load_projects()
            project = next((p for p in data["projects"] if p["id"] == project_id), None)
            if project is None:
                return None
            project.update(fields)
            self.save_projects(data)
            return project

    def close_project(self, project_id):
        with PROFILE_LOCK:
            data = self.load_projects()
            data["projects"] = [p for p in data["projects"] if p["id"] != project_id]
            if data.get("active_project_id") == project_id:
                data["active_project_id"] = data["projects"][0]["id"] if data["projects"] else None
            self.save_projects(data)
            return True

    def set_active_project(self, project_id):
        with PROFILE_LOCK:
            data = self.load_projects()
            if project_id is not None and not self.get_project(project_id):
                return False
            data["active_project_id"] = project_id
            self.save_projects(data)
            return True

    def create_task(self, project_id, title="Новая задача", model=None):
        with PROFILE_LOCK:
            if not self.get_project(project_id):
                raise ValueError("Проект не открыт.")
            now = time.time()
            task = {"id": uuid.uuid4().hex, "project_id": project_id, "model": model,
                    "title": (title or "Новая задача")[:120], "created": now, "updated": now,
                    "messages": [], "changes": [], "revision": 1}
            path = self.task_path(project_id, task["id"])
            if path.exists():
                raise FileExistsError("Идентификатор задачи уже используется.")
            _write_json(path, task, MAX_TASK_FILE_BYTES)
            try:
                self.update_project(project_id, last_task_id=task["id"])
            except Exception:
                path.unlink()
                raise
            return task

    def list_tasks(self, project_id):
        with PROFILE_LOCK:
            result = []
            folder = self.tasks_dir(project_id)
            if folder.exists():
                for path in folder.glob("*.json"):
                    task = self.get_task(project_id, path.stem)
                    if task is None:
                        continue
                    result.append({"id": task["id"], "title": task["title"],
                                   "created": task["created"], "updated": task["updated"],
                                   "message_count": len(task["messages"]),
                                   "change_count": len(task["changes"]),
                                   "pending_changes": sum(c.get("state") in ("prepared", "reverting")
                                                          for c in task["changes"])})
            return sorted(result, key=lambda item: item["updated"], reverse=True)

    def count_tasks(self, project_id):
        with PROFILE_LOCK:
            return sum(1 for path in self.tasks_dir(project_id).glob("*.json")
                       if self.task_path(project_id, path.stem).is_file())

    @staticmethod
    def _check_task(task, project_id, task_id):
        if (task.get("id") != task_id or task.get("project_id") != project_id
                or not isinstance(task.get("title"), str)
                or not isinstance(task.get("messages"), list) or not isinstance(task.get("changes"), list)
                or any(type(task.get(key)) not in (int, float) for key in ("created", "updated"))
                or type(task.get("revision", 0)) is not int):
            raise ValueError("Повреждён файл задачи или он принадлежит другому проекту.")
        ids = set()
        for message in task["messages"]:
            if (not isinstance(message, dict) or message.get("role") not in {"user", "assistant", "action", "status"}
                    or not isinstance(message.get("text", ""), str)):
                raise ValueError("Некорректная запись истории задачи.")
        for change in task["changes"]:
            if not isinstance(change, dict) or _safe_id(change.get("id")) in ids:
                raise ValueError("Некорректный журнал изменений.")
            ids.add(change["id"])
            relative_name(change.get("path"))
            if change.get("new_path") is not None:
                relative_name(change["new_path"])
        return task

    def get_task(self, project_id, task_id):
        with PROFILE_LOCK:
            task = _read_json(self.task_path(project_id, task_id))
            return self._check_task(task, project_id, task_id) if task is not None else None

    def save_task(self, task):
        with PROFILE_LOCK:
            pid, tid = task["project_id"], task["id"]
            self._check_task(task, pid, tid)
            current = self.get_task(pid, tid)
            if not current:
                raise FileNotFoundError("Задача удалена.")
            if current.get("revision", 0) != task.get("revision", 0):
                raise RuntimeError("Задача изменилась в другом окне. Обновите данные.")
            saved = dict(task, updated=time.time(), revision=task.get("revision", 0) + 1)
            _write_json(self.task_path(pid, tid), saved, MAX_TASK_FILE_BYTES)
            task.update(saved)

    def delete_task(self, project_id, task_id):
        with PROFILE_LOCK:
            path = self.task_path(project_id, task_id)
            task = self.get_task(project_id, task_id)
            if not task:
                return False
            # Retain change snapshots when removing task history. A prepared
            # transaction must first be recovered instead of losing its journal.
            if any(c.get("state") in ("prepared", "reverting") for c in task["changes"]):
                raise RuntimeError("Сначала завершите восстановление изменений задачи.")
            project = self.get_project(project_id)
            reset = project and project.get("last_task_id") == task_id
            if reset:
                remaining = [t for t in self.list_tasks(project_id) if t["id"] != task_id]
                self.update_project(project_id, last_task_id=remaining[0]["id"] if remaining else None)
            try:
                if task["changes"]:
                    archived = exact_child(self.task_backup_dir(project_id, task_id), "journal.json")
                    _write_json(archived, {"project_id": project_id, "id": task_id, "changes": task["changes"]})
                path.unlink()
            except Exception:
                if reset:
                    self.update_project(project_id, last_task_id=task_id)
                raise
            return True

    def append_message(self, task, role, text="", action=None, duration=None, extra=None,
                       files=None, images=None, image_names=None):
        entry = {"id": uuid.uuid4().hex, "role": role, "text": str(text or ""), "ts": time.time()}
        if action is not None:
            entry["action"] = action
        if duration is not None:
            entry["duration"] = round(float(duration), 3)
        if isinstance(extra, dict):
            for key, value in extra.items():
                if key not in entry and type(value) in (float, int):
                    entry[key] = round(value, 3)
        for key, values in (("files", files), ("images", images), ("image_names", image_names)):
            if values:
                entry[key] = values
        with PROFILE_LOCK:
            messages = [*task["messages"], entry]
            # Limit only the model's context. Earlier user turns stay on disk.
            # The atomic size check in save_task rejects an oversized update.
            draft = dict(task, messages=messages)
            self.save_task(draft)
            task.update(draft)
        return entry

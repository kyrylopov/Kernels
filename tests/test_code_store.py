import json
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend.storage import code_store
from backend.storage.code_store import CodeStore


class TestCodeStore(unittest.TestCase):
    def setUp(self):
        temp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict(os.environ, APPDATA=str(temp)))
        self.project = temp / "project"
        self.project.mkdir()
        self.store = CodeStore()
        self.pid = self.store.add_project(self.project)["id"]
        self.task = self.store.create_task(self.pid, "Задача")
        self.tid = self.task["id"]

    def test_persistence(self):
        self.store.set_code_model("demo")
        self.store.append_message(self.task, "user", "Привет", duration=3.1234, extra={"model_time": 2.0},
                                  files=[{"name": "a", "content": "text"}], images=["YQ=="], image_names=["i"])
        self.store.append_message(self.task, "assistant", "x" * 9999)
        other = CodeStore()
        self.assertEqual(other.get_code_model(), "demo")
        self.assertEqual(other.get_task(self.pid, self.tid), self.task)
        self.assertEqual(self.task["messages"][0]["duration"], 3.123)
        self.assertEqual(len(self.task["messages"][1]["text"]), 9999)
        self.assertEqual(other.list_tasks(self.pid)[0]["message_count"], 2)
        self.assertEqual(other.count_tasks(self.pid), 1)
        self.assertEqual(other.root.parent.name, "AIModelStore-Developer")

    def test_close_reopen_identity(self):
        self.store.close_project(self.pid)
        self.assertFalse(self.store.list_projects())
        self.assertEqual(self.store.add_project(self.project)["id"], self.pid)
        self.assertIsNotNone(self.store.get_task(self.pid, self.tid))
        self.project.rename(self.project.with_name("old"))
        self.project.mkdir()
        with self.assertRaises(PermissionError):
            self.store.get_project(self.pid)
        self.store.close_project(self.pid)
        with self.assertRaises(PermissionError):
            self.store.add_project(self.project)

    def test_delete_and_stale_task(self):
        other = self.store.create_task(self.pid, "Старая")
        self.store.delete_task(self.pid, other["id"])
        self.assertEqual(self.store.get_project(self.pid)["last_task_id"], self.tid)
        self.assertIsNone(self.store.get_task(self.pid, other["id"]))
        with self.assertRaises(FileNotFoundError):
            self.store.save_task(other)
        stale = self.store.get_task(self.pid, self.tid)
        self.store.append_message(self.task, "user", "test")
        with self.assertRaises(RuntimeError):
            self.store.append_message(stale, "user", "duplicate")
        self.assertFalse(stale["messages"])
        self.assertEqual(self.store.get_task(self.pid, self.tid), self.task)

    def test_history_retained_across_400_messages_and_size_failure(self):
        self.task["messages"] = [{"role": "status", "text": str(i)} for i in range(400)]
        self.store.append_message(self.task, "assistant", "ok")
        self.assertEqual(len(self.task["messages"]), 401)
        self.assertEqual(self.store.get_task(self.pid, self.tid)["messages"][0]["text"], "0")
        with patch.object(code_store, "MAX_TASK_FILE_BYTES", 100), self.assertRaises(RuntimeError):
            self.store.append_message(self.task, "user", "oversize")
        self.assertEqual(self.store.get_task(self.pid, self.tid), self.task)

    def test_reject_bad_id_and_internal_project(self):
        for bad in ("..", "../x", r"..\x", "C:/Windows", "/etc", "", "x" * 65, "name:stream", 1):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                self.store.delete_task(bad, self.tid)
            with self.assertRaises(ValueError):
                self.store.task_path(self.pid, bad)
            with self.assertRaises(ValueError):
                self.store.change_folder(self.pid, self.tid, bad)
        path = self.store.task_path(self.pid, self.tid)
        path.write_text(json.dumps(dict(self.task, project_id="other")))
        with self.assertRaises(ValueError):
            self.store.list_tasks(self.pid)
        with self.assertRaises(ValueError):
            self.store.save_task(self.task)

    def test_corruption_and_io_errors_preserve_previous_state(self):
        with patch.object(code_store.os, "replace", side_effect=OSError("disk full")), self.assertRaises(OSError):
            self.store.append_message(self.task, "user", "not saved")
        self.assertEqual(self.store.get_task(self.pid, self.tid), self.task)
        self.store.projects_file.write_bytes(b"{")
        with self.assertRaises(ValueError):
            self.store.close_project(self.pid)
        self.assertEqual(self.store.projects_file.read_bytes(), b"{")

    def test_project_directory_redirect(self):
        parent = self.store.project_dir(self.pid).parent
        original = parent.with_name("old")
        parent.rename(original)
        if os.name == "nt":
            import subprocess
            result = subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", str(parent), str(original)],
                                    capture_output=True)
            if result.returncode:
                self.skipTest("Could not create a junction in this environment")
        else:
            parent.symlink_to(original, target_is_directory=True)
        with self.assertRaises(PermissionError):
            self.store.delete_task(self.pid, self.tid)
        self.assertTrue((original / self.pid / "tasks" / (self.tid + ".json")).is_file())

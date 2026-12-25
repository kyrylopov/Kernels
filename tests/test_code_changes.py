import codecs
import os
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

from backend.services.code.changes import Changes
from backend.storage.code_store import CodeStore


class TestCodeChanges(unittest.TestCase):
    def setUp(self):
        temp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict(os.environ, APPDATA=str(temp)))
        self.root = temp / "project"
        self.root.mkdir()
        self.store = CodeStore()
        self.pid = self.store.add_project(self.root)["id"]
        self.tid = self.store.create_task(self.pid)["id"]
        self.changes = Changes(self.store, self.pid, self.tid)
        self.file = self.root / "main.py"
        self.before = codecs.BOM_UTF8 + b"one\r\ntwo\r\ntwo\r\n"
        self.file.write_bytes(self.before)
        self.reads = {"main.py": self.changes.fs.read_text("main.py")["sha256"]}

    def preview(self, tool="write_file", path="main.py", **args):
        return self.changes.preview_mutation(tool, dict(args, path=path), self.reads)

    def commit(self, *args, **kwargs):
        return self.changes.apply_mutation(self.preview(*args, **kwargs))["change"]

    def undo(self, change):
        plan = self.changes.preview_revert(change["id"])
        result = self.changes.apply_revert(plan)
        self.assertTrue(result["change"]["reverted"])

    def journal(self):
        return self.store.get_task(self.pid, self.tid)["changes"]

    def test_edit_diff_revert_preserves_bytes(self):
        with self.assertRaises(ValueError):
            self.preview("edit_file", old_text="two", new_text="2")
        with self.assertRaises(ValueError):
            self.preview("edit_file", old_text="two", new_text="2", replace_all="yes")
        plan = self.preview("edit_file", old_text="two", new_text="2", replace_all=True)
        self.assertEqual(self.file.read_bytes(), self.before)
        self.assertFalse(self.journal())
        self.assertIn("+2", plan["diff"])
        change = self.changes.apply_mutation(plan)["change"]
        self.assertEqual(self.file.read_bytes(), codecs.BOM_UTF8 + b"one\r\n2\r\n2\r\n")
        self.assertEqual(change["added"], 2)
        self.assertEqual(self.changes.diff_change(change["id"]), plan["diff"])
        self.undo(change)
        self.assertEqual(self.file.read_bytes(), self.before)
        with self.assertRaises(RuntimeError):
            self.changes.preview_revert(change["id"])

    def test_reject_stale_read_and_preview(self):
        plan = self.preview(content="different")
        self.file.write_text("external")
        with self.assertRaises(RuntimeError):
            self.changes.apply_mutation(plan)
        with self.assertRaises(PermissionError):
            self.preview(content="again")
        self.assertEqual(self.file.read_text(), "external")
        self.assertFalse(self.journal())

    def test_plan_cannot_be_forged_reused_or_cancelled(self):
        plan = self.preview(content="first")
        plan["path"] = "other.py"
        with self.assertRaises(PermissionError):
            self.changes.apply_mutation(plan)
        plan = self.preview(content="second")
        stop = threading.Event()
        stop.set()
        with self.assertRaises(InterruptedError):
            self.changes.apply_mutation(plan, stop)
        with self.assertRaises(PermissionError):
            self.changes.apply_mutation(plan)
        self.assertEqual(self.file.read_bytes(), self.before)
        self.assertFalse(self.journal())

    def test_overwrite_requires_complete_current_read(self):
        digest = self.reads.pop("main.py")
        with self.assertRaises(PermissionError):
            self.preview(content="x")
        self.reads["main.py"] = {"complete": False, "sha256": digest}
        with self.assertRaises(PermissionError):
            self.preview(content="x")
        change = self.commit("edit_file", old_text="one", new_text="1")
        self.undo(change)
        self.assertEqual(self.file.read_bytes(), self.before)

    def test_create_and_directory(self):
        change = self.commit(path="new/deep/text.txt", content="Привет")
        self.assertEqual((self.root / "new/deep/text.txt").read_text(encoding="utf-8"), "Привет")
        self.undo(change)
        self.assertFalse((self.root / "new").exists())
        change = self.commit("create_directory", "dir/deep")
        (self.root / "dir/deep/file").write_text("do not remove")
        with self.assertRaises(RuntimeError):
            self.changes.preview_revert(change["id"])
        (self.root / "dir/deep/file").unlink()
        self.undo(change)
        self.assertFalse((self.root / "dir").exists())

    def test_conflict_after_revert_preview_and_historical_diff(self):
        change = self.commit(content="changed")
        plan = self.changes.preview_revert(change["id"])
        self.file.write_text("late")
        with self.assertRaises(RuntimeError):
            self.changes.apply_revert(plan)
        self.assertIn("+changed", self.changes.diff_change(change["id"]))
        self.assertNotIn("late", self.changes.diff_change(change["id"]))
        self.assertEqual(self.file.read_text(), "late")

    def test_competing_tasks_and_revert_sequence(self):
        other = Changes(self.store, self.pid, self.store.create_task(self.pid)["id"])
        stale = other.preview_mutation("write_file", {"path": "main.py", "content": "two"}, self.reads)
        first = self.commit(content="first")
        with self.assertRaises(RuntimeError):
            other.apply_mutation(stale)
        self.reads["main.py"] = first["after_hash"]
        second = self.commit(content="second")
        with self.assertRaises(RuntimeError):
            self.changes.preview_revert(first["id"])
        self.undo(second)
        self.undo(first)
        self.assertEqual(self.file.read_bytes(), self.before)

    def test_rename_checks_both_ends(self):
        destination = self.root / "folder/new.py"
        change = self.commit("rename_path", new_path="folder/new.py")
        self.assertFalse(self.file.exists())
        self.file.write_text("external")
        with self.assertRaises(RuntimeError):
            self.changes.preview_revert(change["id"])
        with self.assertRaises(FileExistsError):
            self.preview("rename_path", new_path="folder/new.py")
        self.file.unlink()
        self.undo(change)
        self.assertFalse(destination.exists())
        self.assertEqual(self.file.read_bytes(), self.before)

    def test_missing_and_corrupt_backup_do_not_touch_destination(self):
        change = self.commit("rename_path", new_path="new.py")
        plan = self.changes.preview_revert(change["id"])
        backup = self.store.backup_path(self.pid, self.tid, change["id"], change["backup"])
        backup.write_bytes(b"corrupt")
        with self.assertRaises(RuntimeError):
            self.changes.apply_revert(plan)
        backup.unlink()
        with self.assertRaises(RuntimeError):
            self.changes.preview_revert(change["id"])
        self.assertEqual((self.root / "new.py").read_bytes(), self.before)

    def test_directory_delete_and_restore(self):
        folder = self.root / "folder"
        (folder / "nested").mkdir(parents=True)
        (folder / "nested/file").write_bytes(b"foo\x00bar")
        (folder / ".env").write_text("secret")
        with self.assertRaises(PermissionError):
            self.preview("delete_path", "folder")
        (folder / ".env").unlink()
        change = self.commit("delete_path", "folder")
        self.assertFalse(folder.exists())
        self.undo(change)
        self.assertEqual((folder / "nested/file").read_bytes(), b"foo\x00bar")

    def test_protected_paths(self):
        for rel in (".", "../x", "/x", ".env", ".git/config", "folder/.ssh/key"):
            with self.subTest(path=rel), self.assertRaises(PermissionError):
                self.preview("delete_path", rel)
        with self.assertRaises(PermissionError):
            self.preview("rename_path", new_path=".env")
        self.assertFalse(self.journal())

    def test_interruption_before_replace_can_close_journal(self):
        with patch("backend.services.code.changes._stage_write", side_effect=OSError("disk full")):
            with self.assertRaises(OSError):
                self.commit(content="changed")
        self.assertEqual(self.file.read_bytes(), self.before)
        change, = self.journal()
        self.assertEqual(change["state"], "prepared")
        self.undo(change)
        self.assertEqual(self.file.read_bytes(), self.before)

    def test_interruption_after_replace_can_be_reversed(self):
        save = self.store.save_task

        def fail_final(task):
            if task["changes"][-1]["state"] == "applied":
                raise OSError("disk full")
            return save(task)

        with patch.object(self.store, "save_task", side_effect=fail_final), self.assertRaises(OSError):
            self.commit(content="changed")
        self.assertEqual(self.file.read_bytes(), codecs.BOM_UTF8 + b"changed")
        self.assertEqual(self.store.list_tasks(self.pid)[0]["pending_changes"], 1)
        self.changes = Changes(CodeStore(), self.pid, self.tid)
        change, = self.journal()
        self.undo(change)
        self.assertEqual(self.file.read_bytes(), self.before)

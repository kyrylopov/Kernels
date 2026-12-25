"""Read the same temporary project through each Kernel Code entry point."""
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from backend.services.code.project_fs import ProjectFS, PathOutsideProject


class TestProjectFS(unittest.TestCase):
    def setUp(self):
        tmp = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.root = tmp / "Пример"
        self.root.mkdir()
        (self.root / "src").mkdir()
        (self.root / "src/main.py").write_text("print('hi')\n", encoding="utf-8")
        (self.root / "README.md").write_text("# demo", encoding="utf-8")
        self.fs = ProjectFS(self.root)

    def test_exact_resolution(self):
        self.assertEqual(self.fs.resolve(r".\src\main.py"), self.root / "src/main.py")
        for path in ["../other", "src/../other", "/absolute", "C:/Windows", "D:local",
                     "file.txt:ads", r"\\host\share", "con.txt", "src/NUL", "a/com1.log",
                     "LPT9", "a. ", "src/file.", "SHORT~1.txt"]:
            with self.subTest(path=path), self.assertRaises(PathOutsideProject):
                self.fs.resolve(path)
        with self.assertRaises(FileNotFoundError):
            self.fs.resolve("absent", must_exist=True)

    def test_secrets_and_ignored_folders(self):
        for name in [".env", ".ENV.local", "src/private.key", "id_ed25519", ".npmrc",
                     ".git/config", ".aws/config", ".ssh/known_hosts", "node_modules/meta.py"]:
            path = self.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("hidden token", encoding="utf-8")
            for read in (self.fs.read_text, self.fs.read_for_viewer):
                with self.subTest(name=name), self.assertRaises(PermissionError):
                    read(name)
        (self.root / ".env.example").write_text("HOST=local", encoding="utf-8")
        self.assertEqual(self.fs.read_text(".env.example")["text"], "HOST=local")
        self.assertEqual(self.fs.search("hidden")["results"], [])
        self.assertEqual({row["path"] for row in self.fs.tree()},
                         {"README.md", "src", "src/main.py", ".env.example"})
        (self.root / "README.md").write_text('api_key = "private_value"', encoding="utf-8")
        self.assertIsNone(self.fs.summary()["readme"])
        self.assertFalse(self.fs.search("private_value")["results"])

    def test_search_summary_and_limits(self):
        hit, = self.fs.search("HI", "*.py")["results"]
        self.assertEqual((hit["path"], hit["line"]), ("src/main.py", 1))
        self.assertEqual(self.fs.summary()["languages"]["Python"], 1)
        self.assertEqual(self.fs.summary()["readme"], "# demo")
        (self.root / "long").write_bytes(b"a\n" * 70_000 + b"tail")
        prefix = self.fs.read_text("long")
        self.assertTrue(prefix["truncated"])
        self.assertFalse(prefix["complete"])
        suffix = self.fs.read_text("long", 70_001)
        self.assertEqual(suffix["text"], "tail")
        self.assertFalse(suffix["complete"])
        self.assertEqual(suffix["sha256"], prefix["sha256"])
        self.assertTrue(self.fs.read_for_viewer("long")["complete"])
        with self.assertRaises(ValueError):
            self.fs.read_text("long", 0)
        (self.root / "binary").write_bytes(b"\0text")
        with self.assertRaises(ValueError):
            self.fs.read_for_viewer("binary")

    def test_replaced_project_and_walk_errors(self):
        errors = []
        with patch("os.listdir", side_effect=PermissionError("blocked")):
            self.assertEqual(self.fs.tree(errors=errors), [])
            self.assertTrue(errors)
            self.assertTrue(self.fs.summary()["incomplete"])
        self.root.rename(self.root.with_name("old"))
        self.root.mkdir()
        with self.assertRaises(PermissionError):
            self.fs.resolve("new")

    def test_linked_files(self):
        outside = self.root.parent / "other"
        outside.write_text("outside")
        (self.root / "README.md").unlink()
        try:
            os.link(outside, self.root / "README.md")
        except PermissionError:
            self.skipTest("No permission to create a hard link")
        self.assertIsNone(self.fs.summary()["readme"])
        self.assertFalse(self.fs.search("outside")["results"])
        with self.assertRaises(PermissionError):
            self.fs.read_for_viewer("README.md")

    def test_directory_link(self):
        outside = self.root.parent / "other"
        outside.mkdir()
        (outside / "test").write_text("outside")
        link = self.root / "linked"
        if os.name == "nt":
            result = subprocess.run(["cmd.exe", "/d", "/c", "mklink", "/J", str(link), str(outside)],
                                    capture_output=True)
            if result.returncode:
                self.skipTest("Could not create a junction in this environment")
        else:
            link.symlink_to(outside, target_is_directory=True)
        with self.assertRaises(PermissionError):
            self.fs.read_text("linked/test")
        self.assertFalse(self.fs.search("outside")["results"])
        self.assertFalse(any(row["path"].startswith("linked") for row in self.fs.tree()))

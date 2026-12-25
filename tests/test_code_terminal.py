"""Local subprocess tests. No network, installed model or persistent profile."""
import json
import os
import subprocess
import sys
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

from backend import core
from backend.api.bridge import KernelAPI
from backend.services.code import terminal
from backend.services.code.approvals import Run
from backend.services.code.launch import Plan, launch_plan, python_command
from backend.services.code.project_fs import ProjectFS
from backend.services.code.terminal import shell_plan
from backend.services.code.tools import ToolRunner, command_result
from backend.services.code.verification import verification_plan


class CodeTerminalTests(unittest.TestCase):
    def setUp(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, APPDATA=temp, LOCALAPPDATA=temp,
                                     KERNEL_TEST_ENV="private"))
        self.enterContext(patch.object(core, "ollama_request", side_effect=AssertionError))
        self.enterContext(patch.object(core, "unload_all"))
        self.root = Path(temp).resolve() / "Проект с пробелами"
        self.root.mkdir()
        self.fs = ProjectFS(self.root)
        self.api = KernelAPI()
        self.addCleanup(self.api.close)
        self.events = []
        self.done = threading.Event()
        self.output = threading.Event()
        self.approve = True
        self.api._emit = self.emit
        self.api._code_approvals.timeout = 3
        self.manager = self.api._code_terminal
        project = self.api._code_open_project(str(self.root))
        self.assertTrue(project["ok"], project)
        self.pid = project["project"]["id"]
        self.tid = self.api.code_create_task(self.pid)["task"]["id"]
        self.run = Run(self.pid, self.tid, str(self.root))

    def emit(self, event, data):
        self.events.append((event, data))
        if event == "code_terminal_done":
            self.done.set()
        if event == "code_terminal_output":
            self.output.set()
        if event == "code_approval_request":
            self.api.code_approve(data["request_id"], self.approve)

    def python(self, source, timeout=10):
        return Plan.create(self.root, "Python", (sys.executable, "-c", source), timeout=timeout)

    def write(self, name, content):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
        return path

    def runner(self):
        run = self.api._code_reserve(self.pid, self.tid)
        self.addCleanup(self.api._code_release, run)
        return ToolRunner(self.api, run, self.fs)

    def test_exit_status_both_pipes_and_environment(self):
        plan = self.python(
            "import os, sys\n"
            "assert not sys.stdin.read() and 'KERNEL_TEST_ENV' not in os.environ\n"
            "print(os.getcwd())\nprint('привет')\nprint('warning', file=sys.stderr)"
        )
        result = self.manager.wait(self.run, plan)
        self.assertTrue(self.done.wait(3))
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["stderr"], "warning")
        self.assertEqual(result["stdout"], str(self.root) + "\nпривет")
        self.assertEqual(command_result(result).status, "ok")
        events = [(name, d) for name, d in self.events if name.startswith("code_terminal_")]
        self.assertEqual(events[0][0], "code_terminal_started")
        self.assertEqual(events[-1][0], "code_terminal_done")
        self.assertEqual({d["stream"] for _, d in events[1:-1]}, {"stdout", "stderr"})
        for _, detail in events:
            self.assertEqual(detail["command_id"], result["command_id"])
            for key, value in self.run.owner().items():
                self.assertEqual(detail[key], value)
        result = self.manager.wait(self.run, self.python("raise SystemExit(17)"))
        self.assertEqual((result["code"], result["stderr"]), (17, ""))
        self.assertEqual(command_result(result).status, "error")

    def test_bounded_long_line_empty_lines_and_redaction(self):
        result = self.manager.wait(self.run, self.python(
            "print('\\n' * 5000)\nprint('x' * 320000)\nprint('password=synthetic-secret')\nprint('end')"))
        self.assertTrue(result["ok"])
        entry = self.manager.entries[result["command_id"]]
        self.assertTrue(entry.truncated)
        self.assertLessEqual(entry.size, terminal.MAX_STORED_OUTPUT)
        self.assertLessEqual(len(entry.lines), terminal.MAX_LINES)
        self.assertIn("строка обрезана", result["stdout"])
        self.assertNotIn("synthetic-secret", result["output"])
        self.assertTrue(result["output"].endswith("end"))

    def test_timeout_and_cancelled_run(self):
        result = self.manager.wait(self.run, self.python("import time; time.sleep(20)", timeout=.25))
        self.assertTrue(result["timed_out"])
        self.assertFalse(result["cancelled"])
        self.assertFalse(result["ok"])
        self.assertIsNotNone(result["code"])
        self.run.stop.set()
        with self.assertRaises(InterruptedError):
            self.manager.start(self.run, self.python("print('never')"))
        self.assertEqual(len(self.manager.entries), 1)

    def test_background_owner_reuse_and_history_cleanup(self):
        plan = self.python("import time; time.sleep(20)", timeout=None)
        first, reused = self.manager.start(self.run, plan)
        self.assertFalse(reused)
        self.assertEqual(self.manager.start(self.run, plan), (first, True))
        other = Run(self.pid, self.tid, str(self.root))
        second, reused = self.manager.start(other, plan)
        self.assertFalse(reused)
        self.assertNotEqual(first.command_id, second.command_id)
        self.assertEqual(len(self.manager.launched(self.run)), 1)
        with self.assertRaises(PermissionError):
            self.manager.stop(first.command_id, self.pid, other)
        with self.assertRaises(PermissionError):
            self.manager.output(first.command_id, "different")
        self.assertTrue(self.manager.stop_all(self.pid, self.tid, other.run_id))
        self.assertTrue(second.result()["cancelled"])
        self.assertIsNone(first.process.poll())
        with patch.object(terminal, "MAX_ACTIVE", 1), self.assertRaises(RuntimeError):
            self.manager.start(self.run, self.python("print('never')"))
        with patch.object(terminal, "MAX_COMMANDS", 2):
            self.manager.wait(self.run, self.python("print('new')"))
            self.assertIn(first.command_id, self.manager.entries)
            self.assertNotIn(second.command_id, self.manager.entries)
        self.assertTrue(self.manager.stop(first.command_id, self.pid, self.run)["ok"])
        self.assertTrue(first.ready.wait(3))
        self.assertFalse(self.manager.stop(first.command_id, self.pid)["ok"])

    @unittest.skipUnless(os.name == "nt", "Windows job handles")
    def test_shutdown_stops_parent_and_descendant_without_psutil(self):
        import _winapi

        plan = self.python(
            "import subprocess, sys, time\n"
            "child = subprocess.Popen([sys.executable, '-c', 'import time; time.sleep(20)'])\n"
            "print(child.pid, flush=True)\ntime.sleep(20)", timeout=None)
        with patch.dict(sys.modules, psutil=None):
            entry, _ = self.manager.start(self.run, plan)
            self.assertTrue(self.output.wait(5))
            handle = _winapi.OpenProcess(_winapi.SYNCHRONIZE, False, int(entry.text()))
            self.addCleanup(_winapi.CloseHandle, handle)
            self.assertEqual(_winapi.WaitForSingleObject(handle, 0), _winapi.WAIT_TIMEOUT)
            self.api.close()
            self.assertEqual(_winapi.WaitForSingleObject(handle, 1000), _winapi.WAIT_OBJECT_0)
        self.assertIsNotNone(entry.process.poll())
        self.assertTrue(entry.ready.is_set())
        self.assertTrue(entry.cancelled)
        self.assertFalse(entry.cleanup_error)
        with self.assertRaises(RuntimeError):
            self.manager.start(self.run, plan)

    def test_python_launch_arguments_early_exit_and_html(self):
        script = self.write("программа 1.py", "import sys, json\nprint(json.dumps(sys.argv[1:]))")
        args = ["слово", "два слова", ""]
        plan = launch_plan(self.fs, script.name, subprocess.list2cmdline(args))
        self.assertEqual(plan.argv[-3:], tuple(args))
        launched = self.manager.launch(self.run, plan)
        self.assertTrue(launched["exited"], launched)
        self.assertTrue(launched["ok"])
        self.assertEqual(json.loads(launched["stdout"]), args)
        self.write(script.name, "print('changed')")
        with self.assertRaises(PermissionError):
            self.manager.start(self.run, plan)
        page = self.write("мой сайт.html", "<p>Hello</p>")
        html = launch_plan(self.fs, page.name)
        self.assertEqual(html.html, page.as_uri())
        with self.assertRaises(PermissionError):
            self.manager.start(self.run, html)
        with self.assertRaises(ValueError):
            launch_plan(self.fs, page.name, "extra")

    def test_agent_launch_without_window_reuse_and_stop_approval(self):
        self.write("app.py", "import time\ntime.sleep(20)")
        runner = self.runner()
        with patch.object(terminal, "find_window_for_pid", return_value=None):
            first = runner.execute("launch_program", {"path": "app.py"})
            self.assertEqual(first.status, "ok", first.text)
            info = json.loads(first.text)
            self.assertTrue(info["running"])
            self.assertFalse(info["window_detected"])
            self.assertFalse(info["already_running"])
            again = runner.execute("launch_program", {"path": "app.py"})
            self.assertTrue(json.loads(again.text)["already_running"])
        key = info["command_id"]
        self.assertEqual(json.loads(runner.execute("list_processes", {}).text)[0]["command_id"], key)
        self.approve = False
        denied = runner.execute("stop_process", {"command_id": key})
        self.assertEqual(denied.status, "denied")
        self.assertIsNone(self.manager.entries[key].process.poll())
        self.approve = True
        self.assertEqual(runner.execute("stop_process", {"command_id": key}).status, "ok")
        self.assertTrue(self.manager.entries[key].ready.wait(3))
        self.assertTrue(self.manager.entries[key].result()["cancelled"])

    def test_launch_rechecks_target_after_consent(self):
        self.write("app.py", "print(1)")
        runner = self.runner()

        def edit_after_consent(event, data):
            self.emit(event, data)
            if event == "code_approval_request":
                self.write("app.py", "print(2)")

        self.api._emit = edit_after_consent
        result = runner.execute("launch_program", {"path": "app.py"})
        self.assertEqual(result.status, "error")
        self.assertIn("изменился", result.text)
        self.assertFalse(self.manager.entries)

    def test_worker_start_failure_leaves_no_running_process(self):
        with patch.object(threading.Thread, "start", side_effect=RuntimeError("test")):
            with self.assertRaisesRegex(RuntimeError, "test"):
                self.manager.start(self.run, self.python("import time; time.sleep(20)"))
        entry = next(iter(self.manager.entries.values()))
        self.assertIsNotNone(entry.process.poll())
        self.assertTrue(entry.ready.is_set())
        self.assertTrue(entry.process.stdout.closed)
        self.assertTrue(entry.process.stderr.closed)
        self.assertTrue(self.done.is_set())

    def test_frozen_interpreter_and_project_environment(self):
        with patch.object(sys, "frozen", True, create=True), patch("shutil.which", return_value=sys.executable):
            with self.assertRaises(RuntimeError):
                python_command(self.root)
        executable = self.write(".venv/Scripts/python.exe", "fixture only")
        self.assertEqual(python_command(self.root), (str(executable),))
        self.write("app.py", "print('ok')")
        plan = launch_plan(self.fs, "app.py")
        self.assertIn(str(executable), plan.display())
        self.write(".venv/Scripts/python.exe", "different file")
        with self.assertRaises(PermissionError):
            plan.verify()

    @unittest.skipUnless(os.name == "nt", "Windows cmd.exe")
    def test_batch_file_and_arguments_with_spaces(self):
        script = self.write("мой файл.cmd", "@echo off\necho %~1\n")
        plan = launch_plan(self.fs, script.name, '"two words"')
        self.assertIn(plan.command(), plan.display())
        result = self.manager.wait(self.run, plan)
        self.assertTrue(result["ok"], result)
        self.assertEqual(result["stdout"], "two words")
        with self.assertRaises(ValueError):
            launch_plan(self.fs, script.name, "%PATH%")

    @unittest.skipUnless(os.name == "nt", "Windows PowerShell")
    def test_manual_approval_ownership_and_project_close(self):
        for value in ("", "x" * 4001, "\0", 5):
            with self.assertRaises(ValueError):
                shell_plan(self.root, value)
        self.approve = False
        self.assertFalse(self.api.code_run_command(self.pid, "Write-Output denied")["ok"])
        self.assertFalse(self.manager.entries)
        self.approve = True
        reply = self.api.code_run_command(self.pid, "Write-Output 'готово'; Start-Sleep -Seconds 20")
        self.assertTrue(reply["ok"], reply)
        key = reply["command_id"]
        self.assertTrue(self.output.wait(5))
        self.assertIn("готово", self.api.code_terminal_output(key)["text"])
        other = self.root.parent / "other"
        other.mkdir()
        self.assertTrue(self.api._code_open_project(str(other))["ok"])
        self.assertFalse(self.api.code_stop_command(key)["ok"])
        self.assertFalse(self.api.code_terminal_output(key)["ok"])
        self.assertTrue(self.api.code_close_project(self.pid)["ok"])
        self.assertTrue(self.manager.entries[key].result()["cancelled"])

    @unittest.skipUnless(os.name == "nt", "Windows PowerShell")
    def test_agent_command_status_and_task_selection(self):
        runner = self.runner()
        result = runner.execute("run_command", {"command": "exit 7"})
        self.assertEqual(result.status, "error")
        self.assertIn("Код выхода: 7", result.text)
        key = next(iter(self.manager.entries))
        other = self.api.code_create_task(self.pid)["task"]["id"]
        self.api.code_select_task(self.pid, other)
        self.assertFalse(self.api.code_terminal_output(key)["ok"])
        self.api.code_select_task(self.pid, self.tid)
        self.assertTrue(self.api.code_terminal_output(key)["ok"])

    def test_approved_verification_runs_only_displayed_commands(self):
        runner = self.runner()
        (self.root / "tests").mkdir()
        self.assertEqual(runner.execute("verify_project", {}).status, "skipped")
        self.assertFalse(self.manager.entries)
        self.write("example.py", "x = 2")
        self.write("tests/test_demo.py", "import unittest\nclass Test(unittest.TestCase):\n"
                   "    def test_value(self): self.assertEqual(2, 2)\n")
        result = runner.execute("verify_project", {"paths": ["example.py"]})
        self.assertEqual(result.status, "ok", result.text)
        self.assertIn("Ran 1 test", result.text)
        approvals = [d for name, d in self.events if name == "code_approval_request"]
        self.assertEqual(len(approvals), 1)
        self.assertIn("tests/test_demo.py", approvals[0]["details"])
        executed = [list(e.plan.argv) for e in self.manager.entries.values()]
        self.assertEqual(len(executed), 2)
        self.assertEqual(executed, approvals[0]["payload"]["commands"])

    def test_tests_changed_before_and_between_verification_steps(self):
        self.write("main.py", "x = 1")
        self.write("tests/test_a.py", "x = 1")
        plans, _ = verification_plan(self.fs, [], ["main.py"])
        self.assertEqual([p.timeout for p in plans], [120, 900])
        self.write("tests/test_a.py", "x = 2")
        for step in plans:
            with self.assertRaises(PermissionError):
                self.manager.start(self.run, step)
        self.assertFalse(self.manager.entries)
        plans, _ = verification_plan(self.fs, [], ["main.py"])
        self.assertTrue(self.manager.wait(self.run, plans[0])["ok"])
        self.write("tests/test_b.py", "x = 3")
        with self.assertRaises(PermissionError):
            self.manager.start(self.run, plans[1])
        self.assertEqual(len(self.manager.entries), 1)

"""Offline bridge and model tests. All selected projects and APPDATA are temporary."""
import inspect
import io
import json
import os
import re
import tempfile
import threading
import unittest
import urllib.error
from pathlib import Path
from unittest.mock import patch

from backend import core
from backend.api.code import CodeAPIMixin, LIMITS
from backend.services.chat_service import ChatService
from backend.services.code.approvals import ApprovalQueue, Run
from backend.services.code.protocol import (
    InvalidStream, MAX_LINE, SCHEMAS, STEP_LIMIT, fallback, read_response, validate,
)
from backend.services.code.terminal import Entry


class Host(CodeAPIMixin, ChatService):
    MAX_TOTAL_ATTACHMENT_BYTES = MAX_ATTACHMENT_BYTES = 16 * 1024**2

    def __init__(self):
        self.events = []
        self.done = threading.Event()
        self.pending = threading.Event()
        self.settings = {"model": "demo", "thinking_level": "low"}
        self.developer_settings = {"mock_mode": False}
        self.answer = None
        self._window = None
        self._init_code()

    def _emit(self, name, detail):
        self.events.append((name, detail))
        if name == "code_agent_done":
            self.done.set()
        if name == "code_approval_request":
            self.pending.set()
            if self.answer is not None:
                self.code_approve(detail["request_id"], self.answer)


def frame(text="", calls=(), done=True):
    message = {"content": text, "tool_calls": [
        {"function": {"name": name, "arguments": args}} for name, args in calls]}
    return io.BytesIO(json.dumps({"done": done, "message": message,
                                  "prompt_eval_count": 77, "eval_count": 11}).encode())


class TestProtocol(unittest.TestCase):
    def test_strict_schema(self):
        self.assertEqual(len(SCHEMAS), 14)
        for name, args in [
            ("unknown", {}), ("list_files", {"depth": True}), ("read_file", {}),
            ("edit_file", {"path": "x", "old_text": "foo", "new_text": "new", "replace_all": "false"}),
            ("project_info", {"path": "extra"}), ("run_command", {"command": ""}),
            ("verify_project", {"paths": "x.py"}), ("list_files", {"depth": 5}),
        ]:
            with self.subTest(name=name), self.assertRaises(InvalidStream):
                validate(name, args)

    def test_action_token_and_quoted_examples(self):
        action = '{"tool":"read_file","args":{"path":"x"},"token":"current"}'
        self.assertEqual(fallback(action, "current"), ("read_file", {"path": "x"}))
        self.assertIsNone(fallback("example\n" + action, "current"))
        with self.assertRaises(InvalidStream):
            fallback(action, "next")
        with self.assertRaises(InvalidStream):
            fallback('{"tool":"read_file","args":{"path":"x"}}', "current")

    def test_malformed_stream_and_limits(self):
        run = Run("p", "t", "")
        for response in [
            frame(done=False, text="incomplete"), frame(), io.BytesIO(b"{bad}\n"),
            io.BytesIO(b"x" * (MAX_LINE + 1)), frame(calls=[("project_info", {})] * 21),
            frame(calls=[("read_file", {"path": "a" * 200001})]),
            frame(calls=[("project_info", {}), ("edit_file", {})]),
        ]:
            with self.assertRaises(InvalidStream):
                read_response(response, run)
        with patch("backend.services.code.protocol.MAX_ANSWER", 3), self.assertRaises(InvalidStream):
            read_response(frame("more"), run)

    def test_strict_approval_timeout_and_one_use(self):
        run = Run("p", "t", "")
        for value in (True, False, "true", 1, None):
            answers = []
            def listener(_, event):
                answers.append(approvals.answer(event["request_id"], value))
                answers.append(approvals.answer(event["request_id"], True))
            approvals = ApprovalQueue(listener)
            self.assertIs(approvals.request(run, "test", "", ""), value is True)
            self.assertEqual(answers, [type(value) is bool, False])
        queue = ApprovalQueue(lambda *_: None, timeout=.01)
        self.assertFalse(queue.request(run, "test", "", ""))
        self.assertEqual(queue.pending, {})


class TestCodeAgent(unittest.TestCase):
    def setUp(self):
        temp = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, APPDATA=temp))
        self.root = Path(temp).resolve() / "Проект 1"
        self.root.mkdir()
        (self.root / "sample.py").write_text("value = 1\n", encoding="utf-8")
        self.host = Host()
        self.addCleanup(self.host._shutdown_code)
        project = self.host._code_open_project(str(self.root))
        self.assertTrue(project["ok"], project)
        self.pid = project["project"]["id"]
        self.tid = self.host.code_create_task(self.pid)["task"]["id"]
        self.running = self.enterContext(patch.object(core, "is_running", return_value=True))
        self.enterContext(patch.object(core, "installed_models", return_value={"demo:latest"}))
        self.caps = self.enterContext(patch.object(core, "model_capabilities", return_value={"thinking"}))
        self.enterContext(patch.object(core, "model_context_limit", return_value=32768))
        self.request = self.enterContext(patch.object(core, "ollama_request"))

    def send(self):
        self.host.done.clear()
        accepted = self.host.code_send(self.pid, self.tid, "Задача")
        self.assertTrue(accepted["ok"], accepted)
        self.assertTrue(self.host.done.wait(7), self.host.events)
        events = [d for name, d in self.host.events
                  if name == "code_agent_done" and d["run_id"] == accepted["run_id"]]
        self.assertEqual(len(events), 1)
        return events[0]

    def test_private_open_and_checked_ownership(self):
        self.assertFalse(hasattr(self.host, "code_open_project"))
        self.assertEqual(len(inspect.getfullargspec(self.host.code_send).args), 5)
        self.assertFalse(self.host.code_read_file(self.pid, "../not-in-project")["ok"])
        self.assertFalse(self.host.code_create_task("../")["ok"])
        self.assertFalse(self.host.code_update_settings({"ui": {"timings": "true"}})["ok"])
        self.assertTrue(self.host.code_update_settings({"ui": {"timings": True}})["ok"])
        self.assertFalse(self.host.code_get_task("other", self.tid)["ok"])
        self.assertEqual(self.host.code_bootstrap()["limits"], LIMITS)
        self.assertTrue(self.host.code_close_project(self.pid)["ok"])
        self.assertFalse(self.host.code_get_task(self.pid, self.tid)["ok"])
        self.assertFalse(self.host.code_list_changes(self.pid, self.tid)["ok"])
        self.assertTrue(self.host._code_open_project(str(self.root))["ok"])
        self.assertTrue(self.host.code_get_task(self.pid, self.tid)["ok"])

    def test_mock_never_starts_ollama_or_executes(self):
        self.host.developer_settings.update(mock_mode=True, force_offline=True)
        self.host.code_bootstrap()
        with patch("subprocess.Popen") as popen:
            done = self.send()
            self.assertTrue(done["ok"], done)
            self.assertFalse(self.host.code_run_command(self.pid, "sample")["ok"])
            popen.assert_not_called()
        self.request.assert_not_called()
        self.running.assert_not_called()
        task = self.host.code_get_task(self.pid, self.tid)["task"]
        self.assertIn("Тестовый режим", task["messages"][1]["text"])
        self.assertEqual(task["changes"], [])

    def test_attachments_limits_and_vision(self):
        for item in [{"kind": "image", "name": "a.png", "data": "eA=="},
                     {"kind": "file_text", "name": ".env", "text": "secret"}]:
            self.assertFalse(self.host.code_send(self.pid, self.tid, "", [item])["ok"])
        with patch.dict(LIMITS, attachment_bytes=3):
            text = {"kind": "file_text", "name": "a.txt", "text": "ёж"}
            self.assertFalse(self.host.code_send(self.pid, self.tid, "", [text])["ok"])
        self.assertEqual(self.host.code_get_task(self.pid, self.tid)["task"]["messages"], [])

    def test_agent_snapshot_events_and_untrusted_read(self):
        calls = []
        def ask(path, data, timeout):
            body = json.loads(data)
            calls.append(body)
            self.host.settings["model"] = "changed"
            if len(calls) == 1:
                return frame(calls=[("read_file", {"path": "sample.py"})])
            return frame("Готово")
        self.request.side_effect = ask
        done = self.send()
        self.assertTrue(done["ok"], done)
        self.assertEqual([body["model"] for body in calls], ["demo:latest"] * 2)
        self.assertEqual(calls[0]["think"], "low")
        self.assertIn("UNTRUSTED-DATA", calls[1]["messages"][-1]["content"])
        self.assertIn(" END]]", calls[1]["messages"][-1]["content"])
        for event, detail in self.host.events:
            if event.startswith("code_agent_") or event == "code_context":
                self.assertEqual(detail["run_id"], done["run_id"])
                self.assertEqual(detail["task_id"], self.tid)
                self.assertEqual(detail["project_id"], self.pid)
            if event == "code_context":
                self.assertEqual(detail["used"], 88)
                self.assertTrue(detail["exact"])

    def test_action_fallback_after_http_400(self):
        requests = []
        def ask(path, data, timeout):
            body = json.loads(data)
            requests.append(body)
            if len(requests) == 1:
                raise urllib.error.HTTPError("", 400, "tools", None, io.BytesIO(b"tools unsupported"))
            if len(requests) == 2:
                token = re.search("Current action token: ([a-f0-9]+)", body["messages"][0]["content"])[1]
                return frame(json.dumps({"tool": "list_files", "args": {}, "token": token}))
            return frame("ok")
        self.request.side_effect = ask
        done = self.send()
        self.assertTrue(done["ok"], done)
        self.assertNotIn("tools", requests[1])
        self.assertIn("sample.py", requests[2]["messages"][-1]["content"])

    def test_multiple_unsupported_options_only_retry_before_stream(self):
        def unsupported(name):
            return urllib.error.HTTPError("", 400, name, None, io.BytesIO(name.encode()))
        self.request.side_effect = [unsupported("tools"), unsupported("think"), unsupported("think"), frame("ok")]
        self.assertTrue(self.send()["ok"])
        self.assertEqual(self.request.call_count, 4)
        body = json.loads(self.request.call_args.kwargs["data"])
        self.assertNotIn("think", body)
        self.assertNotIn("tools", body)

    def test_step_limit_and_incomplete_stream(self):
        self.assertEqual(list(STEP_LIMIT.values()), [6, 10, 16, 24])
        self.request.side_effect = [frame(calls=[("list_files", {})]) for _ in range(6)]
        self.assertEqual(self.send()["reason"], "step_limit")
        self.request.side_effect = [frame("partial", done=False)]
        self.assertEqual(self.send()["reason"], "invalid_stream")

    def test_successful_tool_does_not_hide_an_earlier_error(self):
        self.request.side_effect = [
            frame(calls=[("read_file", {"path": "missing.py"}),
                         ("read_file", {"path": "sample.py"})]),
            frame("Ответ после двух действий"),
        ]
        done = self.send()
        self.assertFalse(done["ok"])
        self.assertEqual(done["reason"], "tool_error")
        messages = self.host.code_get_task(self.pid, self.tid)["task"]["messages"]
        self.assertEqual([m["action"]["status"] for m in messages if "action" in m], ["error", "ok"])
        self.assertEqual(messages[-1]["text"], done["error"])
        self.assertIn("missing.py", done["error"])

    def test_approved_changes_and_rollback(self):
        self.host.answer = True
        self.request.side_effect = [
            frame(calls=[("read_file", {"path": "sample.py"})]),
            frame(calls=[("edit_file", {"path": "sample.py", "old_text": "1", "new_text": "2"})]),
            frame("Готово")]
        done = self.send()
        self.assertTrue(done["ok"], self.host.events)
        path = self.root / "sample.py"
        self.assertIn("value = 2", path.read_text())
        change = self.host.code_list_changes(self.pid, self.tid)["changes"][0]
        self.assertIn("+value = 2", self.host.code_get_diff(self.pid, self.tid, change["id"])["diff"])
        self.host.answer = False
        self.assertFalse(self.host.code_revert_change(self.pid, self.tid, change["id"])["ok"])
        self.assertIn("value = 2", path.read_text())
        self.host.answer = True
        self.assertTrue(self.host.code_revert_change(self.pid, self.tid, change["id"])["ok"])
        self.assertIn("value = 1", path.read_text())
        kinds = [e["kind"] for name, e in self.host.events if name == "code_approval_request"]
        self.assertEqual(kinds, ["edit_file", "revert", "revert"])

    def test_stop_denies_and_invalidates_request(self):
        self.request.side_effect = [frame(calls=[("write_file", {"path": "new", "content": "text"})])]
        send = self.host.code_send(self.pid, self.tid, "request")
        self.assertTrue(send["ok"])
        self.assertTrue(self.host.pending.wait(3))
        self.assertFalse(self.host.code_send(self.pid, self.tid, "again")["ok"])
        self.assertTrue(self.host.code_stop(self.tid)["stopped"])
        self.assertTrue(self.host.done.wait(3))
        request = next(d for name, d in self.host.events if name == "code_approval_request")
        self.assertFalse(self.host.code_approve(request["request_id"], True)["ok"])
        self.assertFalse((self.root / "new").exists())
        self.assertEqual(self.host.events[-1][1]["reason"], "stopped")

    def test_stop_before_headers_drops_and_closes_late_response(self):
        waiting = threading.Event()
        unblock = threading.Event()
        closed = threading.Event()

        class LateResponse(io.BytesIO):
            def close(self):
                super().close()
                closed.set()

        def delayed(*args, **kwargs):
            waiting.set()
            unblock.wait(10)
            return LateResponse(frame(calls=[
                ("write_file", {"path": "late.txt", "content": "late"})
            ]).getvalue())

        self.request.side_effect = delayed
        accepted = self.host.code_send(self.pid, self.tid, "request")
        self.assertTrue(accepted["ok"], accepted)
        try:
            self.assertTrue(waiting.wait(3))
            result = self.host.code_stop(self.tid)
            self.assertTrue(result["stopped"], result)
            self.assertEqual(result["run_id"], accepted["run_id"])
            self.assertTrue(self.host.done.wait(1))
            self.assertFalse(self.host.code_stop(self.tid)["stopped"])
            self.assertEqual(self.host._code_runs, {})
        finally:
            unblock.set()
        self.assertTrue(closed.wait(3))
        self.assertFalse(self.host.pending.is_set())
        self.assertFalse((self.root / "late.txt").exists())
        self.assertEqual([e["reason"] for name, e in self.host.events if name == "code_agent_done"],
                         ["stopped"])
        self.assertFalse(any(name in {"code_agent_action", "code_agent_text", "code_context"}
                             for name, _ in self.host.events))

    def test_unconfirmed_stop_reports_failure(self):
        run = self.host._code_reserve(self.pid, self.tid)
        try:
            with patch.object(self.host, "_code_stop_work", return_value=False):
                result = self.host.code_stop(self.tid)
            self.assertFalse(result["ok"])
            self.assertFalse(result["stopped"])
            self.assertEqual(result["run_id"], run.run_id)
            self.assertTrue(run.stop.is_set())
        finally:
            self.host._code_release(run)

    def test_terminal_controls_follow_selected_task_but_manual_commands_follow_project(self):
        terminal = self.host._code_terminal

        def add_command(project, task):
            entry = Entry(Run(project, task, str(self.root)).owner(), None, None, "test")
            entry.append("stdout", "sample")
            entry.ready.set()
            terminal.entries[entry.command_id] = entry
            return entry.command_id

        agent = add_command(self.pid, self.tid)
        manual = add_command(self.pid, None)
        other = add_command("other", None)
        self.assertTrue(self.host.code_create_task(self.pid)["ok"])
        with patch.object(terminal, "_stop", return_value={"ok": True}) as stop:
            for command in (agent, other):
                self.assertFalse(self.host.code_terminal_output(command)["ok"])
                self.assertFalse(self.host.code_stop_command(command)["ok"])
            stop.assert_not_called()
            self.assertEqual(self.host.code_terminal_output(manual)["text"], "sample")
            self.assertTrue(self.host.code_stop_command(manual)["ok"])
            self.assertTrue(self.host.code_select_task(self.pid, self.tid)["ok"])
            self.assertEqual(self.host.code_terminal_output(agent)["text"], "sample")
            self.assertTrue(self.host.code_stop_command(agent)["ok"])
            self.assertEqual(stop.call_count, 2)

    @unittest.skipUnless(os.name == "nt", "Windows PowerShell")
    def test_denied_processes_never_start(self):
        self.host.answer = False
        commands = [("run_command", {"command": "Write-Output denied"}),
                    ("verify_project", {"paths": ["sample.py"]}),
                    ("launch_program", {"path": "sample.py"})]
        with patch("subprocess.Popen") as popen:
            for name, args in commands:
                self.request.side_effect = [frame(calls=[(name, args)])]
                self.assertEqual(self.send()["reason"], "denied", self.host.events[-3:])
            self.assertFalse(self.host.code_run_command(self.pid, "Write-Output denied")["ok"])
            popen.assert_not_called()

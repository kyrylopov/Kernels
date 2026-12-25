"""Joint regressions for the actual desktop bridge with an isolated user profile."""
import io
import json
import os
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

from backend import core
from backend.api.bridge import KernelAPI


class Workspaces(unittest.TestCase):
    def setUp(self):
        root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.dict(os.environ, APPDATA=str(root / "profile")))
        self.folder = root / "workspace"
        self.folder.mkdir()
        (self.folder / "sample.txt").write_text("only in code", encoding="utf-8")
        self.api = KernelAPI()
        self.addCleanup(self.api.close)
        self.api.developer_settings.update(mock_mode=True, force_offline=True, mock_delay_ms=75)
        self.events = []
        self.end = {kind: threading.Event() for kind in ("chat_done", "code_agent_done")}
        def emit(name, data):
            self.events.append((name, data))
            if name in self.end:
                self.end[name].set()
        self.api._emit = emit

    def project_task(self):
        result = self.api._code_open_project(str(self.folder))
        self.assertTrue(result["ok"], result)
        project = result["project"]["id"]
        task = self.api.code_create_task(project, "Integration")["task"]["id"]
        return project, task

    def wait_done(self):
        for name, event in self.end.items():
            self.assertTrue(event.wait(5), (name, self.events))
        self.assertNotIn("chat_error", dict(self.events))
        self.assertNotIn("code_agent_error", dict(self.events))

    def test_code_bootstrap_retries_failed_storage_without_restarting_chat(self):
        self.enterContext(patch.dict(os.environ, APPDATA=str(self.folder.parent / "retry-profile")))
        conflict = Path(core.data_dir()) / "kernel_code"
        conflict.write_bytes(b"keep")
        with patch.object(core, "log_error") as log:
            api = KernelAPI()
            self.addCleanup(api.close)
            api.developer_settings.update(mock_mode=True, force_offline=True)
            self.assertIsNone(api._code_store)
            self.assertFalse(api.code_bootstrap()["ok"])
            self.assertTrue(api.bootstrap()["developer_build"])
            self.assertTrue(log.called)
        self.assertEqual(conflict.read_bytes(), b"keep")
        conflict.rename(conflict.with_suffix(".saved"))
        api._code_origin_trusted = False
        self.assertFalse(api.code_bootstrap()["ok"])
        self.assertFalse(conflict.exists())
        api._code_origin_trusted = True
        state = api.code_bootstrap()
        self.assertTrue(state["ok"], state)
        self.assertTrue(conflict.is_dir())
        self.assertEqual(state["projects"], [])
        self.assertIsNone(state["active_project_id"])
        self.assertEqual(state["tasks"], [])
        self.assertIsNone(state["active_task_id"])

    def test_isolation_and_reload(self):
        api = self.api
        api._code_origin_trusted = False
        self.assertFalse(api.code_bootstrap()["ok"])
        self.assertTrue(api.bootstrap()["developer_build"])
        api._code_origin_trusted = True
        project, task = self.project_task()
        self.assertEqual(api.code_read_file(project,"sample.txt")["text"], "only in code")
        with patch.object(core,"ollama_request") as transport:
            chat = api.send_message({"content":"ordinary draft"})
            run = api.code_send(project, task, "code draft")
            self.assertTrue(chat["ok"] and run["ok"], (chat,run))
            self.wait_done()
            self.assertFalse(api.code_run_command(project, "Write-Output test")["ok"])
            transport.assert_not_called()
        self.assertFalse(api.code_stop(chat["task_id"])["stopped"])
        self.assertFalse(api.stop_generation(task)["ok"])
        self.assertEqual(dict(self.events)["code_agent_done"]["run_id"],run["run_id"])
        self.assertTrue(api.update_setting("last_workspace", "kernel_code")["ok"])
        self.assertTrue(api.save_appearance({"version":1,"draft":{"base":"light"}}))
        api.close()
        restored = KernelAPI()
        self.addCleanup(restored.close)
        restored.developer_settings.update(force_offline=True)
        self.assertEqual(restored.bootstrap()["appearance"]["draft"]["base"], "light")
        self.assertEqual(restored.settings["last_workspace"],"kernel_code")
        code = restored.code_bootstrap()
        self.assertEqual((code["active_project_id"],code["active_task_id"]),(project,task))
        entries = restored.code_get_task(project,task)["task"]["messages"]
        self.assertEqual(entries[0]["text"],"code draft")
        self.assertNotIn("ordinary draft",str(entries))
        self.assertEqual(restored.get_chats()[0]["messages"][0]["content"],"ordinary draft")
        self.assertNotIn("code draft",str(restored.get_chats()))
        self.assertTrue(restored.delete_chats([chat["chat_id"]])["ok"])
        self.assertEqual(restored.code_get_task(project,task)["task"]["messages"],entries)
        self.assertEqual((self.folder / "sample.txt").read_text(),"only in code")

    def test_shared_local_transport_has_distinct_prompts_and_stores(self):
        api = self.api
        api.developer_settings.update(mock_mode=False,force_offline=False)
        project,task = self.project_task()
        self.assertTrue(api.code_set_model("test")["ok"])
        api.settings.update(system_prompt="private chat instruction")
        bodies = []
        def request(path, data, **kwargs):
            self.assertEqual(path,"/api/chat")
            body = json.loads(data)
            bodies.append(body)
            code = "tools" in body
            answer = "project result" if code else "chat result"
            frame = {"done":True,"message":{"content":answer},"eval_count":2,"prompt_eval_count":17}
            return io.BytesIO(json.dumps(frame).encode()+b"\n")
        with patch.object(core,"ollama_request",side_effect=request), patch.object(core,"model_loaded",return_value=True), \
             patch.object(core,"model_capabilities",return_value={"tools"}), patch.object(core,"is_running",return_value=True), \
             patch.object(core,"model_context_limit",return_value=32768), patch.object(core,"installed_models",return_value={"test:latest"}):
            self.assertTrue(api.send_message({"content":"ordinary","model":"test"})["ok"])
            self.assertTrue(api.code_send(project,task,"project question")["ok"])
            self.wait_done()
        chat_body, = [b for b in bodies if "tools" not in b]
        code_body, = [b for b in bodies if "tools" in b]
        self.assertEqual(len(code_body["tools"]),14)
        self.assertNotIn("private chat instruction", str(code_body))
        self.assertNotIn("project question", str(chat_body))
        self.assertEqual(api.get_chats()[0]["messages"][-1]["content"], "chat result")
        self.assertIn("project result", str(api.code_get_task(project,task)["task"]["messages"]))

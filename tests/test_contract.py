import inspect
import re
import json
import os
import subprocess
import tempfile
import threading
from unittest.mock import patch
from scripts.build import node_command
from backend import core
import unittest
from pathlib import Path
from backend.api.bridge import KernelAPI

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / "frontend/src"


class ContractTests(unittest.TestCase):
    def test_bridge_methods_and_payloads(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, APPDATA=folder))
        api = KernelAPI()
        self.addCleanup(api.close)
        api.developer_settings.update(force_offline=True, mock_mode=True, mock_delay_ms=0)
        methods = {key: len(inspect.signature(fn).parameters)
                   for key, fn in inspect.getmembers(api, inspect.ismethod)
                   if not key.startswith("_")}
        events, replies = [], []
        done = threading.Event()

        def emit(event, detail):
            events.append((event, detail))
            if event in ("chat_done", "chat_error"):
                done.set()

        def call(name, *args):
            result = getattr(api, name)(*args)
            replies.append((name, result))
            return result

        api._emit = emit
        options = [dict(creativity=c, num_ctx_label=n)
                   for c in core.CREATIVITY for n in core.CTX_OPTIONS]
        call("bootstrap")
        call("get_connection_status")
        call("code_bootstrap")
        call("code_get_model")
        call("code_get_settings")
        call("code_refresh_models")
        call("code_model_status")
        self.assertNotIn("code_open_project", methods)
        self.assertNotIn("code_approve_all", methods)
        call("update_setting", "monitoring", False)
        call("update_developer_setting", "mock_delay_ms", 0)
        call("send_message", {"content": 1})
        result = call("send_message", {"content": "ping", "model": "test", "generation_options": options[0]})
        self.assertTrue(done.wait(5))
        self.assertIn("chat_done", dict(events))
        call("get_chats")
        call("export_chat", result["chat_id"])
        call("delete_chats", [])
        call("delete_chats", [result["chat_id"]])
        call("delete_chat", result["chat_id"])
        call("export_chat", result["chat_id"])
        payload = dict(methods=methods, replies=replies, events=events, options=options)
        subprocess.run([node_command(), "tests/bridge.mjs"], cwd=ROOT / "frontend",
                       input=json.dumps(payload).encode(), check=True)

    def test_single_button_component(self):
        for file in SRC.rglob("*.ts*"):
            if file.name == "Button.tsx":
                continue
            with self.subTest(file=file.name):
                self.assertNotRegex(file.read_text(encoding="utf-8"),
                                    r"""<button\b|createElement\(["']button["']""")

    def test_local_bundle(self):
        directory = ROOT / "frontend/dist"
        html = (directory / "index.html").read_text(encoding="utf-8")
        assets = re.findall(r'(?:src|href)="([^"]+)"', html)
        self.assertGreaterEqual(len(assets), 2)
        for path in assets:
            self.assertTrue(path.startswith("./assets/"))
            self.assertTrue((directory / path).is_file())


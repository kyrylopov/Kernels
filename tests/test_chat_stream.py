import io
import json
import os
import tempfile
import threading
import unittest
import urllib.error
from unittest.mock import patch

from backend import core
from backend.api.bridge import KernelAPI
from backend.services.chat_stream import ThinkFilter


def stream(*items):
    return io.BytesIO(b"".join(json.dumps(item).encode() + b"\n" for item in items))


class GenerationTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, APPDATA=folder))
        self.api = KernelAPI()
        self.addCleanup(self.api.close)
        self.api.developer_settings.update(mock_mode=False, force_offline=False)
        self.events = []
        self.end = threading.Event()
        def emit(event, data):
            self.events.append((event, data))
            if event in ("chat_done", "chat_error"):
                self.end.set()
        self.api._emit = emit

    def test_split_tags_and_code(self):
        f = ThinkFilter()
        answer = "".join(f.feed(part) for part in ["A<thi", "nk>hidden</th", "ink>B", chr(96), "<think>", chr(96)])
        self.assertEqual(answer + f.flush(), "AB" + chr(96) + "<think>" + chr(96))

    def test_partial_stream_is_not_success(self):
        with patch.object(core, "ollama_request", return_value=stream({"message":{"content":"hi"}})):
            with self.assertRaisesRegex(RuntimeError, "done"):
                self.api._stream_chat_once({}, "t", threading.Event(), False)

    def test_context_and_prompt(self):
        meta = {}
        messages = [{"role": "user", "content": "a" * 80000}, {"role": "user", "content":"test"}]
        options = dict(system_prompt="custom", num_predict=800, context_mode="max")
        with patch.object(core, "model_context_limit", return_value=8192):
            body = self.api._chat_body("x", messages, meta=meta, generation_options=options)
        self.assertEqual(body["messages"][0]["content"], "custom")
        self.assertEqual(body["messages"][-1], messages[-1])
        self.assertTrue(meta["history_trimmed"])
        self.assertEqual(body["options"]["num_ctx"], 8192)
        self.assertEqual(body["options"]["num_predict"], 800)

    def test_unsupported_think(self):
        def error():
            return urllib.error.HTTPError("http://127.0.0.1:11434", 400, "", {}, io.BytesIO(b"think unsupported"))
        body = {"think":"high"}
        with patch.object(core, "ollama_request", side_effect=[error(),error(),stream({"done":True})]) as request:
            self.api._stream_chat_once(body, "a", threading.Event(), False)
            self.assertEqual(request.call_count, 3)
            self.assertNotIn("think", body)

    def test_thinking_only_retry_and_durable_answer(self):
        self.api.settings.update(thinking_level="high", show_thinking=False)
        attempts = [stream({"message":{"thinking":"reason"}, "done":True, "done_reason":"length"}),
                    stream({"message":{"content":"OK"}, "done":True, "eval_count":3, "prompt_eval_count":17})]
        with patch.object(core, "is_running", return_value=True), patch.object(core, "model_loaded", return_value=True), \
                patch.object(core, "model_capabilities", return_value={"thinking"}), \
                patch.object(core, "model_thinking_options", return_value={"values":["low","high"]}), \
                patch.object(core, "ollama_request", side_effect=attempts) as request:
            result = self.api.send_message({"model":"m", "content":"hello", "regenerate_style":"short"})
            self.assertTrue(result["ok"], result)
            self.assertTrue(self.end.wait(5))
            bodies = [json.loads(c.kwargs["data"]) for c in request.call_args_list]
        self.assertEqual([x["think"] for x in bodies], ["high", "low"])
        self.assertIn(core.REGEN_TEXT["short"], bodies[0]["messages"][-1]["content"])
        self.assertEqual(self.events[-1][0], "chat_done")
        user, reply = core.load_chats()[0]["messages"]
        self.assertEqual(user["content"], "hello")
        self.assertEqual(reply["content"], "OK")
        self.assertEqual(reply["context_tokens"], 20)
        self.assertIn("elapsed", reply)

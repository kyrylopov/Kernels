import io
import json
import os
import tempfile
import threading
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from backend import core
from backend.api.bridge import KernelAPI
from backend.storage import appearance_store

OPTIONS = {"creativity": "Точнее", "num_ctx_label": "8 192"}


class DeveloperTests(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.dict(os.environ, APPDATA=folder))
        self.api = KernelAPI()
        self.addCleanup(self.api.close)
        self.api.developer_settings.update(force_offline=True, mock_mode=True, mock_delay_ms=0)
        self.events = []
        self.end = threading.Event()

        def emit(event, detail=None):
            self.events.append((event, detail))
            if event in ("chat_done", "chat_error"):
                self.end.set()

        self.api._emit = emit

    def test_bootstrap(self):
        data = self.api.bootstrap()
        self.assertTrue(data["developer_build"])
        self.assertTrue(data["models"])
        self.assertTrue(data["developer_settings"]["mock_mode"])
        # Shipped defaults: every developer toggle is off, so a fresh install
        # never answers with the mock chat or pretends to be offline.
        for key, value in KernelAPI.DEVELOPER_SETTING_DEFAULTS.items():
            if isinstance(value, bool):
                self.assertFalse(value, key)
        self.assertEqual(Path(core.data_dir()).name, "AIModelStore-Developer")
        self.assertEqual(Path(core.models_file()), self.api._catalog_path)

    def test_metrics_use_shared_system_samples(self):
        readings = [
            SimpleNamespace(user=10, system=10, idle=80),
            SimpleNamespace(user=12, system=13, idle=95),
            SimpleNamespace(user=12, system=13, idle=115),
            SimpleNamespace(user=100, system=90, idle=200),
        ]
        values = []
        with patch.object(core, "psutil") as stats, patch.object(core, "read_gpu", return_value={"gpu_load": "8%"}), \
                patch("backend.services.monitoring.monotonic", side_effect=[0, 1, 2, 10]):
            stats.cpu_times.side_effect = readings
            stats.virtual_memory.return_value.percent = 44
            for _ in readings:
                worker = threading.Thread(target=lambda: values.append(self.api.get_metrics()))
                worker.start()
                worker.join(2)
                self.api._gpu_thread.join(2)
            self.assertEqual([m["cpu_load"] for m in values], ["—", "25%", "0%", "—"])
            self.assertEqual(values[1]["ram"], "44%")
            self.assertEqual(values[1]["gpu_load"], "8%")

    def test_invalid_settings_and_request(self):
        for payload in [None, {"content": 1}, {"content":"x", "generation_options":dict(OPTIONS, creativity="bad")}]:
            self.assertFalse(self.api.send_message(payload)["ok"])
        self.assertEqual(self.api.get_chats(), [])

    def test_chat_round_trip(self):
        result = self.api.send_message({"content": "Привет", "generation_options": OPTIONS})
        self.assertTrue(result["ok"], result)
        self.assertTrue(self.end.wait(5))
        events = dict(self.events)
        self.assertIn("chat_done", events)
        self.assertIn("chat_chunk", events)
        chat = core.load_chats()[0]
        self.assertEqual(chat["messages"][-1]["content"], events["chat_done"]["answer"])
        self.assertEqual(chat["generation_options"], OPTIONS)
        self.assertTrue(self.api.rename_chat(chat["id"], "Новое имя")["ok"])
        self.assertEqual(core.load_chats()[0]["title"], "Новое имя")
        self.assertTrue(self.api.delete_chat(chat["id"])["ok"])
        self.assertEqual(core.load_chats(), [])

    def test_bulk_delete_is_atomic_and_scoped(self):
        chats = [{"id": name, "title": name, "messages": []} for name in ("a", "b", "c")]
        self.api.chats = chats.copy()
        self.assertTrue(core.save_chats(chats))
        stop = threading.Event()
        self.api._tasks["task"] = stop
        self.api._task_chats["task"] = "b"
        for invalid in [None, "ab", [], [None], ["a", ""], ["b", 42]]:
            self.assertFalse(self.api.delete_chats(invalid)["ok"])
        with patch.object(core, "save_chats", return_value=False) as save:
            self.assertFalse(self.api.delete_chats(["b", "a"])["ok"])
            save.assert_called_once_with([chats[2]])
        self.assertEqual(self.api.get_chats(), chats)
        self.assertEqual(core.load_chats(), chats)
        self.assertFalse(stop.is_set())
        self.assertEqual(self.events, [])
        with patch.object(core, "save_chats", wraps=core.save_chats) as save:
            self.assertTrue(self.api.delete_chats(["a", "b", "b", "missing"])["ok"])
            save.assert_called_once_with([chats[2]])
        self.assertEqual(core.load_chats(), [chats[2]])
        self.assertEqual(self.events, [("history_changed", [chats[2]])])
        self.assertTrue(stop.is_set())
        self.assertTrue(self.api.delete_chats(["c"])["ok"])
        self.assertEqual(core.load_chats(), [])

    def test_ollama_stream(self):
        frames = [{"message":{"content":"hi"}},{"done":True,"eval_count":2,"eval_duration":1000000000}]
        stream = io.BytesIO(b"".join(json.dumps(f).encode()+b"\n" for f in frames))
        with patch.object(core, "ollama_request", return_value=stream):
            result = self.api._stream_chat_once({}, "test", threading.Event(), False)
        self.assertEqual((result["answer"], result["speed"], result["reported"]), ("hi",2,2))
        self.assertEqual(self.events[0][1]["text"], "hi")

    def test_download_progress_keeps_final_size(self):
        body = b"data" * 100
        response = io.BytesIO(body)
        response.headers = {"Content-Length": str(len(body))}
        response.geturl = lambda: "https://example.test/download"
        read = response.read
        response.read = lambda size: read(4)
        progress = []
        dest = Path(core.data_dir()) / "test.bin"
        with patch("urllib.request.urlopen", return_value=response), patch("time.monotonic", return_value=10):
            core.download_to(response.geturl(), str(dest), lambda n, total: progress.append((n, total)))
        self.assertEqual(dest.read_bytes(), body)
        self.assertEqual(progress, [(4, 400), (400, 400)])

    def test_speed_meter(self):
        meter = core.SpeedMeter()
        self.assertIsNone(meter.update(0, now=0))
        self.assertIsNone(meter.update(1000, now=0.5))
        self.assertEqual(meter.update(3000, now=2.0), 1500)
        self.assertEqual(meter.update(5000, now=5.0), 1000)

    @unittest.skipUnless(os.name == "nt", "Windows signature check")
    def test_authenticode_rejects_unsigned_file(self):
        from backend.core import authenticode
        payload = Path(core.data_dir()) / "unsigned.bin"
        payload.write_bytes(b"unsigned")
        self.assertFalse(authenticode.trusted(str(payload)))
        with self.assertRaises(OSError):
            authenticode.signer_organization(str(payload))
        with self.assertRaises(RuntimeError):
            core.verify_windows_authenticode(str(payload), "Ollama Inc")
        self.assertFalse(payload.exists())

    @unittest.skipUnless(os.name == "nt", "Windows signature check")
    def test_authenticode_publisher_matching(self):
        from backend.core import authenticode
        payload = Path(core.data_dir()) / "signed.bin"
        payload.write_bytes(b"signed")
        with patch.object(authenticode, "trusted", return_value=True), \
                patch.object(authenticode, "signer_organization", return_value="Ollama Inc"):
            self.assertEqual(
                core.verify_windows_authenticode(str(payload), "Ollama Inc"), "Ollama Inc")
            self.assertTrue(payload.exists())
            with self.assertRaises(RuntimeError):
                core.verify_windows_authenticode(str(payload), "Microsoft Corporation")
            self.assertFalse(payload.exists())

    def test_ollama_install_reports_speed_and_eta(self):
        def fake_download(url, path, progress, max_bytes):
            for done, now in ((0, 0), (1_000_000, 1), (3_000_000, 3)):
                with patch.object(core.time, "monotonic", return_value=now):
                    progress(done, 10_000_000)

        with patch.object(core, "resolve_ollama_standalone",
                          return_value=("https://example.test/ollama-windows-amd64.zip", "a" * 64, "v1")), \
                patch.object(core, "download_to", side_effect=fake_download), \
                patch.object(core, "verify_sha256"), \
                patch.object(core, "safe_extract_zip",
                             side_effect=lambda archive, dest, max_bytes: (
                                 Path(dest).mkdir(parents=True, exist_ok=True),
                                 Path(dest, "ollama.exe").write_bytes(b"exe"))), \
                patch.object(core, "disable_ollama_tray"), \
                patch.object(core, "find_ollama", return_value="ollama"), \
                patch.object(core, "is_running", return_value=True):
            self.api._install_ollama_worker("task")
        events = [d for name, d in self.events if name == "setup_progress"]
        self.assertEqual(events[0], {"progress": 0.0, "done": 0, "total": 10_000_000})
        self.assertEqual(events[-1]["progress"], 0.3)
        self.assertEqual((events[-1]["done"], events[-1]["total"]), (3_000_000, 10_000_000))
        self.assertEqual(round(events[-1]["speed"]), 1_000_000)
        self.assertEqual(round(events[-1]["eta"]), 7)
        self.assertIn(("setup_done", {"ok": True, "installed": True,
                                      "running": True, "version": "v1"}), self.events)

    def test_ollama_standalone_release_resolution_and_rejection(self):
        import io
        digest = "b" * 64
        body = f"{digest}  ./ollama-windows-amd64.zip\n{'c' * 64}  ./install.sh\n".encode()
        release = {"tag_name": "v0.1", "assets": [
            {"name": "ollama-windows-amd64.zip",
             "browser_download_url": "https://example.test/ollama-windows-amd64.zip"},
            {"name": "sha256sum.txt", "browser_download_url": "https://example.test/sha256sum.txt"},
        ]}
        with patch.object(core.urllib.request, "urlopen",
                          side_effect=[io.BytesIO(json.dumps(release).encode()), io.BytesIO(body)]):
            self.assertEqual(core.resolve_ollama_standalone(),
                             ("https://example.test/ollama-windows-amd64.zip", digest, "v0.1"))
        bad = Path(core.data_dir()) / "bad.zip"
        bad.write_bytes(b"corrupt")
        with self.assertRaises(RuntimeError):
            core.verify_sha256(str(bad), digest)
        self.assertFalse(bad.exists())

    def test_windows_process_display_name(self):
        root = Path(core.PROJECT_DIR)
        spec = (root / "KernelAI-Developer.spec").read_text(encoding="utf-8")
        self.assertIn("name='Kernel AI'", spec)
        self.assertIn("version='assets/version_info.txt'", spec)
        version = (root / "assets" / "version_info.txt").read_text(encoding="utf-8")
        self.assertIn("StringStruct(u'FileDescription', u'Kernel AI')", version)
        self.assertIn("StringStruct(u'OriginalFilename', u'Kernel AI.exe')", version)

    def test_single_file_build_bundles_everything(self):
        # The shipped .exe must run alone on a clean Windows: no _internal
        # folder, no Python. The spec therefore packs binaries and resources
        # (interface, catalogue, icon, WebView2 bootstrapper) into one EXE.
        root = Path(core.PROJECT_DIR)
        spec = (root / "KernelAI-Developer.spec").read_text(encoding="utf-8")
        self.assertNotIn("COLLECT", spec)
        self.assertIn("a.binaries", spec)
        self.assertIn("a.datas", spec)
        for bundled in ("frontend/dist", "models.json", "assets/icon.ico",
                        "MicrosoftEdgeWebview2Setup.exe"):
            self.assertIn(bundled, spec)
        bootstrapper = root / "assets" / "MicrosoftEdgeWebview2Setup.exe"
        self.assertTrue(bootstrapper.is_file())
        self.assertGreater(bootstrapper.stat().st_size, 1_000_000)
        app = (root / "backend" / "app.py").read_text(encoding="utf-8")
        self.assertIn("_MEIPASS", app)
        self.assertIn("ensure_webview2()", app)
        bat = (root / "build_exe.bat").read_text(encoding="utf-8")
        self.assertIn("--onefile", bat)
        self.assertIn('certutil -hashfile "%EXE_PATH%" SHA256', bat)
        self.assertIn("SHA-256: %HASH%", bat)
        self.assertIn(".exe.sha256", bat)

    def test_installed_models_retries_transient_startup_errors(self):
        attempts = []
        def fake_tags(*args, **kwargs):
            attempts.append(1)
            if len(attempts) < 3:
                raise RuntimeError("server starting")
            return io.BytesIO(json.dumps({"models": [{"name": "qwen:7b"}]}).encode())
        with patch.object(core, "ollama_request", side_effect=fake_tags), \
                patch.object(core.time, "sleep"):
            self.assertEqual(core.installed_models(), {"qwen:7b"})
        self.assertEqual(len(attempts), 3)

    def test_model_progress_burst_preserves_stage_and_completion(self):
        frames = [dict(status="pulling layer", completed=n, total=100) for n in range(101)]
        frames.extend([dict(status="verifying"), dict(status="success")])
        stream = io.BytesIO(b"".join(json.dumps(f).encode()+b"\n" for f in frames))
        with patch.object(core, "ollama_request", return_value=stream), patch.object(core, "is_running", return_value=True), \
                patch.object(self.api, "_all_models", return_value=[]), patch("time.monotonic", return_value=10):
            self.api._pull_worker("test", "example")
        progress_events = [d for event, d in self.events if event == "model_progress"]
        self.assertEqual([d["progress"] for d in progress_events], [0, .99, None])
        self.assertEqual([(d.get("done"), d.get("total")) for d in progress_events[:2]],
                         [(0, 100), (100, 100)])
        self.assertEqual(self.events[-1], ("model_operation_done", dict(ok=True, id="example", models=[])))

    def test_appearance(self):
        data = {"version":1,"draft":{"base":"dark","values":{"frost":"on"}}}
        self.assertTrue(self.api.save_appearance(data))
        self.assertEqual(appearance_store.load(),data)
        with self.assertRaises(ValueError):
            self.api.save_appearance({"version":0})
        self.assertEqual(appearance_store.load(),data)

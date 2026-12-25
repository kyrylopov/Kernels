import os
import shutil
import subprocess
import sys
import threading
import uuid
from backend import core


class System:
    def check_updates(self):
        try:
            result = core.check_for_update()
            return {"ok": True, "update": result}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def get_log(self):
        path = os.path.join(core.log_dir(), "app.log")
        try:
            with open(path, encoding="utf-8") as file:
                return {"ok": True, "text": core.redact_secrets(file.read())}
        except OSError:
            return {"ok": True, "text": "Журнал пока пуст."}

    def open_log_folder(self):
        path = core.log_dir()
        try:
            if os.name == "nt":
                os.startfile(path)
            elif sys.platform == "darwin":
                subprocess.Popen(["open", path])
            else:
                subprocess.Popen(["xdg-open", path])
            return {"ok": True}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def install_ollama(self):
        with self._lock:
            if self._ollama_install_task:
                return {"ok": True, "task_id": self._ollama_install_task, "already_running": True}
            task_id = uuid.uuid4().hex
            self._ollama_install_task = task_id
        try:
            threading.Thread(target=self._install_ollama_worker, args=(task_id,), daemon=True).start()
        except Exception:
            with self._lock:
                self._ollama_install_task = None
            raise
        return {"ok": True, "task_id": task_id}

    def _install_ollama_worker(self, task_id):
        try:
            folder = os.path.join(core.data_dir(), "downloads")
            os.makedirs(folder, exist_ok=True)
            self._emit("setup_status", {"text": "Проверяю версию Ollama…"})
            zip_url, expected_sha, tag = core.resolve_ollama_standalone()
            path = os.path.join(folder, core.OLLAMA_STANDALONE_ASSET)
            meter = core.SpeedMeter()

            def report(done, total):
                event = {"progress": done / total if total else 0,
                         "done": done, "total": total}
                speed = meter.update(done)
                if speed:
                    event["speed"] = speed
                    if total > done:
                        event["eta"] = (total - done) / speed
                self._emit("setup_progress", event)

            self._emit("setup_status", {"text": "Скачиваю Ollama без окна и трея…"})
            core.download_to(zip_url, path, report,
                max_bytes=core.OLLAMA_STANDALONE_MAX_BYTES)
            self._emit("setup_status", {"text": "Проверяю целостность Ollama…"})
            core.verify_sha256(path, expected_sha)
            self._emit("setup_status", {"text": "Устанавливаю Ollama…"})
            staging = os.path.join(folder, "ollama-stage")
            target = core.ollama_standalone_dir()
            shutil.rmtree(staging, ignore_errors=True)
            try:
                core.safe_extract_zip(path, staging,
                    max_bytes=core.OLLAMA_EXTRACT_MAX_BYTES)
                if not os.path.isfile(os.path.join(staging, "ollama.exe")):
                    raise RuntimeError("в архиве Ollama нет программы ollama.exe")
                core.disable_ollama_tray()
                shutil.rmtree(target, ignore_errors=True)
                os.makedirs(os.path.dirname(target), exist_ok=True)
                os.replace(staging, target)
            finally:
                shutil.rmtree(staging, ignore_errors=True)
            try:
                os.remove(path)
            except OSError:
                pass
            if not core.find_ollama():
                raise RuntimeError("Ollama не найдена после распаковки.")
            self._emit("setup_status", {"text": "Запускаю Ollama…"})
            running = bool(core.is_running()) or bool(core.start_ollama())
            self._emit("setup_done", {
                "ok": True, "installed": True, "running": running, "version": tag
            })
        except Exception as exc:
            core.log_error("установка Ollama", exc)
            self._emit("setup_done", {"ok": False, "error": str(exc)})
        finally:
            with self._lock:
                self._ollama_install_task = None

    def close(self):
        self._shutdown_code()
        self._wallpaper_session.close()
        with self._lock:
            active = list(self._tasks.items())
            responses = list(self._task_responses.values())
        for _, event in active:
            event.set()
        for response in responses:
            try:
                response.close()
            except Exception:
                pass
        if self.settings.get("keep_alive") == "Пока открыта программа":
            threading.Thread(target=core.unload_all, daemon=True).start()
        return True

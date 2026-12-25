import json
import re
import threading
import time
import uuid
from backend import core


class OllamaService:
    def pull_model(self, model_id):
        if self.developer_settings.get("force_offline"):
            return {"ok": False, "error": "Включён автономный режим."}
        model_id = str(model_id or "").strip()
        if len(model_id) > 256 or not re.fullmatch(r"[A-Za-z0-9._:/-]+", model_id):
            return {"ok": False, "error": "Имя модели содержит недопустимые символы или слишком длинное."}
        with self._lock:
            if self._pull_active:
                return {"ok": False, "error": "Загрузка другой модели уже выполняется."}
            self._pull_active = True
            self._pull_model_id = model_id
            self._pull_cancel.clear()
        task_id = uuid.uuid4().hex
        try:
            threading.Thread(target=self._pull_worker, args=(task_id, model_id), daemon=True).start()
        except Exception:
            with self._lock:
                self._pull_active = False
            raise
        return {"ok": True, "task_id": task_id}

    def cancel_model_pull(self, model_id):
        with self._lock:
            if not self._pull_active or self._pull_model_id != model_id:
                return {"ok": False, "error": "Эта загрузка уже завершена."}
            self._pull_cancel.set()
            response = self._pull_response
        if response is not None:
            # Interrupt a blocked read before closing the buffered HTTP response.
            try:
                import socket
                response.fp.raw._sock.shutdown(socket.SHUT_RDWR)
            except (AttributeError, OSError):
                pass
        return {"ok": True}

    def _pull_worker(self, task_id, model_id):
        try:
            if not core.is_running() and not core.start_ollama():
                raise RuntimeError("Ollama не запущена.")
            if self._pull_cancel.is_set():
                raise RuntimeError("Загрузка отменена")
            payload = json.dumps({"model": model_id, "stream": True}).encode()
            layers = {}
            meter = core.SpeedMeter()
            next_update = 0.0
            last_status = None
            success_received = False
            with core.ollama_request("/api/pull", data=payload, timeout=3600) as response:
                with self._lock:
                    self._pull_response = response
                while not self._pull_cancel.is_set():
                    line = response.readline(self.MAX_OLLAMA_LINE_BYTES + 1)
                    if not line:
                        break
                    if len(line) > self.MAX_OLLAMA_LINE_BYTES:
                        raise RuntimeError("Ollama вернула слишком большую строку данных.")
                    if not line.strip():
                        continue
                    data = json.loads(line)
                    if not isinstance(data, dict):
                        raise RuntimeError("Ollama вернула некорректный статус загрузки модели.")
                    if data.get("error"):
                        raise RuntimeError(data["error"])
                    status = data.get("status", "")
                    if not isinstance(status, str):
                        raise RuntimeError("Ollama вернула некорректное состояние загрузки модели.")
                    if status == "success":
                        success_received = True
                        break
                    total_value = data.get("total")
                    progress = None
                    rate = {}
                    if (isinstance(status, str) and status.startswith("pulling")
                            and type(total_value) is int and total_value > 0):
                        completed = data.get("completed", 0)
                        if type(completed) is not int or completed < 0:
                            completed = 0
                        key = str(data.get("digest") or status)
                        layers[key] = (min(completed, total_value), total_value)
                        done = sum(v[0] for v in layers.values())
                        total = sum(v[1] for v in layers.values())
                        progress = min(.99, done / total)
                        reached_end = completed >= total_value
                        now = time.monotonic()
                        if now < next_update and not reached_end:
                            continue
                        next_update = now + core.PROGRESS_INTERVAL
                        label = f"{int(progress * 100)}% · {done / 2**30:.1f} из {total / 2**30:.1f} ГБ"
                        rate = {"done": done, "total": total}
                        speed = meter.update(done, now)
                        if speed:
                            label += f" · {speed * 8 / 1e6:.0f} Мбит/с"
                            label += f" · осталось ~{core.fmt_eta((total-done)/speed)}"
                            rate.update({"speed": speed, "eta": (total - done) / speed})
                    else:
                        if status == last_status:
                            continue
                        next_update = 0.0
                        label = core.STATUS_TEXT.get(status, status) if isinstance(status, str) else "Загрузка модели…"
                    last_status = status
                    self._emit("model_progress", {"id": model_id, "progress": progress, "text": label, **rate})
            if not success_received:
                raise RuntimeError("Поток загрузки Ollama завершился без подтверждения успеха.")
            result = {"ok": True, "id": model_id, "models": self._all_models()}
        except Exception as exc:
            cancelled = self._pull_cancel.is_set()
            if not cancelled:
                core.log_error("загрузка модели", exc)
            result = {"ok": False, "cancelled": cancelled, "id": model_id, "error": str(exc), "models": self._all_models()}
        finally:
            with self._lock:
                self._pull_active = False
                self._pull_response = None
                self._pull_model_id = None

        self._emit("model_operation_done", result)

    def delete_model(self, model_id):
        try:
            if self.developer_settings.get("force_offline"):
                raise RuntimeError("Включён автономный режим.")
            core.ollama_request("/api/delete", data=json.dumps({"model": model_id}).encode(),
                                method="DELETE", timeout=30).close()
            return {"ok": True, "models": self._all_models()}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

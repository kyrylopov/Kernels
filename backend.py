from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time
import uuid
import wave
from pathlib import Path

import core


class KernelAPI:
    """Python bridge exposed to the HTML frontend by pywebview."""

    def __init__(self):
        self.window = None
        if getattr(sys, "frozen", False):
            # рядом с .exe (можно подложить свой models.json) и внутри сборки
            self.base_dir = Path(sys.executable).resolve().parent
            meipass = Path(getattr(sys, "_MEIPASS", self.base_dir))
        else:
            self.base_dir = Path(__file__).resolve().parent
            meipass = self.base_dir
        self.catalog_path = self.base_dir / "models.json"
        if not self.catalog_path.is_file():
            self.catalog_path = meipass / "models.json"
        self.catalog_error = None
        self._maximized = False
        self.settings = core.load_settings()
        self.chats = core.load_chats()
        self.models = self._load_catalog()
        self._tasks = {}
        self._lock = threading.RLock()
        self._cpu_primed = False
        self._tts_holder = {}
        self._tts_stop = threading.Event()
        self._metrics_stop = threading.Event()

    def attach_window(self, window):
        self.window = window
        # Метрики в UI ~2 раза в секунду, без медленного опроса из JS
        threading.Thread(target=self._metrics_loop, daemon=True).start()

    def _metrics_loop(self):
        while not self._metrics_stop.is_set():
            try:
                self._emit("metrics", self.get_metrics())
            except Exception:
                pass
            self._metrics_stop.wait(0.5)

    def minimize_window(self):
        if self.window:
            self.window.minimize()

    def toggle_maximize(self):
        if not self.window:
            return
        if self._maximized:
            self.window.restore()
            self._maximized = False
        else:
            self.window.maximize()
            self._maximized = True
        return self._maximized

    def close_window(self):
        if self.window:
            self.window.destroy()

    def _emit(self, event, detail=None):
        if not self.window:
            return
        payload = json.dumps(detail, ensure_ascii=False).replace("</", "<\\/")
        script = (
            "window.dispatchEvent(new CustomEvent("
            + json.dumps(event)
            + ", {detail:"
            + payload
            + "}));"
        )
        try:
            self.window.evaluate_js(script)
        except Exception as exc:
            core.log_error("frontend event " + event, exc)

    def _load_catalog(self):
        """Load the model catalogue relative to this backend, never the VS Code cwd."""
        candidates = [self.catalog_path]
        try:
            fallback = Path(core.models_file()).resolve()
            if fallback not in candidates:
                candidates.append(fallback)
        except Exception:
            pass

        errors = []
        for path in candidates:
            try:
                if not path.is_file():
                    errors.append(f"Файл не найден: {path}")
                    continue
                with path.open("r", encoding="utf-8-sig") as stream:
                    models = json.load(stream)
                if not isinstance(models, list):
                    raise ValueError("В models.json должен находиться список моделей")
                for model in models:
                    if not isinstance(model, dict) or not model.get("command"):
                        raise ValueError("У каждой модели должно быть поле command")
                    command = str(model["command"]).strip()
                    for prefix in ("ollama run ", "ollama pull "):
                        if command.startswith(prefix):
                            command = command[len(prefix):]
                            break
                    model["id"] = command.strip()
                self.catalog_error = None
                return models
            except Exception as exc:
                errors.append(f"{path}: {exc}")

        self.catalog_error = "; ".join(errors) or "Не удалось прочитать models.json"
        try:
            core.log_error("load model catalogue", RuntimeError(self.catalog_error))
        except Exception:
            pass
        return []

    def _installed(self):
        try:
            return sorted(core.installed_models())
        except Exception:
            return []

    def _all_models(self):
        installed = self._installed()
        known = {m["id"]: m for m in self.models}
        result = []
        for model in self.models:
            item = dict(model)
            item["installed"] = item["id"] in installed
            result.append(item)
        for model_id in installed:
            if model_id not in known:
                result.append({
                    "id": model_id, "name": model_id, "category": "Установлена",
                    "description": "Установленная модель Ollama.",
                    "size": "—", "memory": "Зависит от модели", "vision": None,
                    "installed": True
                })
        return result

    def bootstrap(self):
        """Быстрый старт UI: тяжёлые проверки Ollama/моделей — в фоне."""
        core.setup_https()
        installed = bool(core.find_ollama())
        if installed:
            threading.Thread(target=self._boot_ollama_bg, daemon=True).start()
        # Каталог из JSON без опроса Ollama (installed уточним фоном)
        models = []
        for model in self.models:
            item = dict(model)
            item["installed"] = False
            models.append(item)
        threading.Thread(target=self._boot_models_bg, daemon=True).start()
        return {
            "app": {"name": "Kernel AI", "version": core.APP_VERSION},
            "settings": self.settings,
            "chats": self.chats,
            "models": models,
            "model_catalog": {
                "path": str(self.catalog_path),
                "count": len(self.models),
                "error": self.catalog_error
            },
            "ollama": {"installed": installed, "running": False},
            "voice": {
                "ready": False,
                "quality": self.settings.get("voice_quality", core.WHISPER_DEFAULT_QUALITY),
                "language": self.settings.get("voice_lang", "Русский")
            },
            "tts": {
                "voices": list(core.TTS_VOICES.keys()),
                "voice": self.settings.get("tts_voice", core.TTS_DEFAULT_VOICE)
            },
            "metrics": {}
        }

    def _boot_ollama_bg(self):
        try:
            if not core.is_running():
                core.start_ollama()
            running = core.is_running()
            self._emit("ollama_status", {"installed": True, "running": running})
            if running:
                self._emit("model_operation_done", {"ok": True, "models": self._all_models()})
        except Exception as exc:
            core.log_error("boot ollama", exc)

    def _boot_models_bg(self):
        try:
            models = self._all_models()
            self._emit("model_operation_done", {"ok": True, "models": models})
            ready = self._voice_ready()
            self._emit("voice_install_done", {"ok": ready} if ready else {"ok": False, "error": ""})
            if ready:
                # только флаг ready без ошибки
                pass
        except Exception as exc:
            core.log_error("boot models", exc)

    def get_models(self):
        return self._all_models()

    def get_chats(self):
        self.chats = core.load_chats()
        return self.chats

    def update_setting(self, key, value):
        allowed = {
            "theme", "keep_alive", "num_ctx_label", "creativity", "tts_voice",
            "voice_quality", "voice_lang", "check_updates", "metrics", "monitoring"
        }
        if key not in allowed:
            return {"ok": False, "error": "Неизвестная настройка"}
        self.settings[key] = value
        core.save_settings(self.settings)
        return {"ok": True}

    def _keep_alive_value(self):
        return core.KEEP_ALIVE_OPTIONS.get(
            self.settings.get("keep_alive", "5 минут (по умолчанию)"), "5m"
        )

    def _chat_body(self, model, messages, ctx_floor=0, extra=None):
        body = {
            "model": model,
            "messages": messages,
            "stream": True,
            "keep_alive": self._keep_alive_value()
        }
        options = {}
        ctx = core.CTX_OPTIONS.get(
            self.settings.get("num_ctx_label", "Авто (по умолчанию)"), 0
        )
        if ctx:
            options["num_ctx"] = ctx
        else:
            need = sum(
                core.estimate_tokens_text(m.get("content") or "")
                + 800 * len(m.get("images") or [])
                for m in messages
            )
            need = int(need * 1.15) + 1024
            if need > 3500 or ctx_floor:
                target = max(
                    next((c for c in (8192, 16384, 32768) if c >= need), 32768),
                    ctx_floor
                )
                options["num_ctx"] = target
        temp = core.CREATIVITY.get(
            self.settings.get("creativity", "Сбалансированно")
        )
        if temp is not None:
            options["temperature"] = temp
        if extra:
            options.update(extra)
        if options:
            body["options"] = options
        return body

    def _prepare_attachments(self, attachments):
        images, image_names, files = [], [], []
        for item in attachments or []:
            name = str(item.get("name") or "файл")
            kind = item.get("kind")
            raw = base64.b64decode(item.get("data") or "")
            if kind == "image":
                if len(raw) > 25 * 2**20:
                    raise RuntimeError(f"Файл «{name}» больше 25 МБ.")
                images.append(base64.b64encode(raw).decode("ascii"))
                image_names.append(name)
            else:
                suffix = Path(name).suffix or ".txt"
                with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
                    tmp.write(raw)
                    temp_path = tmp.name
                try:
                    content = core.read_attachment_text(temp_path)
                finally:
                    try:
                        os.unlink(temp_path)
                    except OSError:
                        pass
                if len(content) > core.MAX_ATTACH_CHARS:
                    content = content[:core.MAX_ATTACH_CHARS] + "\n[... файл обрезан ...]"
                files.append({"name": name, "content": content})
        return images, image_names, files

    def _plain_history(self, history):
        plain = []
        for message in history:
            content = message.get("content") or ""
            attached = message.get("files") or []
            if attached:
                parts = [content] if content.strip() else ["Расскажи кратко, что в этом файле."]
                for file_item in attached:
                    name = file_item.get("name") or "файл"
                    parts.append(
                        f"--- файл: {name} ---\n{file_item.get('content') or ''}\n--- конец файла ---"
                    )
                content = "\n\n".join(parts)
            item = {"role": message["role"], "content": content}
            if message.get("images"):
                item["images"] = message["images"]
            plain.append(item)
        return plain

    def send_message(self, payload):
        model = (payload.get("model") or "").strip()
        content = (payload.get("content") or "").strip()
        attachments = payload.get("attachments") or []
        if not model:
            return {"ok": False, "error": "Сначала выберите модель."}
        if not content and not attachments:
            return {"ok": False, "error": "Введите сообщение или прикрепите файл."}
        try:
            images, image_names, files = self._prepare_attachments(attachments)
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

        history = list(payload.get("history") or [])
        user_message = {"role": "user", "content": content}
        if images:
            user_message["images"] = images
            user_message["image_names"] = image_names
        if files:
            user_message["files"] = files
        if not content and images and not files:
            user_message["content"] = "Опиши, что на изображении."
        history.append(user_message)

        # Create/update the conversation immediately. This guarantees the user turn
        # survives even if Ollama errors or the app is closed while generating.
        try:
            chat_id = self._save_chat(payload.get("chat_id"), model, history)
        except Exception as exc:
            core.log_error("save chat before generation", exc)
            return {"ok": False, "error": f"Не удалось сохранить чат: {exc}"}

        task_id = uuid.uuid4().hex
        stop_event = threading.Event()
        with self._lock:
            self._tasks[task_id] = stop_event

        threading.Thread(
            target=self._chat_worker,
            args=(task_id, stop_event, model, history, chat_id),
            daemon=True
        ).start()
        return {"ok": True, "task_id": task_id, "chat_id": chat_id, "user_message": user_message}

    def _chat_worker(self, task_id, stop_event, model, history, chat_id):
        started = time.time()
        answer = ""
        try:
            if not core.is_running() and not core.start_ollama():
                raise RuntimeError("Ollama не запущена. Установите или запустите Ollama.")
            if core.model_loaded(model) is False:
                self._emit("chat_stage", {"task_id": task_id, "stage": "Загружаю модель в память"})
            else:
                self._emit("chat_stage", {"task_id": task_id, "stage": "Анализирую запрос"})
            body = self._chat_body(model, self._plain_history(history))
            request = core.urllib.request.Request(
                core.OLLAMA_URL + "/api/chat",
                data=json.dumps(body).encode("utf-8"),
                headers={"Content-Type": "application/json"}
            )
            with core.urllib.request.urlopen(request, timeout=3600) as response:
                for line in response:
                    if stop_event.is_set():
                        break
                    if not line.strip():
                        continue
                    data = json.loads(line)
                    if data.get("error"):
                        raise RuntimeError(data["error"])
                    message = data.get("message") or {}
                    chunk = message.get("content") or ""
                    if chunk:
                        answer += chunk
                        self._emit("chat_chunk", {"task_id": task_id, "text": chunk})
                    elif message.get("thinking"):
                        self._emit("chat_stage", {"task_id": task_id, "stage": "Думаю"})
                    if data.get("done"):
                        count, duration = data.get("eval_count"), data.get("eval_duration")
                        speed = count / (duration / 1e9) if count and duration else None
                        reported = (data.get("prompt_eval_count") or 0) + (data.get("eval_count") or 0)
                        break
            assistant = {"role": "assistant", "content": answer}
            if history and history[-1].get("role") == "user":
                history.append(assistant)
            chat_id = self._save_chat(chat_id, model, history)
            self._emit("chat_done", {
                "task_id": task_id, "chat_id": chat_id, "answer": answer,
                "speed": speed if "speed" in locals() else None,
                "stopped": stop_event.is_set(),
                "elapsed": round(time.time() - started, 2),
                "context_tokens": reported if "reported" in locals() else None
            })
        except Exception as exc:
            core.log_error("запрос к модели", exc)
            self._emit("chat_error", {"task_id": task_id, "error": core.friendly_error(str(exc))})
        finally:
            with self._lock:
                self._tasks.pop(task_id, None)

    def stop_generation(self, task_id):
        with self._lock:
            event = self._tasks.get(task_id)
        if event:
            event.set()
            return {"ok": True}
        return {"ok": False}

    def _save_chat(self, chat_id, model, messages):
        if not messages:
            return
        with self._lock:
            if not chat_id:
                chat_id = uuid.uuid4().hex
            chat = next((c for c in self.chats if c.get("id") == chat_id), None)
            if chat is None:
                first = next((m.get("content", "") for m in messages if m.get("role") == "user"), "Чат")
                title = " ".join(first.split())
                chat = {"id": chat_id, "title": title[:48] + ("…" if len(title) > 48 else "")}
                self.chats.append(chat)
            chat["messages"] = messages
            chat["model"] = model
            chat["updated"] = time.time()
            self.chats.sort(key=lambda c: c.get("updated", 0), reverse=True)
            if not core.save_chats(self.chats):
                raise OSError(f"Не удалось записать файл истории: {core.chats_path()}")
        self._emit("history_changed", self.chats)
        return chat_id

    def rename_chat(self, chat_id, title):
        title = (title or "").strip()[:80]
        if not title:
            return {"ok": False, "error": "Название не может быть пустым."}
        for chat in self.chats:
            if chat.get("id") == chat_id:
                chat["title"] = title
                core.save_chats(self.chats)
                self._emit("history_changed", self.chats)
                return {"ok": True}
        return {"ok": False, "error": "Чат не найден."}

    def delete_chat(self, chat_id):
        self.chats = [c for c in self.chats if c.get("id") != chat_id]
        core.save_chats(self.chats)
        self._emit("history_changed", self.chats)
        return {"ok": True}

    def export_chat(self, chat_id):
        chat = next((c for c in self.chats if c.get("id") == chat_id), None)
        if not chat:
            return {"ok": False, "error": "Чат не найден."}
        return {"ok": True, "text": core.export_chat_text(chat), "filename": re.sub(r'[\\/:*?"<>|]+', "", chat.get("title", "chat"))[:40] or "chat"}

    def pull_model(self, model_id):
        model_id = (model_id or "").strip()
        for prefix in ("ollama run ", "ollama pull ", "ollama pull", "ollama run"):
            if model_id.lower().startswith(prefix.strip().lower()):
                model_id = model_id[len(prefix):].strip()
                break
        if not model_id:
            return {"ok": False, "error": "Укажите имя модели, например llama3.2:3b"}
        task_id = uuid.uuid4().hex
        threading.Thread(target=self._pull_worker, args=(task_id, model_id), daemon=True).start()
        return {"ok": True, "task_id": task_id}

    def _pull_worker(self, task_id, model_id):
        try:
            if not core.is_running() and not core.start_ollama():
                raise RuntimeError("Ollama не запущена.")
            request = core.urllib.request.Request(
                core.OLLAMA_URL + "/api/pull",
                data=json.dumps({"model": model_id, "stream": True}).encode(),
                headers={"Content-Type": "application/json"}
            )
            layers, samples, best = {}, [], 0.0
            with core.urllib.request.urlopen(request, timeout=3600) as response:
                for line in response:
                    if not line.strip():
                        continue
                    data = json.loads(line)
                    if data.get("error"):
                        raise RuntimeError(data["error"])
                    status = data.get("status", "")
                    if data.get("total") and status.startswith("pulling"):
                        layers[status] = (data.get("completed", 0), data["total"])
                        done = sum(v[0] for v in layers.values())
                        total = sum(v[1] for v in layers.values())
                        best = max(best, done / max(total, 1))
                        now = time.time()
                        samples.append((now, done))
                        samples = [s for s in samples if now - s[0] <= 6]
                        label = f"{int(best * 100)}% · {done / 2**30:.1f} из {total / 2**30:.1f} ГБ"
                        if len(samples) >= 2:
                            dt = samples[-1][0] - samples[0][0]
                            if dt >= 1.5 and samples[-1][1] > samples[0][1]:
                                speed = (samples[-1][1] - samples[0][1]) / dt
                                label += f" · {speed * 8 / 1e6:.0f} Мбит/с"
                                label += f" · осталось ~{core.fmt_eta((total-done)/speed)}"
                    else:
                        label = core.STATUS_TEXT.get(status, status)
                        best = None
                    self._emit("model_progress", {"id": model_id, "progress": best, "text": label})
            self._emit("model_operation_done", {"ok": True, "models": self._all_models()})
        except Exception as exc:
            core.log_error("загрузка модели", exc)
            self._emit("model_operation_done", {"ok": False, "error": str(exc), "models": self._all_models()})

    def delete_model(self, model_id):
        try:
            request = core.urllib.request.Request(
                core.OLLAMA_URL + "/api/delete",
                data=json.dumps({"model": model_id}).encode(),
                headers={"Content-Type": "application/json"},
                method="DELETE"
            )
            core.urllib.request.urlopen(request, timeout=30).close()
            return {"ok": True, "models": self._all_models()}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def get_metrics(self):
        metrics = {}
        try:
            import psutil
            if not self._cpu_primed:
                psutil.cpu_percent(interval=None)
                self._cpu_primed = True
                cpu = 0
            else:
                cpu = psutil.cpu_percent(interval=None)
            mem = psutil.virtual_memory()
            metrics["cpu_load"] = f"{cpu:.0f}%"
            metrics["ram"] = f"{mem.percent:.0f}%"
        except Exception:
            metrics["cpu_load"] = "—"
            metrics["ram"] = "—"
        metrics.update(core.read_gpu())
        metrics.update(core.read_model_status(False))
        return metrics

    def free_memory(self):
        count = core.unload_all()
        return {"ok": True, "count": count}

    def _voice_ready(self):
        quality = self.settings.get("voice_quality", core.WHISPER_DEFAULT_QUALITY)
        size, _ = core.WHISPER_QUALITY.get(quality, core.WHISPER_QUALITY[core.WHISPER_DEFAULT_QUALITY])
        return bool(core.find_whisper_exe()) and core.whisper_model_ready(size)


    def prepare_voice(self):
        task_id = uuid.uuid4().hex
        threading.Thread(target=self._prepare_voice_worker, args=(task_id,), daemon=True).start()
        return {"ok": True, "task_id": task_id}

    def _prepare_voice_worker(self, task_id):
        try:
            quality = self.settings.get("voice_quality", core.WHISPER_DEFAULT_QUALITY)
            size, _ = core.WHISPER_QUALITY.get(quality, core.WHISPER_QUALITY[core.WHISPER_DEFAULT_QUALITY])
            def progress(label):
                def callback(done, total):
                    if total:
                        self._emit("voice_install_status", {
                            "text": f"{label}: {int(done * 100 / total)}%"
                        })
                return callback
            if not core.vc_redist_installed_hint():
                try:
                    core.ensure_vc_redist(
                        progress("Скачиваю Visual C++"),
                        status=lambda msg: self._emit("voice_install_status", {"text": msg})
                    )
                except Exception as exc:
                    core.log_error("Visual C++ для Whisper", exc)
            if not core.find_whisper_exe():
                self._emit("voice_install_status", {"text": "Скачиваю движок Whisper…"})
                core.install_whisper_engine(progress("Скачиваю движок Whisper"))
            if not core.whisper_model_ready(size):
                self._emit("voice_install_status", {"text": "Скачиваю модель распознавания речи…"})
                core.ensure_whisper_model(size, progress("Скачиваю модель Whisper"))
            self._emit("voice_install_done", {"ok": True})
        except Exception as exc:
            core.log_error("установка голосового ввода", exc)
            self._emit("voice_install_done", {"ok": False, "error": str(exc)})

    def transcribe_audio(self, wav_base64):
        try:
            size, _ = core.WHISPER_QUALITY.get(
                self.settings.get("voice_quality", core.WHISPER_DEFAULT_QUALITY),
                core.WHISPER_QUALITY[core.WHISPER_DEFAULT_QUALITY]
            )
            lang = core.WHISPER_LANG.get(self.settings.get("voice_lang", "Русский"), "ru")
            raw = base64.b64decode(wav_base64)
            folder = core.whisper_dir()
            path = os.path.join(folder, "browser_recording.wav")
            with open(path, "wb") as file:
                file.write(raw)
            try:
                text = core.transcribe_wav(path, size, lang)
            finally:
                try:
                    os.remove(path)
                    out = path[:-4] + ".txt"
                    if os.path.exists(out):
                        os.remove(out)
                except OSError:
                    pass
            return {"ok": True, "text": text}
        except Exception as exc:
            core.log_error("голосовой ввод", exc)
            return {"ok": False, "error": str(exc)}

    def stop_speak(self):
        """Остановить текущую озвучку (синтез Piper + сигнал фронту остановить Audio)."""
        self._tts_stop.set()
        proc = self._tts_holder.get("p")
        if proc is not None:
            try:
                proc.kill()
            except Exception:
                pass
            self._tts_holder["p"] = None
        self._emit("tts_stopped", {})
        return {"ok": True}

    def speak(self, text):
        """Синтез в wav. Повторный вызов сначала останавливает предыдущий."""
        try:
            self.stop_speak()
            self._tts_stop.clear()
            voice_label = self.settings.get("tts_voice", core.TTS_DEFAULT_VOICE)
            voice = core.TTS_VOICES.get(voice_label, "denis")
            clean = core.tts_clean_text(text or "")
            if not clean:
                return {"ok": False, "error": "В этом сообщении нечего озвучивать."}
            if not core.tts_ready(voice):
                core.install_tts(voice, lambda label: (lambda done, total: None))
            path = os.path.join(core.tts_dir(), f"speech_{uuid.uuid4().hex}.wav")
            try:
                core.synth_piper(clean, voice, path, holder=self._tts_holder)
                if self._tts_stop.is_set():
                    return {"ok": False, "error": "остановлено", "stopped": True}
                with open(path, "rb") as file:
                    audio = base64.b64encode(file.read()).decode("ascii")
            finally:
                self._tts_holder["p"] = None
                try:
                    os.remove(path)
                except OSError:
                    pass
            return {"ok": True, "audio": audio}
        except Exception as exc:
            if self._tts_stop.is_set():
                return {"ok": False, "error": "остановлено", "stopped": True}
            core.log_error("озвучивание", exc)
            return {"ok": False, "error": str(exc)}

    def get_clipboard(self):
        """Чтение буфера для вставки (Ctrl+V), когда WebView блокирует clipboard API."""
        try:
            if os.name == "nt":
                import ctypes
                user32 = ctypes.windll.user32
                kernel32 = ctypes.windll.kernel32
                CF_UNICODETEXT = 13
                if not user32.OpenClipboard(None):
                    return {"ok": False, "text": ""}
                try:
                    handle = user32.GetClipboardData(CF_UNICODETEXT)
                    if not handle:
                        return {"ok": True, "text": ""}
                    locked = kernel32.GlobalLock(handle)
                    text = ctypes.wstring_at(locked)
                    kernel32.GlobalUnlock(handle)
                    return {"ok": True, "text": text}
                finally:
                    user32.CloseClipboard()
            import tkinter as tk
            r = tk.Tk()
            r.withdraw()
            try:
                text = r.clipboard_get()
            except Exception:
                text = ""
            r.destroy()
            return {"ok": True, "text": text}
        except Exception as exc:
            core.log_error("get_clipboard", exc)
            return {"ok": False, "text": ""}

    def copy_text(self, text):

        """Буфер обмена через бэкенд — в WebView2 navigator.clipboard часто блокируется."""
        text = text if isinstance(text, str) else str(text or "")
        try:
            if os.name == "nt":
                import ctypes
                from ctypes import wintypes
                CF_UNICODETEXT = 13
                GMEM_MOVEABLE = 0x0002
                user32 = ctypes.windll.user32
                kernel32 = ctypes.windll.kernel32
                if not user32.OpenClipboard(None):
                    raise OSError("OpenClipboard failed")
                try:
                    user32.EmptyClipboard()
                    data = text.encode("utf-16-le") + b"\x00\x00"
                    handle = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(data))
                    if not handle:
                        raise OSError("GlobalAlloc failed")
                    locked = kernel32.GlobalLock(handle)
                    ctypes.memmove(locked, data, len(data))
                    kernel32.GlobalUnlock(handle)
                    user32.SetClipboardData(CF_UNICODETEXT, handle)
                finally:
                    user32.CloseClipboard()
                return {"ok": True}
            # Linux / mac fallback via Tk
            import tkinter as tk
            r = tk.Tk()
            r.withdraw()
            r.clipboard_clear()
            r.clipboard_append(text)
            r.update()
            r.destroy()
            return {"ok": True}
        except Exception as exc:
            core.log_error("clipboard", exc)
            return {"ok": False, "error": str(exc)}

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
                return {"ok": True, "text": file.read()}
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
        task_id = uuid.uuid4().hex
        threading.Thread(target=self._install_ollama_worker, args=(task_id,), daemon=True).start()
        return {"ok": True, "task_id": task_id}

    def _install_ollama_worker(self, task_id):
        try:
            folder = os.path.join(core.data_dir(), "downloads")
            os.makedirs(folder, exist_ok=True)
            path = os.path.join(folder, "OllamaSetup.exe")
            self._emit("setup_status", {"text": "Скачиваю Ollama…"})
            core.download_to(core.OLLAMA_INSTALLER_URL, path,
                lambda done, total: self._emit("setup_progress", {"progress": done / total if total else 0}))
            self._emit("setup_status", {"text": "Устанавливаю Ollama…"})
            result = subprocess.run(
                [path, "/VERYSILENT", "/SUPPRESSMSGBOXES", "/NORESTART"],
                creationflags=core.NO_WINDOW, cwd=core.HOME, timeout=600
            )
            if result.returncode:
                raise RuntimeError(f"Установщик завершился с кодом {result.returncode}")
            if not core.find_ollama() or (not core.is_running() and not core.start_ollama()):
                raise RuntimeError("Ollama установлена, но не запустилась.")
            self._emit("setup_done", {"ok": True})
        except Exception as exc:
            core.log_error("установка Ollama", exc)
            self._emit("setup_done", {"ok": False, "error": str(exc)})

    def close(self):
        self._metrics_stop.set()
        self.stop_speak()
        if self.settings.get("keep_alive") == "Пока открыта программа":
            threading.Thread(target=core.unload_all, daemon=True).start()
        return True


def create_api():
    core.setup_logging()
    core.setup_https()
    return KernelAPI()

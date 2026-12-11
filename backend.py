from __future__ import annotations

import base64
import io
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
import appearance_store


class KernelAPI:
    """Python bridge exposed to the HTML frontend by pywebview."""

    # Attachments travel through WebView as base64; these high safety ceilings
    # prevent accidental memory/disk exhaustion without imposing a small file count.
    MAX_ATTACHMENT_BYTES = 512 * 2**20
    MAX_TOTAL_ATTACHMENT_BYTES = 512 * 2**20
    MAX_CHAT_IMAGE_BYTES = 512 * 2**20
    MAX_TOTAL_STORED_IMAGE_BYTES = 512 * 2**20
    MAX_TOTAL_STORED_TEXT_CHARS = 20_000_000
    MAX_HISTORY_MESSAGES = 1000
    MAX_HISTORY_ITEM_CHARS = 200_000
    MAX_HISTORY_TEXT_CHARS = 20_000_000
    MAX_GENERATED_CHARS = 100_000
    MAX_OLLAMA_LINE_BYTES = 2 * 2**20
    MAX_CONTEXT_IMAGE_BYTES = 512 * 2**20

    def __init__(self):
        self.window = None
        # In the packaged .exe, models.json lives next to the executable.
        self.base_dir = (Path(sys.executable).resolve().parent if getattr(sys, "frozen", False)
                         else Path(__file__).resolve().parent)
        self.catalog_path = self.base_dir / "models.json"
        self.catalog_error = None
        self._maximized = False
        self._animating = False
        self._close_approved_once = False
        self._close_requested = False
        self._close_confirmation_pending = False
        self.settings = core.load_settings()
        # Chat history can contain large base64 attachments. Read it on the first
        # history request so constructing the window stays quick.
        self.chats = []
        self.chat_load_error = False
        self._chats_loaded = False
        self.models = self._load_catalog()
        self._tasks = {}
        self._task_chats = {}
        self._task_responses = {}
        self._lock = threading.RLock()
        self._pull_active = False
        self._voice_installing = False
        self._tts_installing = False
        self._ollama_install_task = None
        self._update_task = None
        self._vc_redist_task = None
        self._cpu_primed = False
        self._wallpaper_session = None

    def attach_window(self, window):
        self.window = window
        # The appearance library starts one session per run so wallpapers that are
        # no longer referenced by any profile can be collected safely.
        try:
            self._wallpaper_session = appearance_store.start_wallpaper_session()
        except Exception as exc:
            core.log_error("appearance wallpaper session", exc)
            self._wallpaper_session = None

    def save_appearance(self, value):
        try:
            return appearance_store.save(value)
        except Exception as exc:
            core.log_error("appearance save", exc)
            raise

    def store_wallpaper(self, uri):
        try:
            return appearance_store.put_image(uri)
        except Exception as exc:
            core.log_error("appearance wallpaper", exc)
            raise

    def load_wallpaper(self, key):
        try:
            return appearance_store.get_image(key)
        except Exception as exc:
            core.log_error("appearance wallpaper", exc)
            raise

    def export_appearance(self, value):
        try:
            return appearance_store.export(self.window, value)
        except Exception as exc:
            core.log_error("appearance export", exc)
            raise

    def minimize_window(self):
        if self.window:
            self.window.minimize()

    # ----- smooth maximize / restore (Windows) -----
    def _hwnd(self):
        try:
            return int(self.window.native.Handle.ToInt64())
        except Exception:
            pass
        import ctypes
        from ctypes import wintypes
        user32 = ctypes.windll.user32
        user32.FindWindowW.argtypes = [wintypes.LPCWSTR, wintypes.LPCWSTR]
        user32.FindWindowW.restype = wintypes.HWND
        hwnd = user32.FindWindowW(None, "Kernel AI")
        return int(hwnd.value or 0) if hwnd else 0

    def _animate_toggle(self):
        """Grow / shrink the window in small steps. Returns None if it cannot be done here."""
        import ctypes
        from ctypes import wintypes
        user32 = ctypes.windll.user32
        hwnd = self._hwnd()
        if not hwnd:
            return None

        class MONITORINFO(ctypes.Structure):
            _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT),
                        ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]

        user32.GetWindowRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
        user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
        user32.MonitorFromWindow.restype = wintypes.HANDLE
        user32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(MONITORINFO)]
        rect = wintypes.RECT()
        if not user32.GetWindowRect(hwnd, ctypes.byref(rect)):
            return None
        current = (rect.left, rect.top, rect.right - rect.left, rect.bottom - rect.top)
        info = MONITORINFO()
        info.cbSize = ctypes.sizeof(MONITORINFO)
        if not user32.GetMonitorInfoW(user32.MonitorFromWindow(hwnd, 2), ctypes.byref(info)):
            return None
        work = (info.rcWork.left, info.rcWork.top,
                info.rcWork.right - info.rcWork.left, info.rcWork.bottom - info.rcWork.top)
        is_full = self._maximized
        if is_full:
            target = getattr(self, "_normal_rect", None)
            if not target:
                w, h = int(work[2] * 0.78), int(work[3] * 0.82)
                target = (work[0] + (work[2] - w) // 2, work[1] + (work[3] - h) // 2, w, h)
            tx, ty, tw, th = target
            tw, th = min(tw, work[2]), min(th, work[3])
            target = (min(max(tx, work[0]), work[0] + work[2] - tw),
                      min(max(ty, work[1]), work[1] + work[3] - th), tw, th)
            self._maximized = False
        else:
            self._normal_rect = current
            target = work
            self._maximized = True
        self._animating = True
        threading.Thread(target=self._tween, args=(hwnd, current, target, 0.22), daemon=True).start()
        return self._maximized

    def _tween(self, hwnd, start_rect, end_rect, duration=0.22):
        import ctypes
        from ctypes import wintypes
        user32 = ctypes.windll.user32
        user32.SetWindowPos.argtypes = [wintypes.HWND, wintypes.HWND, ctypes.c_int, ctypes.c_int,
                                        ctypes.c_int, ctypes.c_int, wintypes.UINT]
        flags = 0x0004 | 0x0010  # SWP_NOZORDER | SWP_NOACTIVATE
        try:
            began = time.perf_counter()
            while True:
                p = (time.perf_counter() - began) / duration
                if p >= 1:
                    break
                e = 4 * p * p * p if p < 0.5 else 1 - pow(-2 * p + 2, 3) / 2  # ease in-out
                x, y, w, h = [round(start_rect[i] + (end_rect[i] - start_rect[i]) * e) for i in range(4)]
                user32.SetWindowPos(hwnd, None, x, y, w, h, flags)
                time.sleep(0.008)
            user32.SetWindowPos(hwnd, None, end_rect[0], end_rect[1], end_rect[2], end_rect[3], flags)
        except Exception as exc:
            core.log_error("анимация окна", exc)
        finally:
            self._animating = False

    def toggle_maximize(self):
        if not self.window:
            return
        if getattr(self, "_animating", False):
            return self._maximized
        if sys.platform == "win32":
            hwnd = self._hwnd()
            if hwnd:
                try:
                    import ctypes
                    if ctypes.windll.user32.IsZoomed(hwnd):
                        # The window was maximized natively (Aero Snap or the system menu):
                        # restore it through the OS instead of animating from a wrong rect.
                        self.window.restore()
                        self._maximized = False
                        return False
                except Exception as exc:
                    core.log_error("восстановление окна", exc)
            try:
                result = self._animate_toggle()
            except Exception as exc:
                core.log_error("анимация окна", exc)
                return self._maximized
            if result is None:
                core.log_error("анимация окна", RuntimeError("Не удалось определить окно для изменения размера."))
                return self._maximized
            return result
        if self._maximized:
            self.window.restore()
            self._maximized = False
        else:
            self.window.maximize()
            self._maximized = True
        return self._maximized

    def is_window_maximized(self):
        hwnd = self._hwnd()
        if hwnd:
            try:
                import ctypes
                if ctypes.windll.user32.IsZoomed(hwnd):
                    return True
            except Exception:
                pass
        return bool(getattr(self, "_maximized", False))

    def start_window_drag(self):
        """Run the native window move loop so Windows Snap works.

        The frameless window is moved by the OS exactly like a normal caption:
        dragging to the top of the screen maximizes it and the side edges tile it.
        """
        hwnd = self._hwnd()
        if not hwnd:
            return {"ok": False, "error": "Окно ещё не готово."}
        import ctypes
        from ctypes import wintypes
        user32 = ctypes.windll.user32
        user32.SendMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
        user32.SendMessageW.restype = ctypes.c_ssize_t

        def begin():
            user32.ReleaseCapture()
            point = wintypes.POINT()
            user32.GetCursorPos(ctypes.byref(point))
            lparam = (point.y << 16) | (point.x & 0xFFFF)
            user32.SendMessageW(hwnd, 0x00A1, 0x0002, lparam)  # WM_NCLBUTTONDOWN / HTCAPTION

        try:
            try:
                from System import Action
                self.window.native.Invoke(Action(begin))
            except Exception:
                begin()
            return {"ok": True}
        except Exception as exc:
            core.log_error("перемещение окна", exc)
            return {"ok": False, "error": str(exc)}

    def snap_window(self, mode):
        """Maximize, or tile the frameless window on half of the monitor work area."""
        hwnd = self._hwnd()
        if not hwnd:
            return {"ok": False, "error": "Окно ещё не готово."}
        mode = str(mode or "")
        import ctypes
        from ctypes import wintypes
        user32 = ctypes.windll.user32
        if mode == "max":
            try:
                self.window.maximize()
            except Exception as exc:
                core.log_error("разворачивание окна", exc)
                return {"ok": False, "error": str(exc)}
            return {"ok": True}
        if mode not in ("left", "right"):
            return {"ok": False, "error": "Неизвестный режим."}

        class MONITORINFO(ctypes.Structure):
            _fields_ = [("cbSize", wintypes.DWORD), ("rcMonitor", wintypes.RECT),
                        ("rcWork", wintypes.RECT), ("dwFlags", wintypes.DWORD)]

        user32.MonitorFromWindow.argtypes = [wintypes.HWND, wintypes.DWORD]
        user32.MonitorFromWindow.restype = wintypes.HANDLE
        user32.GetMonitorInfoW.argtypes = [wintypes.HANDLE, ctypes.POINTER(MONITORINFO)]
        info = MONITORINFO()
        info.cbSize = ctypes.sizeof(MONITORINFO)
        if not user32.GetMonitorInfoW(user32.MonitorFromWindow(hwnd, 2), ctypes.byref(info)):
            return {"ok": False, "error": "Не удалось определить рабочую область экрана."}
        work = info.rcWork
        width = (work.right - work.left) // 2
        height = work.bottom - work.top
        x = work.left if mode == "left" else work.left + width
        user32.SetWindowPos(hwnd, None, x, work.top, width, height, 0x0004 | 0x0010)
        self._maximized = False
        return {"ok": True}

    def _do_destroy(self):
        """Destroy the window outside the native 'closing' event stack (avoids Win32 hang)."""
        try:
            w = self.window
            if w is not None:
                w.destroy()
        except Exception as exc:
            try:
                core.log_error("destroy window", exc)
            except Exception:
                pass

    def close_window(self):
        """Called from JS or internally: approve close and destroy on a short timer."""
        if self._close_requested:
            return {"ok": True}
        self._close_requested = True
        self._close_approved_once = True
        self._close_confirmation_pending = False
        # Never call destroy() directly from a pywebview API/JS stack — it deadlocks on Windows.
        timer = threading.Timer(0.05, self._do_destroy)
        timer.daemon = True
        timer.start()
        return {"ok": True}

    def on_window_closing(self):
        """Native X / Alt+F4.

        Avoid any JS dialog here: evaluate_js + destroy from the closing handler
        regularly freezes the app on Windows/WebView2. Save draft in the background
        and allow the window to close immediately.
        """
        if self._close_approved_once:
            self._close_approved_once = False
            self._close_requested = True
            return True
        # Do not call into WebView from its native closing callback. evaluate_js
        # can wait on the browser UI thread, which is already processing WM_CLOSE.
        self._close_confirmation_pending = False
        self._close_requested = True
        return True  # allow close

    def cancel_close_confirm(self):
        """Legacy no-op kept for older frontend builds."""
        self._close_confirmation_pending = False
        return {"ok": True}

    def _finish_window_close_confirmation(self, approved):
        self._close_confirmation_pending = False
        if approved:
            self.close_window()

    @staticmethod
    def _strip_think_tags(text):
        """Remove model 'thinking' blocks that some models (Qwen3) leak into the answer."""
        if not text:
            return text
        # complete blocks
        text = re.sub(r"<think>.*?</think>", "", text, flags=re.S | re.I)
        text = re.sub(r"<thinking>.*?</thinking>", "", text, flags=re.S | re.I)
        # dangling open tag at the end of a stream chunk
        text = re.sub(r"<think>.*$", "", text, flags=re.S | re.I)
        text = re.sub(r"<thinking>.*$", "", text, flags=re.S | re.I)
        return text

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
                models = core.load_models(path)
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

    @staticmethod
    def _model_key(model_id):
        """Normalize Ollama's implicit :latest tag for catalogue matching."""
        value = str(model_id or "").strip()
        if value.lower().endswith(":latest"):
            value = value[:-7]
        return value.casefold()

    def _all_models(self):
        installed = self._installed()
        installed_by_key = {self._model_key(model_id): model_id for model_id in installed}
        known = {self._model_key(m["id"]): m for m in self.models}
        result = []
        for model in self.models:
            item = dict(model)
            installed_id = installed_by_key.get(self._model_key(item["id"]))
            item["installed"] = installed_id is not None
            if installed_id:
                item["installed_id"] = installed_id
            result.append(item)
        for model_id in installed:
            if self._model_key(model_id) not in known:
                result.append({
                    "id": model_id, "name": model_id, "category": "Установлена",
                    "description": "Установленная модель Ollama.",
                    "size": "—", "memory": "Зависит от модели", "vision": None,
                    "installed": True
                })
        return result

    def bootstrap(self):
        core.setup_https()
        install_state = core.load_install_state()
        # Prefer an ordinary Ollama install when one exists. A cached portable
        # path must not shadow a later system-wide install.
        ollama_executable = core.find_installed_ollama()
        cached_executable = None
        if install_state.get("ollama_installed") is True:
            cached_path = install_state.get("ollama_executable")
            try:
                if cached_path and core._valid_ollama_executable(cached_path):
                    cached_executable = os.path.abspath(cached_path)
            except (OSError, TypeError):
                pass
        if not ollama_executable:
            if cached_executable and not core.is_portable_ollama(cached_executable):
                ollama_executable = cached_executable
            else:
                ollama_executable = core.ollama_portable_executable() or cached_executable
        ollama_running = core.is_running()
        ollama_installed = bool(ollama_executable or ollama_running)
        core.set_ollama_installed(ollama_installed, ollama_executable)
        if ollama_installed and not ollama_running:
            threading.Thread(target=core.start_ollama, daemon=True).start()
        return {
            "app": {"name": "Kernel AI", "version": core.APP_VERSION},
            "settings": self.settings,
            "appearance": appearance_store.load(),
            # Chat history can contain many large image attachments. Load it after
            # the first frame so it cannot delay painting the main window.
            "chats": [],
            "history_error": self.chat_load_error,
            # Do not wait on Ollama's HTTP API while the window is booting.
            # Installed flags and extra installed models are loaded asynchronously.
            "models": [{**model, "installed": False} for model in self.models],
            "model_catalog": {
                "path": str(self.catalog_path),
                "count": len(self.models),
                "error": self.catalog_error
            },
            "ollama": {
                "installed": ollama_installed,
                "running": ollama_running,
                "portable": core.is_portable_ollama(ollama_executable),
            },
            "voice": {
                # Recursive engine lookup is deferred until the interface is visible.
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

    def get_models(self):
        return self._all_models()

    def get_voice_status(self):
        return {"ready": self._voice_ready()}

    def get_connection_status(self):
        """Return a fresh Ollama status for the frontend connection indicator."""
        return {"running": bool(core.is_running())}

    def _chat_summaries(self):
        """Return chat list without heavy base64 image payloads for fast UI updates."""
        summaries = []
        for chat in self.chats:
            light_msgs = []
            for m in chat.get("messages") or []:
                item = {"role": m.get("role", "user"), "content": m.get("content") or ""}
                if m.get("images"):
                    item["has_images"] = True
                if m.get("image_names"):
                    item["image_names"] = m["image_names"]
                if m.get("files"):
                    item["files"] = [{"name": f.get("name", "файл")} for f in m["files"]]
                light_msgs.append(item)
            summaries.append({
                "id": chat.get("id"),
                "title": chat.get("title", "Чат"),
                "model": chat.get("model"),
                "updated": chat.get("updated", 0),
                "messages": light_msgs,
            })
        return summaries

    def get_chats(self):
        self._ensure_chats_loaded()
        with self._lock:
            return self._chat_summaries()

    def get_chat(self, chat_id):
        """Return a single full chat (including base64 image attachments) by id."""
        self._ensure_chats_loaded()
        with self._lock:
            chat = next((c for c in self.chats if c.get("id") == chat_id), None)
            if chat is None:
                return {"ok": False, "error": "Чат не найден."}
            return {"ok": True, "chat": chat}

    def _ensure_chats_loaded(self):
        # The in-memory list is the source of truth. Load once and never overwrite
        # later in-memory changes with a second disk read.
        with self._lock:
            if not self._chats_loaded:
                self.chats = core.load_chats()
                self.chat_load_error = core._CHAT_LOAD_FAILED
                self._chats_loaded = True

    def get_history_status(self):
        self._ensure_chats_loaded()
        return {"error": bool(self.chat_load_error)}

    def update_setting(self, key, value):
        allowed = {
            "theme", "keep_alive", "num_ctx_label", "creativity", "tts_voice",
            "voice_quality", "voice_lang", "suppress_update_prompts", "metrics", "monitoring",
            "sidebar_width", "sidebar_collapsed", "language", "mic_consent",
            "system_prompt", "num_predict", "show_thinking"
        }
        if key not in allowed:
            return {"ok": False, "error": "Неизвестная настройка"}
        with self._lock:
            existed = key in self.settings
            previous = self.settings.get(key)
            self.settings[key] = value
            if not core.save_settings(self.settings):
                if existed:
                    self.settings[key] = previous
                else:
                    self.settings.pop(key, None)
                return {"ok": False, "error": "Не удалось сохранить настройки на диск."}
        return {"ok": True}

    def _keep_alive_value(self):
        return core.KEEP_ALIVE_OPTIONS.get(
            self.settings.get("keep_alive", "5 минут (по умолчанию)"), "5m"
        )

    def _chat_body(self, model, messages, extra=None):
        show_thinking = bool(self.settings.get("show_thinking"))
        custom_prompt = str(self.settings.get("system_prompt") or "").strip()
        if custom_prompt:
            sys_content = custom_prompt
        else:
            sys_content = (
                "Отвечай сразу по существу, без вступлений вроде "
                "«Хорошо, я буду отвечать на русском». "
                "Пиши на том же языке, на котором написан запрос пользователя."
            )
            if not show_thinking:
                sys_content += " Не раскрывай цепочку рассуждений и не используй теги <think>."
        sys_msg = {"role": "system", "content": sys_content}
        if not messages or messages[0].get("role") != "system":
            messages = [sys_msg] + list(messages)
        selected_context = self.settings.get("num_ctx_label", "Авто (по умолчанию)")
        context_limit = core.CTX_OPTIONS.get(selected_context, 0)
        if context_limit:
            context_limit = min(context_limit, 131072)
        else:
            prompt_tokens = sum(
                core.estimate_tokens_text(message.get("content") or "")
                + 800 * len(message.get("images") or [])
                for message in messages
            )
            required = int(prompt_tokens * 1.15) + 4096
            context_sizes = (8192, 16384, 32768, 65536, 131072)
            context_limit = next((size for size in context_sizes if size >= required), 131072)
            if required > context_limit:
                raise RuntimeError(
                    "Сообщение слишком большое для автоматического лимита 131 072 токена. "
                    "Разделите файл или выберите меньше текста."
                )
        messages = self._trim_context_history(messages, context_limit)
        body = {
            "model": model,
            "messages": messages,
            "stream": True,
            "keep_alive": self._keep_alive_value(),
            # Ollama's system prompt alone cannot disable reasoning on models such
            # as Qwen3/Qwen4. When the UI hides reasoning, disable it in the API
            # request so it cannot consume the generation budget without an answer.
            "think": show_thinking
        }
        options = {}
        options["num_ctx"] = context_limit
        temp = core.CREATIVITY.get(
            self.settings.get("creativity", "Сбалансированно")
        )
        if temp is not None:
            options["temperature"] = temp
        try:
            num_predict = int(self.settings.get("num_predict") or 4096)
        except (TypeError, ValueError):
            num_predict = 4096
        options["num_predict"] = max(256, min(32768, num_predict))
        if extra:
            options.update(extra)
        if options:
            body["options"] = options
        return body

    def _trim_context_history(self, messages, context_limit):
        """Keep recent turns within the context limit chosen for this request."""
        budget = max(1024, context_limit - 4096)
        system_messages = [message for message in messages if message.get("role") == "system"]
        conversation_messages = [message for message in messages if message.get("role") != "system"]
        result = []
        used = sum(core.estimate_tokens_text(message.get("content") or "") for message in system_messages)
        image_bytes = 0
        if used >= budget:
            raise RuntimeError("Системная инструкция превышает выбранный размер контекста.")
        for message in reversed(conversation_messages):
            cost = core.estimate_tokens_text(message.get("content") or "")
            cost += 800 * len(message.get("images") or [])
            message_image_bytes = sum(len(image) * 3 // 4 for image in (message.get("images") or []))
            if result and image_bytes + message_image_bytes > self.MAX_CONTEXT_IMAGE_BYTES:
                break
            if used + cost > budget:
                if not result:
                    raise RuntimeError(
                        f"Последнее сообщение требует примерно {cost:,} токенов, "
                        f"а выбранный лимит оставляет {budget:,} токенов для текста. "
                        "Выберите «Авто» или увеличьте контекст в настройках."
                    )
                break
            result.append(message)
            used += cost
            image_bytes += message_image_bytes
        return system_messages + list(reversed(result))

    def _prepare_attachments(self, attachments):
        images, image_names, files = [], [], []
        attachments = attachments or []
        if not isinstance(attachments, list):
            raise RuntimeError("Некорректный список вложений.")
        total_bytes = 0
        for item in attachments:
            if not isinstance(item, dict):
                raise RuntimeError("Некорректное вложение.")
            name = Path(str(item.get("name") or "файл")).name[:240]
            kind = item.get("kind")
            if kind == "file_text":
                content = str(item.get("text") or "")
                if len(content) > core.MAX_ATTACH_CHARS:
                    content = content[:core.MAX_ATTACH_CHARS] + "\n[... файл обрезан ...]"
                files.append({"name": name, "content": content})
                continue

            encoded = item.get("data") or ""
            if not isinstance(encoded, str):
                raise RuntimeError(f"Некорректные данные файла «{name}».")
            # Check the encoded length first so an oversized payload is rejected before
            # allocating its decoded copy.
            estimated_bytes = (len(encoded) * 3) // 4
            if estimated_bytes > self.MAX_ATTACHMENT_BYTES:
                raise RuntimeError(f"Файл «{name}» больше {self.MAX_ATTACHMENT_BYTES // 2**20} МБ.")
            total_bytes += estimated_bytes
            if total_bytes > self.MAX_TOTAL_ATTACHMENT_BYTES:
                raise RuntimeError(f"Суммарный размер вложений не должен превышать {self.MAX_TOTAL_ATTACHMENT_BYTES // 2**20} МБ.")
            try:
                raw = base64.b64decode(encoded, validate=True)
            except Exception:
                raise RuntimeError(f"Файл «{name}» повреждён или имеет неверный формат данных.")
            if len(raw) > self.MAX_ATTACHMENT_BYTES:
                raise RuntimeError(f"Файл «{name}» больше {self.MAX_ATTACHMENT_BYTES // 2**20} МБ.")

            if kind == "image":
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

    def _release_task(self, task_id):
        with self._lock:
            self._tasks.pop(task_id, None)
            self._task_chats.pop(task_id, None)

    def _chat_busy(self, chat_id):
        with self._lock:
            return any(c == chat_id for c in self._task_chats.values())

    def _cancel_chat_tasks(self, chat_id):
        """Ask running generations of this chat to stop (used when the chat is deleted)."""
        with self._lock:
            for task_id, owner in list(self._task_chats.items()):
                if owner == chat_id:
                    event = self._tasks.get(task_id)
                    if event:
                        event.set()

    def send_message(self, payload):
        model = (payload.get("model") or "").strip()
        content = (payload.get("content") or "").strip()
        attachments = payload.get("attachments") or []
        if not model:
            return {"ok": False, "error": "Сначала выберите модель."}
        if not content and not attachments:
            return {"ok": False, "error": "Введите сообщение или прикрепите файл."}
        if len(content) > self.MAX_HISTORY_ITEM_CHARS:
            return {"ok": False, "error": "Сообщение слишком большое (максимум 200 000 символов)."}

        # The slot is reserved atomically BEFORE anything slow happens, so two quick requests
        # (double click, repeated Enter) can never start two generations at the same time.
        chat_id = payload.get("chat_id") or uuid.uuid4().hex
        task_id = uuid.uuid4().hex
        stop_event = threading.Event()
        with self._lock:
            if self._tasks:
                return {"ok": False, "error": "Уже идёт генерация. Дождитесь её завершения или остановите её."}
            self._tasks[task_id] = stop_event
            self._task_chats[task_id] = chat_id

        started_worker = False
        try:
            try:
                images, image_names, files = self._prepare_attachments(attachments)
            except Exception as exc:
                return {"ok": False, "error": str(exc)}

            history = payload.get("history") or []
            if not isinstance(history, list) or len(history) >= self.MAX_HISTORY_MESSAGES:
                return {"ok": False, "error": "Чат слишком длинный. Начните новый разговор или удалите старые сообщения."}
            history_chars = 0
            history_image_bytes = 0
            for entry in history:
                if (not isinstance(entry, dict) or entry.get("role") not in ("user", "assistant")
                        or not isinstance(entry.get("content", ""), str)
                        or len(entry.get("content", "")) > self.MAX_HISTORY_ITEM_CHARS):
                    return {"ok": False, "error": "История чата содержит некорректное или слишком большое сообщение."}
                history_chars += len(entry.get("content", ""))
                for file_item in entry.get("files") or []:
                    if not isinstance(file_item, dict) or not isinstance(file_item.get("content", ""), str):
                        return {"ok": False, "error": "История чата содержит некорректное вложение."}
                    history_chars += len(file_item.get("content", ""))
                images_in_entry = entry.get("images") or []
                if not isinstance(images_in_entry, list) or any(not isinstance(image, str) for image in images_in_entry):
                    return {"ok": False, "error": "История чата содержит некорректное изображение."}
                history_image_bytes += sum(len(image) * 3 // 4 for image in images_in_entry)
                if history_chars > self.MAX_HISTORY_TEXT_CHARS or history_image_bytes > self.MAX_CHAT_IMAGE_BYTES:
                    return {"ok": False, "error": "История чата превысила лимит хранения. Удалите старые сообщения или начните новый чат."}
            history = list(history)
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
            # _save_chat is transactional: on failure nothing changes in memory or on disk.
            try:
                chat_id = self._save_chat(chat_id, model, history)
            except Exception as exc:
                core.log_error("save chat before generation", exc)
                return {"ok": False, "error": f"Не удалось сохранить чат: {exc}"}

            with self._lock:
                self._task_chats[task_id] = chat_id
            threading.Thread(
                target=self._chat_worker,
                args=(task_id, stop_event, model, history, chat_id),
                daemon=True
            ).start()
            started_worker = True
            return {"ok": True, "task_id": task_id, "chat_id": chat_id, "user_message": user_message}
        finally:
            if not started_worker:
                self._release_task(task_id)

    def _chat_worker(self, task_id, stop_event, model, history, chat_id):
        started = time.time()
        answer = ""
        speed = None
        reported = None
        done_received = False
        thinking_seen = False
        try:
            if not core.is_running() and not core.start_ollama():
                raise RuntimeError("Ollama не запущена. Установите или запустите Ollama.")
            if core.model_loaded(model) is False:
                self._emit("chat_stage", {"task_id": task_id, "stage": "Загружаю модель в память"})
            else:
                self._emit("chat_stage", {"task_id": task_id, "stage": "Анализирую запрос"})
            body = self._chat_body(model, self._plain_history(history))
            show_thinking = bool(self.settings.get("show_thinking"))
            thinking_open = False
            with core.ollama_request(
                "/api/chat",
                data=json.dumps(body).encode("utf-8"),
                timeout=3600,
            ) as response:
                with self._lock:
                    self._task_responses[task_id] = response
                try:
                    while True:
                        line = response.readline(self.MAX_OLLAMA_LINE_BYTES + 1)
                        if not line:
                            break
                        if len(line) > self.MAX_OLLAMA_LINE_BYTES:
                            raise RuntimeError("Ollama вернула слишком большую строку данных.")
                        if stop_event.is_set():
                            break
                        if not line.strip():
                            continue
                        data = json.loads(line)
                        if data.get("error"):
                            raise RuntimeError(data["error"])
                        message = data.get("message") or {}
                        think_chunk = message.get("thinking") or ""
                        if think_chunk:
                            thinking_seen = True
                            if show_thinking:
                                emit_text = ("<think>" if not thinking_open else "") + think_chunk
                                thinking_open = True
                                remaining = self.MAX_GENERATED_CHARS - len(answer)
                                if remaining > 0:
                                    emit_text = emit_text[:remaining]
                                    answer += emit_text
                                    self._emit("chat_chunk", {"task_id": task_id, "text": emit_text})
                            else:
                                # Throttle thinking stage events — one every ~0.8s is enough
                                now = time.time()
                                last = getattr(self, "_last_think_emit", 0)
                                if now - last >= 0.8:
                                    self._last_think_emit = now
                                    self._emit("chat_stage", {"task_id": task_id, "stage": "Думаю"})
                        chunk = message.get("content") or ""
                        if chunk:
                            if thinking_open:
                                close_tag = "</think>\n\n"
                                answer += close_tag
                                self._emit("chat_chunk", {"task_id": task_id, "text": close_tag})
                                thinking_open = False
                            if not show_thinking:
                                chunk = self._strip_think_tags(chunk)
                            if not chunk:
                                continue
                            remaining = self.MAX_GENERATED_CHARS - len(answer)
                            if remaining <= 0:
                                stop_event.set()
                                break
                            if len(chunk) > remaining:
                                chunk = chunk[:remaining]
                                answer += chunk
                                self._emit("chat_chunk", {"task_id": task_id, "text": chunk})
                                stop_event.set()
                                break
                            answer += chunk
                            self._emit("chat_chunk", {"task_id": task_id, "text": chunk})
                        if data.get("done"):
                            if thinking_open:
                                close_tag = "</think>"
                                answer += close_tag
                                self._emit("chat_chunk", {"task_id": task_id, "text": close_tag})
                                thinking_open = False
                            done_received = True
                            count, duration = data.get("eval_count"), data.get("eval_duration")
                            speed = count / (duration / 1e9) if count and duration else None
                            reported = (data.get("prompt_eval_count") or 0) + (data.get("eval_count") or 0)
                            break
                except Exception:
                    if not stop_event.is_set():
                        raise
                finally:
                    with self._lock:
                        self._task_responses.pop(task_id, None)
            if not done_received and not stop_event.is_set():
                raise RuntimeError("Поток Ollama завершился до получения признака done. Ответ не сохранён как завершённый.")

            if not show_thinking:
                answer = self._strip_think_tags(answer)
            if not answer.strip() and not stop_event.is_set():
                detail = "Модель присылала только скрытые рассуждения." if thinking_seen else "Модель не прислала текст ответа."
                raise RuntimeError(
                    f"Ollama завершила запрос без ответа. {detail} Повторите запрос или попробуйте прикрепить меньше файлов."
                )
            assistant = {"role": "assistant", "content": answer}
            if history and history[-1].get("role") == "user":
                history.append(assistant)

            # create=False: if the chat was deleted while the model was answering, it must NOT
            # be brought back. model=None: keep the model the user may have switched to meanwhile.
            chat_deleted = False
            save_error = None
            try:
                saved_id = self._save_chat(chat_id, None, history, create=False)
                if saved_id is None:
                    chat_deleted = True
                else:
                    chat_id = saved_id
            except Exception as exc:
                core.log_error("save answer", exc)
                save_error = str(exc)

            # free the slot before the interface hears that generation has finished
            self._release_task(task_id)
            self._emit("chat_done", {
                "task_id": task_id, "chat_id": chat_id, "answer": answer,
                "speed": speed,
                "stopped": stop_event.is_set(),
                "elapsed": round(time.time() - started, 2),
                "context_tokens": reported,
                "chat_deleted": chat_deleted,
                "save_error": save_error
            })
        except Exception as exc:
            core.log_error("запрос к модели", exc)
            self._release_task(task_id)
            self._emit("chat_error", {"task_id": task_id, "error": core.friendly_error(str(exc))})
        finally:
            with self._lock:
                self._task_responses.pop(task_id, None)
            self._release_task(task_id)

    def stop_generation(self, task_id):
        with self._lock:
            event = self._tasks.get(task_id)
            response = self._task_responses.get(task_id)
        if event:
            event.set()
            # Closing the active response interrupts a stalled stream read on supported
            # urllib/HTTPResponse implementations; the worker then saves the partial answer.
            if response is not None:
                try:
                    response.close()
                except Exception:
                    pass
            return {"ok": True}
        return {"ok": False}

    def _save_chat(self, chat_id, model, messages, create=True):
        """Store a conversation. All-or-nothing: if the file cannot be written, memory is rolled back.

        create=False: never (re)create a chat that no longer exists - returns None instead.
        model=None:   keep the model already stored for the chat.
        """
        self._ensure_chats_loaded()
        if not messages:
            return None
        image_bytes = sum(
            max(0, len(image) * 3 // 4)
            for message in messages if isinstance(message, dict)
            for image in (message.get("images") or []) if isinstance(image, str)
        )
        if image_bytes > self.MAX_CHAT_IMAGE_BYTES:
            raise RuntimeError("В этом чате достигнут лимит хранения изображений. Удалите старые сообщения или начните новый чат.")
        other_image_bytes = sum(
            len(image) * 3 // 4
            for chat in self.chats if chat.get("id") != chat_id
            for message in (chat.get("messages") or []) if isinstance(message, dict)
            for image in (message.get("images") or []) if isinstance(image, str)
        )
        if other_image_bytes + image_bytes > self.MAX_TOTAL_STORED_IMAGE_BYTES:
            raise RuntimeError("Достигнут общий лимит хранения изображений. Удалите старые чаты или сообщения.")
        text_chars = sum(
            len(message.get("content") or "")
            + sum(len(file_item.get("content") or "") for file_item in (message.get("files") or []) if isinstance(file_item, dict))
            for message in messages if isinstance(message, dict)
        )
        other_text_chars = sum(
            len(message.get("content") or "")
            + sum(len(file_item.get("content") or "") for file_item in (message.get("files") or []) if isinstance(file_item, dict))
            for chat in self.chats if chat.get("id") != chat_id
            for message in (chat.get("messages") or []) if isinstance(message, dict)
        )
        if other_text_chars + text_chars > self.MAX_TOTAL_STORED_TEXT_CHARS:
            raise RuntimeError("Достигнут общий лимит хранения истории. Удалите старые чаты или сообщения.")
        with self._lock:
            if not chat_id:
                chat_id = uuid.uuid4().hex
            chat = next((c for c in self.chats if c.get("id") == chat_id), None)
            old_chats = list(self.chats)
            old_state = dict(chat) if chat is not None else None
            if chat is None:
                if not create:
                    return None
                first = next((m.get("content", "") for m in messages if m.get("role") == "user"), "Чат")
                title = " ".join(first.split())
                chat = {"id": chat_id, "title": title[:48] + ("…" if len(title) > 48 else "")}
                self.chats.append(chat)
            chat["messages"] = messages
            if model is not None:
                chat["model"] = model
            chat["updated"] = time.time()
            self.chats.sort(key=lambda c: c.get("updated", 0), reverse=True)
            if not core.save_single_chat(chat):
                self.chats = old_chats
                if old_state is not None:
                    chat.clear()
                    chat.update(old_state)
                raise OSError(f"Не удалось записать файл истории: {core.chats_dir()}")
            summaries = self._chat_summaries()
        self._emit("history_changed", summaries)
        return chat_id

    def rename_chat(self, chat_id, title):
        self._ensure_chats_loaded()
        title = (title or "").strip()[:80]
        if not title:
            return {"ok": False, "error": "Название не может быть пустым."}
        with self._lock:
            chat = next((c for c in self.chats if c.get("id") == chat_id), None)
            if chat is None:
                return {"ok": False, "error": "Чат не найден."}
            had_title = "title" in chat
            old_title = chat.get("title")
            chat["title"] = title
            if not core.save_single_chat(chat):
                if had_title:
                    chat["title"] = old_title
                else:
                    chat.pop("title", None)
                return {"ok": False, "error": "Не удалось сохранить новое название: история не записалась на диск."}
            summaries = self._chat_summaries()
        self._emit("history_changed", summaries)
        return {"ok": True}

    def set_chat_model(self, chat_id, model):
        """Remember which model this particular chat uses. Rolls back if the file cannot be written."""
        self._ensure_chats_loaded()
        model = (model or "").strip()
        if not model:
            return {"ok": False, "error": "Не выбрана модель."}
        with self._lock:
            chat = next((c for c in self.chats if c.get("id") == chat_id), None)
            if chat is None:
                return {"ok": False, "error": "Чат не найден."}
            had_model = "model" in chat
            old_model = chat.get("model")
            chat["model"] = model
            if not core.save_single_chat(chat):
                if had_model:
                    chat["model"] = old_model
                else:
                    chat.pop("model", None)
                return {"ok": False, "error": "Не удалось сохранить модель чата: история не записалась на диск."}
        return {"ok": True}

    def replace_chat_messages(self, chat_id, messages):
        """Save the chat with some messages removed. An empty list removes the chat itself."""
        self._ensure_chats_loaded()
        if not isinstance(messages, list):
            return {"ok": False, "error": "Некорректные данные."}
        with self._lock:
            if self._chat_busy(chat_id):
                return {"ok": False, "error": "В этом чате идёт генерация. Дождитесь её завершения."}
            old_chats = list(self.chats)
            chat = next((c for c in self.chats if c.get("id") == chat_id), None)
            if chat is None:
                return {"ok": False, "error": "Чат не найден."}
            old_messages = chat.get("messages")
            deleted = not messages
            if deleted:
                self.chats = [c for c in self.chats if c.get("id") != chat_id]
                saved_ok = core.delete_single_chat(chat_id)
            else:
                chat["messages"] = messages
                saved_ok = core.save_single_chat(chat)
            if not saved_ok:
                self.chats = old_chats
                chat["messages"] = old_messages
                return {"ok": False, "error": "Не удалось сохранить историю."}
            summaries = self._chat_summaries()
        self._emit("history_changed", summaries)
        return {"ok": True, "deleted": deleted}

    def delete_chat(self, chat_id):
        self._ensure_chats_loaded()
        with self._lock:
            if not any(c.get("id") == chat_id for c in self.chats):
                return {"ok": True}  # already gone
            old_chats = list(self.chats)
            self.chats = [c for c in old_chats if c.get("id") != chat_id]
            if not core.delete_single_chat(chat_id):
                self.chats = old_chats
                return {"ok": False, "error": "Не удалось удалить чат: история не записалась на диск."}
            # stop a running generation of this chat; the worker will not recreate the chat
            self._cancel_chat_tasks(chat_id)
            summaries = self._chat_summaries()
        self._emit("history_changed", summaries)
        return {"ok": True}

    def export_chat(self, chat_id):
        self._ensure_chats_loaded()
        chat = next((c for c in self.chats if c.get("id") == chat_id), None)
        if not chat:
            return {"ok": False, "error": "Чат не найден."}
        return {"ok": True, "text": core.export_chat_text(chat), "filename": re.sub(r'[\\/:*?"<>|]+', "", chat.get("title", "chat"))[:40] or "chat"}

    def save_export(self, text, filename="chat"):
        """Show a native Save dialog and write the chat as a UTF-8 Markdown file."""
        if self.window is None:
            return {"ok": False, "error": "Окно приложения ещё не готово."}
        try:
            import webview
            safe_name = Path(str(filename or "chat")).name
            safe_name = re.sub(r'[\\/:*?"<>|]+', "", safe_name).strip() or "chat"
            if not safe_name.lower().endswith(".md"):
                safe_name += ".md"
            documents = os.path.join(os.path.expanduser("~"), "Documents")
            initial_dir = documents if os.path.isdir(documents) else core.HOME
            selected = self.window.create_file_dialog(
                webview.FileDialog.SAVE,
                directory=initial_dir,
                save_filename=safe_name,
                file_types=("Markdown (*.md)",),
            )
            if not selected:
                return {"ok": True, "cancelled": True}
            destination = Path(selected[0])
            if destination.suffix.lower() != ".md":
                destination = destination.with_suffix(".md")
            destination.write_text(str(text or ""), encoding="utf-8")
            return {"ok": True, "path": str(destination)}
        except Exception as exc:
            core.log_error("save chat export", exc)
            return {"ok": False, "error": str(exc)}

    def pull_model(self, model_id):
        model_id = str(model_id or "").strip()
        if len(model_id) > 256 or not re.fullmatch(r"[A-Za-z0-9._:/-]+", model_id):
            return {"ok": False, "error": "Имя модели содержит недопустимые символы или слишком длинное."}
        with self._lock:
            if self._pull_active:
                return {"ok": False, "error": "Загрузка другой модели уже выполняется."}
            self._pull_active = True
        task_id = uuid.uuid4().hex
        try:
            threading.Thread(target=self._pull_worker, args=(task_id, model_id), daemon=True).start()
        except Exception:
            with self._lock:
                self._pull_active = False
            raise
        return {"ok": True, "task_id": task_id}

    def _pull_worker(self, task_id, model_id):
        try:
            if not core.is_running() and not core.start_ollama():
                raise RuntimeError("Ollama не запущена.")
            layers, samples = {}, []
            with core.ollama_request(
                "/api/pull",
                data=json.dumps({"model": model_id, "stream": True}).encode(),
                timeout=3600,
            ) as response:
                while True:
                    line = response.readline(self.MAX_OLLAMA_LINE_BYTES + 1)
                    if not line:
                        break
                    if len(line) > self.MAX_OLLAMA_LINE_BYTES:
                        raise RuntimeError("Ollama вернула слишком большую строку данных.")
                    if not line.strip():
                        continue
                    data = json.loads(line)
                    if data.get("error"):
                        raise RuntimeError(data["error"])
                    status = data.get("status", "")
                    progress = None
                    downloaded_bytes = total_bytes = speed_bps = eta_seconds = None
                    reported_total = data.get("total")
                    reported_completed = data.get("completed", 0)
                    if (status.startswith("pulling")
                            and isinstance(reported_total, (int, float)) and reported_total > 0):
                        if not isinstance(reported_completed, (int, float)):
                            reported_completed = 0
                        layer_id = data.get("digest") or status
                        layers[layer_id] = (reported_completed, reported_total)
                        done = sum(v[0] for v in layers.values())
                        total = sum(v[1] for v in layers.values())
                        downloaded_bytes, total_bytes = done, total
                        # Ollama reports progress per layer. Keep each digest separate and
                        # recompute the aggregate; a completed first layer is not a completed model.
                        progress = min(done / max(total, 1), 0.99)
                        now = time.time()
                        samples.append((now, done))
                        samples = [s for s in samples if now - s[0] <= 6]
                        label = f"{int(progress * 100)}% · {done / 2**30:.1f} из {total / 2**30:.1f} ГБ"
                        if len(samples) >= 2:
                            dt = samples[-1][0] - samples[0][0]
                            if dt >= 1.5 and samples[-1][1] > samples[0][1]:
                                speed_bps = (samples[-1][1] - samples[0][1]) / dt
                                eta_seconds = max(0, (total - done) / speed_bps)
                                label += f" · {speed_bps * 8 / 1e6:.0f} Мбит/с"
                                label += f" · осталось ~{core.fmt_eta(eta_seconds)}"
                    else:
                        label = core.STATUS_TEXT.get(status, status)
                    self._emit("model_progress", {
                        "id": model_id, "progress": progress, "text": label,
                        "downloaded": downloaded_bytes, "total": total_bytes,
                        "speed_bps": speed_bps, "eta_seconds": eta_seconds,
                    })
            self._emit("model_operation_done", {"ok": True, "id": model_id, "models": self._all_models()})
        except Exception as exc:
            core.log_error("загрузка модели", exc)
            self._emit("model_operation_done", {"ok": False, "id": model_id, "error": str(exc), "models": self._all_models()})
        finally:
            with self._lock:
                self._pull_active = False

    def delete_model(self, model_id):
        try:
            core.ollama_request(
                "/api/delete",
                data=json.dumps({"model": model_id}).encode(),
                method="DELETE",
                timeout=30,
            ).close()
            return {"ok": True, "models": self._all_models()}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def _ensure_metrics_thread(self):
        """Sample CPU/RAM/GPU in a background thread so values stay fresh and non-zero."""
        if getattr(self, "_metrics_thread_started", False):
            return
        self._metrics_thread_started = True
        self._metrics_cache = {"cpu_load": "—", "ram": "—", "gpu_load": "—"}
        def loop():
            try:
                import psutil
                psutil.cpu_percent(interval=None)  # prime
            except Exception:
                psutil = None
            while True:
                data = {}
                try:
                    if psutil is not None:
                        # interval=0.4 gives a real average over the last ~0.4s
                        cpu = psutil.cpu_percent(interval=0.4)
                        mem = psutil.virtual_memory()
                        data["cpu_load"] = f"{cpu:.0f}%"
                        data["ram"] = f"{mem.percent:.0f}%"
                except Exception:
                    data.setdefault("cpu_load", "—")
                    data.setdefault("ram", "—")
                try:
                    data.update(core.read_gpu())
                except Exception:
                    pass
                if "gpu_load" not in data:
                    data["gpu_load"] = "—"
                self._metrics_cache = data
                # sleep the rest of the 0.5s window (0.4 already spent in cpu_percent)
                time.sleep(0.1)
        threading.Thread(target=loop, daemon=True).start()

    def get_metrics(self):
        self._ensure_metrics_thread()
        return dict(getattr(self, "_metrics_cache", {}) or {})

    def free_memory(self):
        with self._lock:
            if self._tasks:
                return {"ok": False, "error": "Нельзя освободить память во время генерации. Дождитесь её завершения."}
            count = core.unload_all()
        return {"ok": True, "count": count}

    def _voice_ready(self):
        quality = self.settings.get("voice_quality", core.WHISPER_DEFAULT_QUALITY)
        size, _ = core.WHISPER_QUALITY.get(quality, core.WHISPER_QUALITY[core.WHISPER_DEFAULT_QUALITY])
        return bool(core.find_whisper_exe()) and core.whisper_model_ready(size)


    def prepare_voice(self):
        with self._lock:
            if self._voice_installing:
                return {"ok": True, "already_running": True}
            self._voice_installing = True
        task_id = uuid.uuid4().hex
        try:
            threading.Thread(target=self._prepare_voice_worker, args=(task_id,), daemon=True).start()
        except Exception:
            with self._lock:
                self._voice_installing = False
            raise
        return {"ok": True, "task_id": task_id}

    def _prepare_voice_worker(self, task_id):
        try:
            quality = self.settings.get("voice_quality", core.WHISPER_DEFAULT_QUALITY)
            size, _ = core.WHISPER_QUALITY.get(quality, core.WHISPER_QUALITY[core.WHISPER_DEFAULT_QUALITY])
            def progress(label):
                def callback(done, total):
                    if total:
                        self._emit("voice_install_status", {
                            "text": f"{label}: {int(done * 100 / total)}%",
                            "downloaded": done,
                            "total": total,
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
        finally:
            with self._lock:
                self._voice_installing = False

    MAX_RECORDING_SECONDS = 125
    MAX_WAV_BYTES = 16 * 2**20

    def _validate_wav(self, raw):
        """Check that the data is a mono PCM WAV of a sane length before it is handed to Whisper."""
        if len(raw) > self.MAX_WAV_BYTES:
            raise ValueError("Запись слишком большая.")
        try:
            with wave.open(io.BytesIO(raw), "rb") as wav:
                rate = wav.getframerate()
                frames = wav.getnframes()
                if wav.getnchannels() != 1 or wav.getsampwidth() != 2 or not rate:
                    raise ValueError("Ожидается моно-запись 16 бит.")
                if frames / rate > self.MAX_RECORDING_SECONDS:
                    raise ValueError("Запись слишком длинная.")
        except wave.Error as exc:
            raise ValueError(f"Некорректный звуковой файл: {exc}")

    def transcribe_audio(self, wav_base64):
        path = None
        try:
            size, _ = core.WHISPER_QUALITY.get(
                self.settings.get("voice_quality", core.WHISPER_DEFAULT_QUALITY),
                core.WHISPER_QUALITY[core.WHISPER_DEFAULT_QUALITY]
            )
            lang = core.WHISPER_LANG.get(self.settings.get("voice_lang", "Русский"), "ru")
            if not isinstance(wav_base64, str) or len(wav_base64) > self.MAX_WAV_BYTES * 4 // 3 + 16:
                raise ValueError("Запись слишком большая.")
            raw = base64.b64decode(wav_base64)
            self._validate_wav(raw)
            folder = core.whisper_dir()
            # a unique name per call: parallel recognitions can never overwrite each other's audio
            path = os.path.join(folder, f"browser_recording_{uuid.uuid4().hex}.wav")
            with open(path, "wb") as file:
                file.write(raw)
            text = core.transcribe_wav(path, size, lang)
            return {"ok": True, "text": text}
        except Exception as exc:
            core.log_error("голосовой ввод", exc)
            return {"ok": False, "error": str(exc)}
        finally:
            if path:
                for leftover in (path, path[:-4] + ".txt"):
                    try:
                        if os.path.exists(leftover):
                            os.remove(leftover)
                    except OSError:
                        pass

    def prepare_tts(self):
        with self._lock:
            if self._tts_installing:
                return {"ok": True, "already_running": True}
            self._tts_installing = True
        try:
            threading.Thread(target=self._prepare_tts_worker, daemon=True).start()
        except Exception:
            with self._lock:
                self._tts_installing = False
            raise
        return {"ok": True}

    def _prepare_tts_worker(self):
        try:
            voice_label = self.settings.get("tts_voice", core.TTS_DEFAULT_VOICE)
            voice = core.TTS_VOICES.get(voice_label, "denis")

            def factory(label):
                def callback(done, total):
                    progress = (done / total) if total else None
                    self._emit("tts_install_status", {
                        "text": str(label),
                        "progress": progress,
                        "downloaded": done,
                        "total": total,
                    })
                return callback

            core.install_tts(voice, factory)
            self._emit("tts_install_done", {"ok": True})
        except Exception as exc:
            core.log_error("установка голоса", exc)
            self._emit("tts_install_done", {"ok": False, "error": str(exc)})
        finally:
            with self._lock:
                self._tts_installing = False

    def install_vc_redist(self):
        """Install the Microsoft Visual C++ runtime that piper.exe needs."""
        with self._lock:
            if self._vc_redist_task:
                return {"ok": True, "task_id": self._vc_redist_task, "already_running": True}
            task_id = uuid.uuid4().hex
            self._vc_redist_task = task_id
        try:
            threading.Thread(target=self._vc_redist_worker, args=(task_id,), daemon=True).start()
        except Exception:
            with self._lock:
                self._vc_redist_task = None
            raise
        return {"ok": True, "task_id": task_id}

    def _vc_redist_worker(self, task_id):
        try:
            def progress(done, total):
                self._emit("vc_redist_progress", {
                    "progress": done / total if total else None,
                    "downloaded": done,
                    "total": total,
                })
            changed = core.ensure_vc_redist(
                progress,
                status=lambda msg: self._emit("vc_redist_status", {"text": msg}),
            )
            # The runtime may now be available for piper.exe as well.
            core.ensure_piper_runtime()
            self._emit("vc_redist_done", {"ok": True, "installed": bool(changed)})
        except Exception as exc:
            core.log_error("установка Visual C++", exc)
            self._emit("vc_redist_done", {"ok": False, "error": str(exc)})
        finally:
            with self._lock:
                self._vc_redist_task = None

    def speak(self, text):
        """Start offline TTS in a background thread so the UI never freezes."""
        try:
            if not isinstance(text, str) or len(text) > self.MAX_GENERATED_CHARS:
                return {"ok": False, "error": "Текст для озвучивания слишком длинный."}
            voice_label = self.settings.get("tts_voice", core.TTS_DEFAULT_VOICE)
            voice = core.TTS_VOICES.get(voice_label, "denis")
            clean = core.tts_clean_text(text or "")
            if not clean:
                return {"ok": False, "error": "В этом сообщении нечего озвучивать."}
            if not core.tts_ready(voice):
                return {"ok": False, "need_install": "tts", "voice": voice_label}
            # stop previous synthesis if any
            prev = getattr(self, "_tts_holder", None)
            if prev:
                prev["stopped"] = True
                if prev.get("p") and prev["p"].poll() is None:
                    try:
                        prev["p"].kill()
                    except Exception:
                        pass
            task_id = uuid.uuid4().hex
            threading.Thread(target=self._speak_worker, args=(task_id, clean, voice), daemon=True).start()
            return {"ok": True, "started": True, "task_id": task_id}
        except Exception as exc:
            core.log_error("озвучивание", exc)
            return {"ok": False, "error": str(exc)}

    def _speak_worker(self, task_id, clean, voice):
        chunks = core.split_for_tts(clean, limit=260) if hasattr(core, "split_for_tts") else [clean]
        chunks = [c for c in chunks if c.strip()] or [clean]
        holder = {"stopped": False}
        self._tts_holder = holder
        total = len(chunks)
        try:
            for idx, chunk in enumerate(chunks):
                if holder.get("stopped"):
                    break
                path = os.path.join(core.tts_dir(), f"speech_{uuid.uuid4().hex}.wav")
                try:
                    core.synth_piper(chunk, voice, path, holder=holder)
                    if holder.get("stopped"):
                        break
                    with open(path, "rb") as file:
                        audio = base64.b64encode(file.read()).decode("ascii")
                    self._emit("tts_audio", {
                        "task_id": task_id,
                        "audio": audio,
                        "chunk_index": idx,
                        "total_chunks": total,
                    })
                finally:
                    try:
                        os.remove(path)
                    except OSError:
                        pass
        except Exception as exc:
            if not holder.get("stopped"):
                core.log_error("озвучивание", exc)
                if str(exc) == "VC_REDIST_MISSING":
                    self._emit("tts_error", {
                        "task_id": task_id,
                        "need_vc_redist": True,
                        "error": "Для озвучивания не хватает компонентов Microsoft Visual C++.",
                    })
                else:
                    self._emit("tts_error", {"task_id": task_id, "error": str(exc)})
        finally:
            if getattr(self, "_tts_holder", None) is holder:
                self._tts_holder = None

    def check_updates(self):
        try:
            result = core.check_for_update()
            return {"ok": True, "update": result}
        except Exception as exc:
            return {"ok": False, "error": str(exc)}

    def install_update(self, info):
        if not getattr(sys, "frozen", False) or sys.platform != "win32":
            return {"ok": False, "error": "Автоматическое обновление доступно в установленной версии для Windows."}
        if not isinstance(info, dict) or not info.get("version"):
            return {"ok": False, "error": "В данных обновления отсутствует версия."}
        with self._lock:
            if self._update_task:
                return {"ok": True, "task_id": self._update_task, "already_running": True}
            task_id = uuid.uuid4().hex
            self._update_task = task_id
        try:
            threading.Thread(target=self._install_update_worker, args=(task_id, dict(info)), daemon=True).start()
        except Exception:
            with self._lock:
                self._update_task = None
            raise
        return {"ok": True, "task_id": task_id}

    def _install_update_worker(self, task_id, info):
        try:
            self._emit("app_update_status", {"text": "Скачиваю обновление…", "version": info.get("version")})

            def progress(downloaded, total):
                self._emit("app_update_progress", {
                    "downloaded": downloaded,
                    "total": total,
                    "progress": downloaded / total if total else None,
                    "version": info.get("version"),
                })

            new_executable = core.download_update(info, progress)
            old_executable = str(Path(sys.executable).resolve())
            subprocess.Popen(
                [new_executable, "--apply-update", old_executable, str(os.getpid())],
                cwd=os.path.dirname(old_executable),
                creationflags=core.DETACHED | core.NO_WINDOW,
                close_fds=True,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            self._emit("app_update_ready", {"ok": True, "version": info.get("version")})
        except Exception as exc:
            core.log_error("download application update", exc)
            self._emit("app_update_ready", {"ok": False, "error": str(exc)})
        finally:
            with self._lock:
                self._update_task = None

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
        return self._queue_ollama_task(update=False)

    def update_ollama_engine(self):
        return self._queue_ollama_task(update=True)

    def _queue_ollama_task(self, update):
        with self._lock:
            if self._ollama_install_task:
                return {"ok": True, "task_id": self._ollama_install_task, "already_running": True}
            task_id = uuid.uuid4().hex
            self._ollama_install_task = task_id
        try:
            threading.Thread(target=self._install_ollama_worker, args=(task_id, update), daemon=True).start()
        except Exception:
            with self._lock:
                self._ollama_install_task = None
            raise
        return {"ok": True, "task_id": task_id}

    def _install_ollama_worker(self, task_id, update=False):
        installed_exe = core.find_ollama()
        try:
            if update and not core.is_portable_ollama(installed_exe):
                raise RuntimeError("Обновление доступно только для автономной Ollama, загруженной Kernel AI.")
            if not update and core.is_running():
                core.set_ollama_installed(True, installed_exe)
                self._emit("setup_status", {
                    "text": "Ollama уже запущена. Подключаюсь…",
                    "installed": True,
                })
                self._emit("setup_done", {"ok": True, "portable": core.is_portable_ollama(installed_exe)})
                return
            if installed_exe and not update:
                core.set_ollama_installed(True, installed_exe)
                self._emit("setup_status", {
                    "text": "Использую установленную Ollama. Запускаю…",
                    "installed": True,
                })
                if not core.start_ollama():
                    raise RuntimeError(
                        "Ollama найдена, но не запустилась. Попробуйте запустить её ещё раз."
                    )
                self._emit("setup_done", {"ok": True, "portable": core.is_portable_ollama(installed_exe)})
                return

            progress_state = {"time": 0.0, "downloaded": 0, "total": 0}

            def report_progress(done, total, force=False):
                now = time.monotonic()
                progress_state["downloaded"] = done
                progress_state["total"] = total
                if not force and now - progress_state["time"] < 0.25:
                    return
                progress_state["time"] = now
                self._emit("setup_progress", {
                    "progress": done / total if total else 0,
                    "downloaded": done,
                    "total": total,
                })

            def report_status(text):
                self._emit("setup_status", {"text": text, "installed": bool(installed_exe) and not update})

            result = core.install_portable_ollama(
                progress=lambda done, total: report_progress(done, total),
                status=report_status,
                update=update,
            )
            installed_exe = result["executable"]
            core.set_ollama_installed(True, installed_exe)
            if result.get("unchanged"):
                self._emit("setup_done", {"ok": True, "portable": True, "unchanged": True,
                                           "engine_update": update})
                return
            report_status("Запускаю автономную Ollama…")
            if not core.start_ollama():
                if result.get("backup"):
                    core.rollback_portable_ollama_update(result)
                raise RuntimeError("Автономная Ollama распакована, но не запустилась.")
            core.finalize_portable_ollama_update(result)
            if not update:
                try:
                    os.remove(os.path.join(core.data_dir(), "downloads", "OllamaSetup.exe"))
                except OSError:
                    pass
            self._emit("setup_done", {"ok": True, "portable": True, "engine_update": update})
        except Exception as exc:
            core.log_error("установка Ollama", exc)
            self._emit("setup_done", {"ok": False, "error": str(exc),
                                       "installed": bool(installed_exe), "engine_update": update})
        finally:
            with self._lock:
                self._ollama_install_task = None

    def close(self):
        """Stop active backend work after the native window has closed."""
        session = getattr(self, "_wallpaper_session", None)
        if session is not None:
            try:
                session.close()
            except Exception as exc:
                core.log_error("appearance wallpaper session", exc)
            self._wallpaper_session = None
        with self._lock:
            if getattr(self, "_closed", False):
                return True
            self._closed = True
            active = list(self._tasks.items())
            responses = list(self._task_responses.values())
        for _, event in active:
            event.set()
        for response in responses:
            try:
                response.close()
            except Exception:
                pass
        def stop_owned_server():
            if self.settings.get("keep_alive") == "Пока открыта программа":
                core.unload_all()
            core.stop_ollama(shutdown=True)
        threading.Thread(target=stop_owned_server, daemon=True).start()
        return True


    def get_clipboard(self):
        """Read text from the system clipboard (for paste when navigator.clipboard is blocked)."""
        # 1) Win32 API
        try:
            if sys.platform == "win32":
                import ctypes
                from ctypes import wintypes
                CF_UNICODETEXT = 13
                user32 = ctypes.windll.user32
                kernel32 = ctypes.windll.kernel32
                user32.OpenClipboard.argtypes = [wintypes.HWND]
                user32.OpenClipboard.restype = wintypes.BOOL
                user32.CloseClipboard.argtypes = []
                user32.GetClipboardData.argtypes = [wintypes.UINT]
                user32.GetClipboardData.restype = wintypes.HANDLE
                kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
                kernel32.GlobalLock.restype = ctypes.c_void_p
                kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
                if user32.OpenClipboard(None):
                    try:
                        h = user32.GetClipboardData(CF_UNICODETEXT)
                        if h:
                            p = kernel32.GlobalLock(h)
                            if p:
                                text = ctypes.wstring_at(p)
                                kernel32.GlobalUnlock(h)
                                return {"ok": True, "text": text or ""}
                        return {"ok": True, "text": ""}
                    finally:
                        user32.CloseClipboard()
        except Exception as exc:
            core.log_error("clipboard win32", exc)

        # 2) PowerShell fallback (works even if OpenClipboard is busy)
        try:
            if sys.platform == "win32":
                r = subprocess.run(
                    ["powershell", "-NoProfile", "-NonInteractive", "-Command",
                     "try { Get-Clipboard -Raw } catch { '' }"],
                    capture_output=True, text=True, timeout=5,
                    creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    encoding="utf-8", errors="replace",
                )
                return {"ok": True, "text": (r.stdout or "").replace("\r\n", "\n")}
        except Exception as exc:
            core.log_error("clipboard powershell", exc)

        return {"ok": False, "text": ""}


    def copy_text(self, text):
        """Copy text to the system clipboard (works even when navigator.clipboard is blocked)."""
        try:
            text = str(text or "")
            if sys.platform == "win32":
                import ctypes
                from ctypes import wintypes
                CF_UNICODETEXT = 13
                user32 = ctypes.windll.user32
                kernel32 = ctypes.windll.kernel32
                user32.OpenClipboard.argtypes = [wintypes.HWND]
                user32.OpenClipboard.restype = wintypes.BOOL
                user32.CloseClipboard.argtypes = []
                user32.EmptyClipboard.argtypes = []
                user32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
                user32.SetClipboardData.restype = wintypes.HANDLE
                kernel32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
                kernel32.GlobalAlloc.restype = wintypes.HGLOBAL
                kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
                kernel32.GlobalLock.restype = ctypes.c_void_p
                kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
                kernel32.GlobalFree.argtypes = [wintypes.HGLOBAL]
                if not user32.OpenClipboard(None):
                    return {"ok": False, "error": "clipboard busy"}
                try:
                    user32.EmptyClipboard()
                    raw = text.encode("utf-16-le") + b"\x00\x00"
                    h = kernel32.GlobalAlloc(0x0002, len(raw))  # GMEM_MOVEABLE
                    if not h:
                        return {"ok": False, "error": "clipboard allocation failed"}
                    p = kernel32.GlobalLock(h)
                    if not p:
                        kernel32.GlobalFree(h)
                        return {"ok": False, "error": "clipboard lock failed"}
                    ctypes.memmove(p, raw, len(raw))
                    kernel32.GlobalUnlock(h)
                    if not user32.SetClipboardData(CF_UNICODETEXT, h):
                        kernel32.GlobalFree(h)
                        return {"ok": False, "error": "clipboard set failed"}
                    return {"ok": True}
                finally:
                    user32.CloseClipboard()
            # fallback via tkinter only if available
            try:
                import tkinter as tk
                r = tk.Tk(); r.withdraw(); r.clipboard_clear(); r.clipboard_append(text); r.update(); r.destroy()
                return {"ok": True}
            except Exception:
                return {"ok": False, "error": "clipboard unavailable"}
        except Exception as exc:
            core.log_error("clipboard", exc)
            return {"ok": False, "error": str(exc)}

    def stop_speak(self):
        holder = getattr(self, "_tts_holder", None)
        if holder:
            holder["stopped"] = True
            if holder.get("p") and holder["p"].poll() is None:
                try:
                    holder["p"].kill()
                except Exception:
                    pass
        self._tts_holder = None
        self._emit("tts_stopped", {})
        return {"ok": True}


def create_api():
    core.setup_logging()
    core.setup_https()
    return KernelAPI()

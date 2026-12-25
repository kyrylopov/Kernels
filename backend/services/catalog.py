import json
import threading
from pathlib import Path
from backend.storage import appearance_store
from backend import core


class Catalog:
    def _load_catalog(self):
        """Load the model catalogue relative to this backend, never the VS Code cwd."""
        candidates = [self._catalog_path]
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
            if self.developer_settings.get("force_offline") is True:
                return None
            if not core.is_running():
                # If Ollama is installed but stopped, try its normal startup path
                # before calling the model list unavailable. If it is not installed,
                # an empty list is a real result and install buttons should remain usable.
                if not core.find_ollama():
                    return []
                if not core.start_ollama():
                    return None
            return sorted(core.installed_models())
        except Exception:
            # Unknown is different from an empty model list. Treating a network
            # timeout as "nothing installed" exposes destructive/redundant actions.
            return None

    @staticmethod
    def _model_key(model_id):
        """Normalize Ollama's implicit :latest tag for catalogue matching."""
        value = str(model_id or "").strip()
        if value.lower().endswith(":latest"):
            value = value[:-7]
        return value.casefold()

    def _all_models(self, installed=None):
        if installed is None:
            installed = self._installed()
        installed_by_key = {self._model_key(model_id): model_id for model_id in installed or []}
        known = {self._model_key(m["id"]): m for m in self.models}
        result = []
        for model in self.models:
            item = dict(model)
            installed_id = installed_by_key.get(self._model_key(item["id"]))
            item["installed"] = installed_id is not None
            if installed is None:
                item.update(installed=None, availability_error=True)
            if installed_id:
                item["installed_id"] = installed_id
            result.append(item)
        for model_id in installed or []:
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
        force_offline = self.developer_settings.get("force_offline") is True
        ollama_installed = bool(core.find_ollama()) and not force_offline
        if ollama_installed and not force_offline:
            threading.Thread(target=core.start_ollama, daemon=True).start()
        return {
            "app": {"name": "Kernel AI", "version": core.APP_VERSION},
            "developer_build": True,
            "developer_settings": dict(self.developer_settings),
            "settings": self.settings,
            "appearance": appearance_store.load(),
            # Chat history can contain many large image attachments. Load it after
            # the first frame so it cannot delay painting the main window.
            "chats": [],
            "history_error": self.chat_load_error,
            # Do not wait on Ollama's HTTP API while the window is booting.
            # Unknown (None) avoids claiming that models are missing before
            # Ollama finishes starting; the real list is loaded asynchronously.
            "models": [
                {**model, "installed": None if ollama_installed else False}
                for model in self.models
            ],
            "model_catalog": {
                "path": str(self._catalog_path),
                "count": len(self.models),
                "error": self.catalog_error
            },
            "ollama": {"installed": ollama_installed, "running": False},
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

    def refresh_models(self):
        """Re-read models.json and ask Ollama what is installed right now (the "Обновить" button)."""
        catalog = self._load_catalog()
        # If the file became unreadable, keep the list we already have instead of emptying the tab.
        if catalog or not self.models:
            self.models = catalog
        return {"ok": self.catalog_error is None, "error": self.catalog_error, "models": self._all_models()}

    def get_voice_status(self):
        return {"ready": self._voice_ready()}

    def get_connection_status(self):
        """Return fresh installed/running state; these can change while the UI is open."""
        if self.developer_settings.get("force_offline") is True:
            return {"installed": False, "running": False}
        running = bool(core.is_running())
        return {
            # A responding local server is usable even if its executable is not on PATH
            # and not in the default per-user installation directory.
            "installed": bool(core.find_ollama()) or running,
            "running": running
        }

    def get_chats(self):
        # The in-memory list is the source of truth. Re-reading the file here could silently
        # throw away changes (or empty the list if the file is briefly unreadable).
        with self._lock:
            return list(self.chats)

    def update_setting(self, key, value):
        allowed = {
            "theme", "keep_alive", "num_ctx_label", "creativity", "tts_voice", "tts_volume",
            "voice_quality", "voice_lang", "check_updates", "metrics", "monitoring",
            "sidebar_width", "sidebar_collapsed", "language", "mic_consent", "sidebar_labels"
        }
        validators = {
            "model": lambda v: isinstance(v, str) and len(v) <= 256,
            "context_mode": lambda v: v in ("auto", "manual", "max"),
            "num_ctx_label": lambda v: isinstance(v, str) and v in core.CTX_OPTIONS,
            "thinking_level": lambda v: v in core.THINKING_LEVELS,
            "show_thinking": lambda v: type(v) is bool,
            "num_predict": lambda v: type(v) is int and 256 <= v <= 65536,
            "system_prompt": lambda v: isinstance(v, str) and len(v) <= 16000,
            "last_workspace": lambda v: v in ("kernel_ai", "kernel_code"),
            "dictation_max_seconds": lambda v: type(v) is int and v in core.DICTATION_LIMITS,
            "mic_consent": lambda v: type(v) is bool,
        }
        if not isinstance(key, str) or (key in validators and not validators[key](value)):
            return {"ok": False, "error": "Недопустимое значение настройки"}
        if key not in allowed and key not in validators:
            return {"ok": False, "error": "Неизвестная настройка"}
        if key == "tts_volume" and (type(value) is not int or not 0 <= value <= 100):
            return {"ok": False, "error": "Громкость должна быть целым числом от 0 до 100."}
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

import json
import os
import sys
from backend import core


class Developer:
    def _load_developer_settings(self):
        values = dict(self.DEVELOPER_SETTING_DEFAULTS)
        try:
            with self._developer_settings_path.open("r", encoding="utf-8") as stream:
                saved = json.load(stream)
            if isinstance(saved, dict):
                for key in values:
                    if key in saved and self.DEVELOPER_SETTING_VALIDATORS[key](saved[key]):
                        values[key] = saved[key]
        except (OSError, ValueError):
            pass
        return values

    def update_developer_setting(self, key, value):
        validators = self.DEVELOPER_SETTING_VALIDATORS
        if key not in validators or not validators[key](value):
            return {"ok": False, "error": "Некорректное тестовое значение."}
        with self._lock:
            existed = key in self.developer_settings
            previous = self.developer_settings.get(key)
            self.developer_settings[key] = value
            tmp = str(self._developer_settings_path) + ".tmp"
            try:
                os.makedirs(self._developer_settings_path.parent, exist_ok=True)
                with open(tmp, "w", encoding="utf-8") as stream:
                    json.dump(self.developer_settings, stream, ensure_ascii=False, indent=2)
                    stream.flush()
                    os.fsync(stream.fileno())
                os.replace(tmp, self._developer_settings_path)
            except Exception as exc:
                if existed:
                    self.developer_settings[key] = previous
                else:
                    self.developer_settings.pop(key, None)
                try:
                    if os.path.exists(tmp):
                        os.remove(tmp)
                except OSError:
                    pass
                return {"ok": False, "error": str(exc)}
        return {"ok": True}

    def reset_developer_settings(self):
        with self._lock:
            previous = self.developer_settings
            self.developer_settings = dict(self.DEVELOPER_SETTING_DEFAULTS)
            tmp = str(self._developer_settings_path) + ".tmp"
            try:
                os.makedirs(self._developer_settings_path.parent, exist_ok=True)
                with open(tmp, "w", encoding="utf-8") as stream:
                    json.dump(self.developer_settings, stream, ensure_ascii=False, indent=2)
                    stream.flush()
                    os.fsync(stream.fileno())
                os.replace(tmp, self._developer_settings_path)
            except Exception as exc:
                self.developer_settings = previous
                try:
                    if os.path.exists(tmp):
                        os.remove(tmp)
                except OSError:
                    pass
                return {"ok": False, "error": str(exc)}
        return {"ok": True, "settings": dict(self.developer_settings)}

    def get_developer_diagnostics(self):
        status = self.get_connection_status()
        actual_running = bool(core.is_running())
        actual_status = {
            "installed": bool(core.find_ollama()) or actual_running,
            "running": actual_running,
        }
        try:
            installed = sorted(core.installed_models()) if actual_running else None
            model_error = None
        except Exception as exc:
            installed = None
            model_error = str(exc)
        with self._lock:
            chat_count = len(self.chats)
            active_tasks = len(self._tasks)
        return {
            "app_version": core.APP_VERSION,
            "python_version": sys.version.split()[0],
            "platform": sys.platform,
            "app_path": str(self._base_dir),
            "catalog_path": str(self._catalog_path),
            "catalog_count": len(self.models),
            "catalog_error": self.catalog_error,
            "history_error": self.chat_load_error,
            "chat_count": chat_count,
            "active_generations": active_tasks,
            "ollama": status,
            "ollama_actual": actual_status,
            "installed_models": installed,
            "installed_models_error": model_error,
            "developer_mode": dict(self.developer_settings),
        }

import json
import sys
import threading

from backend import core


class Window:
    def minimize_window(self):
        if self._window:
            self._window.minimize()

    def _sync_window_state(self):
        if not self._window or not self._window.events.loaded.is_set():
            return
        from backend.services.windows_frame import is_maximized
        maximized = is_maximized(self._window)
        if maximized != self._maximized:
            self._maximized = maximized
            self._emit("window_maximized", maximized)

    def toggle_maximize(self):
        if not self._window:
            return
        if sys.platform == "win32":
            from backend.services.windows_frame import is_maximized
            if is_maximized(self._window):
                self._window.restore()
            else:
                self._window.maximize()
            return is_maximized(self._window)
        if self._maximized:
            self._window.restore()
            self._maximized = False
        else:
            self._window.maximize()
            self._maximized = True
        return self._maximized

    def close_window(self):
        if self._window:
            self._close_approved_once = True
            self._window.destroy()

    def start_resize(self, edge):
        if not self._window or sys.platform != "win32":
            return False
        from backend.services.windows_frame import begin_resize
        return begin_resize(self._window, edge)

    def on_window_closing(self):
        """Ask the frontend before closing from Alt+F4 or the OS window controls."""
        if self._close_approved_once:
            self._close_approved_once = False
            return True
        if not self._window or not self._window.events.loaded.is_set():
            return True
        if self._close_confirmation_pending:
            return False
        self._close_confirmation_pending = True
        # FormClosing runs on the UI thread. Even with a promise callback,
        # evaluate_js waits for WebView2 to run the initial script on that thread.
        threading.Thread(target=self._request_window_close, daemon=True).start()
        return False

    def _request_window_close(self):
        try:
            if sys.platform == "win32":
                from backend.services.windows_frame import restore_if_minimized
                restore_if_minimized(self._window)
            self._window.evaluate_js(
                "Promise.resolve(window.confirmWindowClose?.() ?? true).catch(() => false)",
                callback=self._finish_window_close_confirmation
            )
        except Exception as exc:
            self._close_confirmation_pending = False
            core.log_error("подтверждение закрытия окна", exc)

    def _finish_window_close_confirmation(self, approved):
        try:
            if approved is True:
                self.close_window()
        finally:
            self._close_confirmation_pending = False

    def _emit(self, event, detail=None):
        if not self._window:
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
            self._window.evaluate_js(script)
        except Exception as exc:
            core.log_error("frontend event " + event, exc)

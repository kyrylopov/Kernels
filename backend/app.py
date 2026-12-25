from pathlib import Path
import subprocess
import sys
from backend.services.web_security import protect_window

# Resolve imports and resources relative to the project / packaged executable.
# In the single-file build PyInstaller extracts bundled resources to the
# _MEIPASS temp folder, so resources must be read from there, not from the
# folder containing the .exe the user copied somewhere on their own.
if getattr(sys, "frozen", False):
    BASE = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
else:
    BASE = Path(__file__).resolve().parents[1]


def _webview2_installed():
    """True when the Edge WebView2 Evergreen runtime is registered."""
    if sys.platform != "win32":
        return True
    try:
        import winreg
    except ImportError:
        return True
    client = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
    keys = (
        (winreg.HKEY_LOCAL_MACHINE,
         rf"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{client}"),
        (winreg.HKEY_LOCAL_MACHINE,
         rf"SOFTWARE\Microsoft\EdgeUpdate\Clients\{client}"),
        (winreg.HKEY_CURRENT_USER,
         rf"Software\Microsoft\EdgeUpdate\Clients\{client}"),
    )
    for hive, key in keys:
        try:
            with winreg.OpenKey(hive, key) as handle:
                version, _ = winreg.QueryValueEx(handle, "pv")
            if version and str(version) not in ("0.0.0.0", "0"):
                return True
        except OSError:
            continue
    return False


def ensure_webview2():
    """Install WebView2 silently when a clean Windows has no runtime yet.

    Windows 11 ships it, but a clean Windows 10 may not. The official
    Microsoft bootstrapper is bundled with the single-file build; any
    failure is ignored so a normal launch is never blocked.
    """
    try:
        if _webview2_installed():
            return
        setup = BASE / "MicrosoftEdgeWebview2Setup.exe"
        if not setup.is_file():
            return
        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        subprocess.run(
            [str(setup), "/silent", "/install"],
            creationflags=creationflags, timeout=600, check=False,
        )
    except Exception:
        pass


import webview
from backend import create_api

WEB_ROOT = BASE / "frontend" / "dist"
APP_ICON = BASE / "assets" / "icon.ico"
ensure_webview2()
webview.settings["ALLOW_FILE_URLS"] = False
api = create_api()
window = webview.create_window(
    "Kernel AI",
    (BASE / "frontend" / "dist" / "index.html").as_uri(),
    js_api=api,
    width=1280,
    height=820,
    min_size=(900, 600),
    background_color="#101116",
    frameless=True,
    easy_drag=False,
    shadow=True,
    resizable=True,
    text_select=True,
)
api._attach_window(window)
if sys.platform == "win32":
    from backend.services.windows_frame import install
    install(window, api)


def on_closed():
    api.close()


window.events.closed += on_closed
window.events.closing += api.on_window_closing

protect_window(window, api, WEB_ROOT)

try:
    webview.start(
        debug=False,
        private_mode=False,
        icon=str(APP_ICON) if APP_ICON.is_file() else None,
    )
except TypeError:
    webview.start(debug=False)  # compatibility with older pywebview versions

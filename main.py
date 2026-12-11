from pathlib import Path
import shutil
import sys
import urllib.parse


# Resolve bundled resources correctly in both PyInstaller modes.
# In one-file mode, PyInstaller extracts web/ and models.json into sys._MEIPASS.
# In one-folder mode, sys._MEIPASS points to the _internal directory.
if getattr(sys, "frozen", False):
    BASE = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent)).resolve()
else:
    BASE = Path(__file__).resolve().parent
if str(BASE) not in sys.path:
    sys.path.insert(0, str(BASE))

# The downloaded build runs this mode to replace the current executable.
if len(sys.argv) >= 4 and sys.argv[1] == "--apply-update":
    import core
    core.apply_update_mode(sys.argv[2], sys.argv[3])
    raise SystemExit(0)

# ---------- WebView2: проверка и автоустановка (Windows) ----------
# Без WebView2 pywebview откатывается на старый движок IE, и интерфейс ломается.
WEBVIEW2_GUID = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
WEBVIEW2_BOOTSTRAPPER = "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
WEBVIEW2_ERROR = ""


def _msg(title, text):
    try:
        import ctypes
        ctypes.windll.user32.MessageBoxW(0, text, title, 0x40)
    except Exception:
        print(text)


def webview2_installed():
    if sys.platform != "win32":
        return True
    import winreg
    sub = r"EdgeUpdate\Clients\\" + WEBVIEW2_GUID
    keys = [
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\\" + sub),
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\\" + sub),
        (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\\" + sub),
    ]
    for root, path in keys:
        try:
            with winreg.OpenKey(root, path) as k:
                ver, _ = winreg.QueryValueEx(k, "pv")
                if ver and ver != "0.0.0.0":
                    return True
        except OSError:
            continue
    return False


def ensure_webview2():
    """Если WebView2 нет, скачиваем официальный установщик Microsoft и ставим тихо."""
    global WEBVIEW2_ERROR
    if webview2_installed():
        return True
    import ssl
    import subprocess
    import tempfile
    import traceback
    import urllib.request
    import uuid

    log = Path(tempfile.gettempdir()) / "kernelai_webview2.log"

    def note(text):
        try:
            with open(log, "a", encoding="utf-8") as f:
                f.write(text + "\n")
        except Exception:
            pass

    _msg("Kernel AI", "Для интерфейса нужен Microsoft WebView2.\n"
                      "Сейчас он скачается и установится автоматически.\n"
                      "Это может занять 1-3 минуты, окно появится само.\n"
                      "Нажмите OK и подождите.")
    dst = Path(tempfile.gettempdir()) / f"KernelAI_WebView2Setup_{uuid.uuid4().hex[:8]}.exe"
    try:
        try:
            import certifi
            ctx = ssl.create_default_context(cafile=certifi.where())
        except Exception:
            ctx = ssl.create_default_context()
        note("download start")
        with urllib.request.urlopen(WEBVIEW2_BOOTSTRAPPER, context=ctx, timeout=60) as r, open(dst, "wb") as f:
            shutil.copyfileobj(r, f)
        size = dst.stat().st_size
        note(f"downloaded {size} bytes")
        if size < 500_000:
            WEBVIEW2_ERROR = f"Скачался слишком маленький файл ({size} байт). Возможно, нет доступа в интернет."
            return False
    except Exception as e:
        note("download failed: " + traceback.format_exc())
        WEBVIEW2_ERROR = f"Не удалось скачать установщик: {e}"
        return False
    try:
        res = subprocess.run([str(dst), "/silent", "/install"], timeout=900,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        note(f"installer exit code {res.returncode}")
        if res.returncode != 0:
            WEBVIEW2_ERROR = f"Установщик WebView2 завершился с кодом {res.returncode}."
    except Exception as e:
        note("install failed: " + traceback.format_exc())
        WEBVIEW2_ERROR = f"Не удалось запустить установщик: {e}"
    ok = webview2_installed()
    if not ok and not WEBVIEW2_ERROR:
        WEBVIEW2_ERROR = "Установщик отработал, но WebView2 в системе не появился."
    return ok


if sys.platform == "win32" and not ensure_webview2():
    _msg("Kernel AI",
         "Не удалось установить Microsoft WebView2.\n"
         + (WEBVIEW2_ERROR + "\n" if WEBVIEW2_ERROR else "") +
         "Проверьте интернет и установите вручную:\n"
         "https://go.microsoft.com/fwlink/p/?LinkId=2124703\n"
         "Лог: %TEMP%\\kernelai_webview2.log")
    raise SystemExit(1)


import webview
from backend import create_api

api = create_api()
window = webview.create_window(
    "Kernel AI",
    (BASE / "web" / "index.html").as_uri(),
    js_api=api,
    width=1280,
    height=820,
    min_size=(900, 600),
    background_color="#101116",
    # Frameless window with the custom title bar drawn by the web interface.
    frameless=True,
    easy_drag=False,
    shadow=True,
    resizable=True,
)
api.attach_window(window)


def on_closed():
    try:
        api.close()
    except Exception as exc:
        import core
        core.log_error("application shutdown", exc)


window.events.closing += api.on_window_closing
window.events.closed += on_closed

_mic_hooked = False
WEB_ROOT_URI = (BASE / "web").resolve().as_uri()


def _normal_file_path(uri):
    """Return a normalized local file path from a file: URI, or None."""
    try:
        parsed = urllib.parse.urlsplit(str(uri or ""))
        if parsed.scheme.lower() != "file" or parsed.netloc.lower() not in ("", "localhost"):
            return None
        path = urllib.parse.unquote(parsed.path).replace("\\", "/")
        # WebView2 emits file:///C:/... on Windows; Path on Windows understands
        # the drive-root form after the leading slash is removed.
        if sys.platform == "win32" and len(path) >= 3 and path[0] == "/" and path[2] == ":":
            path = path[1:]
        return Path(path).resolve()
    except Exception:
        return None


def _is_app_page(uri):
    candidate = _normal_file_path(uri)
    if candidate is None:
        return False
    try:
        root = (BASE / "web").resolve()
        return candidate == root or root in candidate.parents
    except Exception:
        return False


def _is_app_permission_request(origin, current_source):
    """Match WebView2's file:/// security origin to the app's actual local page."""
    origin = str(origin or "").strip().lower().rstrip("/")
    app_page_is_active = _is_app_page(current_source)
    origin_is_app_file = _is_app_page(origin) or origin == "file:"
    return app_page_is_active and origin_is_app_file


def _log_denied(kind, uri, reason):
    try:
        import core
        core.log_error("разрешение WebView2 отклонено", RuntimeError(f"{kind} / {uri!r}: {reason}"))
    except Exception:
        pass


def restrict_permissions():
    """Allow only the app's microphone request after explicit in-app consent."""
    global _mic_hooked
    if _mic_hooked:
        return
    try:
        from System import Action
        from Microsoft.Web.WebView2.Core import CoreWebView2PermissionKind, CoreWebView2PermissionState

        webview2 = window.native.browser.webview

        def on_permission(sender, args):
            def decide(state):
                args.State = state
                # Persist the host decision in the WebView2 profile so requesting the
                # microphone again in the same app does not reopen the browser prompt.
                try:
                    args.SavesInProfile = True
                except Exception:
                    pass
                # Mark the host event handled so another permission handler cannot
                # override the decision made above.
                try:
                    args.Handled = True
                except Exception:
                    pass

            try:
                if args.PermissionKind != CoreWebView2PermissionKind.Microphone:
                    decide(CoreWebView2PermissionState.Deny)
                    _log_denied(str(args.PermissionKind), args.Uri, "разрешение не требуется приложению")
                    return
                uri = args.Uri
                current_source = getattr(sender, "Source", None) or getattr(webview2, "Source", None)
                if not _is_app_permission_request(uri, current_source):
                    decide(CoreWebView2PermissionState.Deny)
                    _log_denied("microphone", uri,
                                f"источник запроса не совпадает со страницей Kernel AI: {current_source!r}")
                elif api.settings.get("mic_consent") is not True:
                    decide(CoreWebView2PermissionState.Deny)
                    _log_denied("microphone", uri, "нет согласия пользователя")
                else:
                    decide(CoreWebView2PermissionState.Allow)
            except Exception as exc:
                try:
                    decide(CoreWebView2PermissionState.Deny)
                except Exception:
                    pass
                try:
                    import core
                    core.log_error("обработка разрешения WebView2", exc)
                except Exception:
                    pass

        def attach():
            webview2.CoreWebView2.PermissionRequested += on_permission

        window.native.Invoke(Action(attach))
        _mic_hooked = True
    except Exception as exc:
        # Do not silently pretend that the permission guard was installed.
        try:
            import core
            core.log_error("установка ограничений разрешений WebView2", exc)
        except Exception:
            pass


window.events.loaded += restrict_permissions


def ensure_native_window_frame(*_args):
    """Give the frameless window the standard resize frame Windows expects.

    WS_THICKFRAME enables the system hit-testing (resize cursors on every edge
    and corner), native resizing and the Snap zones during a caption drag.
    The frame itself is invisible with the current DWM settings.
    """
    if sys.platform != "win32":
        return
    try:
        import ctypes
        user32 = ctypes.windll.user32
        hwnd = int(window.native.Handle.ToInt64())
        GWL_STYLE = -16
        style = user32.GetWindowLongW(hwnd, GWL_STYLE) & 0xFFFFFFFF
        wanted = style | 0x00040000 | 0x00010000 | 0x00020000  # THICKFRAME | MAXIMIZEBOX | MINIMIZEBOX
        if wanted != style:
            user32.SetWindowLongW(hwnd, GWL_STYLE, ctypes.c_long(wanted))
            user32.SetWindowPos(hwnd, None, 0, 0, 0, 0,
                                0x0020 | 0x0002 | 0x0001 | 0x0004)  # FRAMECHANGED | NOMOVE | NOSIZE | NOZORDER
    except Exception as exc:
        try:
            import core
            core.log_error("нативная рамка окна", exc)
        except Exception:
            pass


window.events.loaded += ensure_native_window_frame
window.events.maximized += ensure_native_window_frame
window.events.restored += ensure_native_window_frame


_GUI = "edgechromium" if sys.platform == "win32" else None
try:
    webview.start(debug=False, private_mode=False, gui=_GUI)
except TypeError:
    webview.start(debug=False, gui=_GUI)  # compatibility with older pywebview versions

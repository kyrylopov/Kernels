from pathlib import Path
import os
import sys
import threading
import urllib.parse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

# Resolve imports and resources relative to the project / packaged executable.
if getattr(sys, "frozen", False):
    BASE = Path(sys.executable).resolve().parent
else:
    BASE = Path(__file__).resolve().parent
if str(BASE) not in sys.path:
    sys.path.insert(0, str(BASE))

import webview
from backend import create_api
import core


def ensure_webview2():
    """If WebView2/Edge is missing, start a silent install in the background (non-blocking)."""
    if sys.platform != "win32":
        return
    candidates = [
        os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"),
                     "Microsoft", "EdgeWebView", "Application", "msedgewebview2.exe"),
        os.path.join(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"),
                     "Microsoft", "EdgeWebView", "Application", "msedgewebview2.exe"),
        os.path.join(os.environ.get("LOCALAPPDATA", ""),
                     "Microsoft", "EdgeWebView", "Application", "msedgewebview2.exe"),
        os.path.join(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)"),
                     "Microsoft", "Edge", "Application", "msedge.exe"),
        os.path.join(os.environ.get("ProgramFiles", r"C:\Program Files"),
                     "Microsoft", "Edge", "Application", "msedge.exe"),
    ]
    if any(os.path.isfile(p) for p in candidates):
        return

    def _install():
        try:
            import tempfile, urllib.request, subprocess
            core.setup_https()
            url = "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
            dest = os.path.join(tempfile.gettempdir(), "MicrosoftEdgeWebview2Setup.exe")
            urllib.request.urlretrieve(url, dest)
            subprocess.run([dest, "/silent", "/install"], check=False,
                           creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
        except Exception as exc:
            try:
                core.log_error("webview2 install", exc)
            except Exception:
                pass

    threading.Thread(target=_install, daemon=True).start()


class _QuietHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, directory=None, **kwargs):
        super().__init__(*args, directory=directory, **kwargs)

    def log_message(self, format, *args):
        return


def start_ui_server(web_dir: Path):
    """Serve UI over http://127.0.0.1 to avoid file:// + Cyrillic path issues."""
    handler = lambda *a, **k: _QuietHandler(*a, directory=str(web_dir), **k)
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{port}/index.html", server


ensure_webview2()
api = create_api()
ui_url, _ui_server = start_ui_server(BASE / "web")

window = webview.create_window(
    "Kernel AI",
    ui_url,
    js_api=api,
    width=1280,
    height=820,
    min_size=(900, 600),
    background_color="#101116",
    # Native frame so Windows Snap (drag to top edge) works
    frameless=False,
    easy_drag=False,
    shadow=True,
    resizable=True,
)
api.attach_window(window)


def on_closed():
    api.close()


window.events.closed += on_closed
window.events.closing += api.on_window_closing

_mic_hooked = False
_navigation_hooked = False


def _log_denied(kind, uri, reason):
    try:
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

        webview2 = window.native.webview

        def on_permission(sender, args):
            try:
                if args.PermissionKind != CoreWebView2PermissionKind.Microphone:
                    args.State = CoreWebView2PermissionState.Deny
                    _log_denied(str(args.PermissionKind), args.Uri, "разрешение не требуется приложению")
                    return
                uri = args.Uri or ""
                if not (uri.startswith("http://127.0.0.1:") or uri.startswith("http://localhost:")):
                    args.State = CoreWebView2PermissionState.Deny
                    _log_denied("microphone", uri, "запрос не от локальной страницы приложения")
                elif api.settings.get("mic_consent") is not True:
                    args.State = CoreWebView2PermissionState.Deny
                    _log_denied("microphone", uri, "нет согласия пользователя")
                else:
                    args.State = CoreWebView2PermissionState.Allow
            except Exception as exc:
                try:
                    args.State = CoreWebView2PermissionState.Deny
                except Exception:
                    pass
                try:
                    core.log_error("обработка разрешения WebView2", exc)
                except Exception:
                    pass

        def attach():
            webview2.CoreWebView2.PermissionRequested += on_permission

        window.native.Invoke(Action(attach))
        _mic_hooked = True
    except Exception as exc:
        try:
            core.log_error("установка ограничений разрешений WebView2", exc)
        except Exception:
            pass


def restrict_navigation():
    """Keep the privileged JavaScript bridge on the local UI server only."""
    global _navigation_hooked
    if _navigation_hooked:
        return
    try:
        from System import Action
        webview2 = window.native.webview

        def on_navigation(sender, args):
            try:
                uri = args.Uri or ""
                if not (uri.startswith("http://127.0.0.1:") or uri.startswith("http://localhost:")):
                    args.Cancel = True
                    _log_denied("navigation", uri, "переход за пределы локальной страницы запрещён")
            except Exception as exc:
                try:
                    args.Cancel = True
                except Exception:
                    pass
                _log_denied("navigation", getattr(args, "Uri", "?"), str(exc))

        def attach():
            webview2.CoreWebView2.NavigationStarting += on_navigation

        window.native.Invoke(Action(attach))
        _navigation_hooked = True
    except Exception as exc:
        try:
            core.log_error("установка ограничений навигации WebView2", exc)
        except Exception:
            pass
        try:
            window.destroy()
        except Exception:
            pass


window.events.loaded += restrict_permissions
window.events.loaded += restrict_navigation

try:
    webview.start(gui="edgechromium", debug=False, private_mode=False)
except TypeError:
    try:
        webview.start(gui="edgechromium", debug=False)
    except TypeError:
        webview.start(debug=False)

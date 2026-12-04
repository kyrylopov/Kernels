from pathlib import Path
import functools
import shutil
import socket
import sys
import threading
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler


def app_base() -> Path:
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS)
    return Path(__file__).resolve().parent


BASE = app_base()
if str(BASE) not in sys.path:
    sys.path.insert(0, str(BASE))
if getattr(sys, "frozen", False):
    exe_dir = Path(sys.executable).resolve().parent
    if str(exe_dir) not in sys.path:
        sys.path.insert(0, str(exe_dir))


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        return


def prepare_ui_dir() -> Path:
    """
    Копируем web/ в ASCII-путь без кириллицы (WebView2 + file:// с Unicode часто ломается).
    Вшиваем CSS/JS в index, чтобы не зависеть от относительных путей.
    """
    src = BASE / "web"
    for name in ("index.html", "styles.css", "app.js"):
        if not (src / name).is_file():
            raise SystemExit(f"Нет файла: {src / name}")

    # Только латиница в пути
    if getattr(sys, "frozen", False):
        root = Path(sys.executable).resolve().parent / "_ui"
    else:
        root = Path(r"C:\ProgramData\KernelAI\ui") if sys.platform == "win32" else Path("/tmp/kernelai_ui")
    root.mkdir(parents=True, exist_ok=True)

    html = (src / "index.html").read_text(encoding="utf-8")
    css = (src / "styles.css").read_text(encoding="utf-8")
    js = (src / "app.js").read_text(encoding="utf-8")

    style_tag = f"<style>\n{css}\n</style>"
    if '<link rel="stylesheet" href="styles.css">' in html:
        html = html.replace('<link rel="stylesheet" href="styles.css">', style_tag, 1)
    else:
        html = html.replace("</head>", style_tag + "\n</head>", 1)

    boot = r"""
<script>
(function(){
  function tryBoot(){
    if(window.__kernelBooted) return;
    if(typeof boot==='function'){ window.__kernelBooted=true; boot(); }
  }
  window.addEventListener('pywebviewready', tryBoot);
  if(window.pywebview && window.pywebview.api) tryBoot();
  [200,800,2000,5000].forEach(function(ms){ setTimeout(tryBoot, ms); });
  // диагностика в красном бейдже
  function probe(){
    var el=document.getElementById('layoutProbe');
    if(!el) return;
    var w=window.innerWidth, h=window.innerHeight;
    var api=!!(window.pywebview && window.pywebview.api);
    el.textContent='W:'+w+' H:'+h+' API:'+(api?'yes':'no');
    el.style.background=api?'#2f9e6b':'#d94350';
  }
  probe();
  setInterval(probe, 1000);
})();
</script>
"""
    script_tag = f"<script>\n{js}\n</script>\n{boot}"
    if '<script src="app.js"></script>' in html:
        html = html.replace('<script src="app.js"></script>', script_tag, 1)
    else:
        html = html.replace("</body>", script_tag + "\n</body>", 1)

    index = root / "index.html"
    index.write_text(html, encoding="utf-8")
    # copy other assets just in case
    for name in ("styles.css", "app.js"):
        shutil.copy2(src / name, root / name)
    return root


def start_server(directory: Path):
    port = free_port()
    handler = functools.partial(QuietHandler, directory=str(directory))
    server = ThreadingHTTPServer(("127.0.0.1", port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return f"http://127.0.0.1:{port}/index.html", server


# ---------- WebView2: проверка и автоустановка (Windows) ----------
WEBVIEW2_GUID = "{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"
WEBVIEW2_BOOTSTRAPPER = "https://go.microsoft.com/fwlink/p/?LinkId=2124703"


def _msg(title: str, text: str) -> None:
    try:
        import ctypes
        ctypes.windll.user32.MessageBoxW(0, text, title, 0x40)
    except Exception:
        print(text)


def webview2_installed() -> bool:
    if sys.platform != "win32":
        return True
    import winreg
    keys = [
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\\" + WEBVIEW2_GUID),
        (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\EdgeUpdate\Clients\\" + WEBVIEW2_GUID),
        (winreg.HKEY_CURRENT_USER, r"Software\Microsoft\EdgeUpdate\Clients\\" + WEBVIEW2_GUID),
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


WEBVIEW2_ERROR = ""


def ensure_webview2() -> bool:
    """Если WebView2 нет — скачиваем официальный установщик Microsoft и ставим тихо."""
    global WEBVIEW2_ERROR
    if webview2_installed():
        return True
    import ssl
    import subprocess
    import tempfile
    import traceback
    import urllib.request

    log = Path(tempfile.gettempdir()) / "kernelai_webview2.log"

    def note(text: str) -> None:
        try:
            with open(log, "a", encoding="utf-8") as f:
                f.write(text + "\n")
        except Exception:
            pass

    _msg("Kernel AI", "Для интерфейса нужен Microsoft WebView2.\n"
                      "Сейчас он скачается и установится автоматически.\n"
                      "Это может занять 1-3 минуты, окно появится само.\n"
                      "Нажмите OK и подождите.")
    import uuid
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
ui_dir = prepare_ui_dir()
ui_url, ui_server = start_server(ui_dir)

window = webview.create_window(
    "Kernel AI",
    url=ui_url,
    js_api=api,
    width=1440,
    height=900,
    min_size=(960, 640),
    background_color="#101116",
    frameless=False,
    easy_drag=False,
    shadow=True,
    resizable=True,
    text_select=True,
)
api.attach_window(window)


def on_closed():
    try:
        ui_server.shutdown()
    except Exception:
        pass
    api.close()


window.events.closed += on_closed
webview.start(debug=False, private_mode=False, gui="edgechromium" if sys.platform == "win32" else None)

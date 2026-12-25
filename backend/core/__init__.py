"""Kernel AI shared core helpers extracted from the original app.py.
UI-specific CustomTkinter code is intentionally excluded.
"""
import json
import logging
import logging.handlers
import os
import platform
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import urllib.parse
import traceback
import uuid


try:
    import psutil
except ImportError:
    psutil = None


def setup_https():
    """На «чистой» Windows системных сертификатов может не хватать, из-за чего скачивание
    по HTTPS падает с CERTIFICATE_VERIFY_FAILED. Берём проверенный набор сертификатов из certifi."""
    try:
        import ssl
        import certifi
        ctx = ssl.create_default_context(cafile=certifi.where())
        opener = urllib.request.build_opener(urllib.request.HTTPSHandler(context=ctx))
        urllib.request.install_opener(opener)
    except Exception:
        pass

class _NoOllamaRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        raise urllib.error.HTTPError(req.full_url, code, "Ollama redirect blocked", headers, fp)


OLLAMA_URL = "http://127.0.0.1:11434"
OLLAMA_PORT = 11434
OLLAMA_LOCAL_HOSTS = {"127.0.0.1", "::1", "localhost"}


def validate_ollama_url(url):
    """Allow only the local Ollama endpoint: HTTP on loopback, port 11434, no path."""
    parsed = urllib.parse.urlsplit(str(url or "").strip())
    if parsed.scheme.lower() != "http":
        raise RuntimeError("подключение к Ollama разрешено только по HTTP к локальному адресу")
    if parsed.username or parsed.password:
        raise RuntimeError("адрес Ollama не должен содержать учётные данные")
    host = (parsed.hostname or "").lower()
    if host not in OLLAMA_LOCAL_HOSTS:
        raise RuntimeError("подключение к Ollama разрешено только к 127.0.0.1, [::1] или localhost")
    try:
        port = parsed.port
    except ValueError as exc:
        raise RuntimeError("некорректный порт Ollama") from exc
    if port != OLLAMA_PORT:
        raise RuntimeError(f"подключение к Ollama разрешено только на порт {OLLAMA_PORT}")
    if parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        raise RuntimeError("базовый адрес Ollama не должен содержать путь, параметры или фрагмент")
    return url


def ollama_request(path, data=None, method=None, timeout=10, headers=None):
    """Local Ollama call via loopback, never through the system proxy."""
    validate_ollama_url(OLLAMA_URL)
    path = str(path or "")
    if not path.startswith("/api/") or any(ch in path for ch in "\r\n"):
        raise RuntimeError("недопустимый путь API Ollama")
    url = OLLAMA_URL.rstrip("/") + path
    hdrs = {"Content-Type": "application/json"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    # Bypass system proxy for loopback
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _NoOllamaRedirect())
    return opener.open(req, timeout=timeout)

OLLAMA_INSTALLER_URL = "https://ollama.com/download/OllamaSetup.exe"
OLLAMA_SITE = "https://ollama.com/download"
# Official standalone Windows CLI: only ollama.exe + GPU libraries, no tray app,
# noStart Menu shortcut and no pop-up windows.
OLLAMA_RELEASES_API = "https://api.github.com/repos/ollama/ollama/releases/latest"
OLLAMA_STANDALONE_ASSET = "ollama-windows-amd64.zip"
OLLAMA_CHECKSUM_ASSET = "sha256sum.txt"
OLLAMA_STANDALONE_MAX_BYTES = 4 * 2**30
OLLAMA_EXTRACT_MAX_BYTES = 8 * 2**30
OLLAMA_TRAY_EXE = "ollama app.exe"
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
DETACHED = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
_OLLAMA_START_LOCK = threading.RLock()
_OLLAMA_PROCESS = None
_CHAT_LOAD_FAILED = False
DOWNLOAD_TIMEOUT_SECONDS = 3600
PROGRESS_INTERVAL = 0.1  # Seconds between intermediate WebView updates.
MAX_DOWNLOAD_BYTES = 5 * 2**30
MAX_ARCHIVE_BYTES = 512 * 2**20
MAX_CHAT_FILE_BYTES = 768 * 2**20
HOME = os.path.expanduser("~")   # рабочая папка для внешних программ (не временная папка .exe)
APP_VERSION = "2.0.16"
# Адрес latest.json на GitHub (raw). Программа сверяет version с APP_VERSION.
UPDATE_MANIFEST_URL = "https://raw.githubusercontent.com/kyrylopov/Kernels/main/latest.json"

PROJECT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))


def app_dir():
    """Папка с ресурсами: внутри .exe это временная папка PyInstaller."""
    return getattr(sys, "_MEIPASS", PROJECT_DIR)


def models_file():
    """Если рядом с .exe лежит свой models.json, берём его (можно менять список без пересборки)."""
    base = os.path.dirname(sys.executable) if getattr(sys, "frozen", False) \
        else PROJECT_DIR
    custom = os.path.join(base, "models.json")
    return custom if os.path.exists(custom) else os.path.join(app_dir(), "models.json")


def data_dir():
    base = os.environ.get("APPDATA") or app_dir()
    # Keep developer chats, settings, logs, downloads, and local assets separate
    # from the user build so testing cannot modify its application data.
    folder = os.path.join(base, "AIModelStore-Developer")
    os.makedirs(folder, exist_ok=True)
    return folder


def settings_path():
    return os.path.join(data_dir(), "settings.json")


def chats_path():
    return os.path.join(data_dir(), "chats.json")


def load_settings():
    try:
        with open(settings_path(), encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def save_settings(data):
    """Persist settings atomically and report whether the write succeeded."""
    path = settings_path()
    tmp = path + ".tmp"
    try:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
        return True
    except Exception as exc:
        log_error("save settings", exc)
        try:
            if os.path.exists(tmp):
                os.remove(tmp)
        except OSError:
            pass
        return False


def load_chats():
    global _CHAT_LOAD_FAILED
    path = chats_path()
    _CHAT_LOAD_FAILED = False
    try:
        if os.path.getsize(path) > MAX_CHAT_FILE_BYTES:
            raise ValueError("файл истории превышает безопасный лимит размера")
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, list) or any(not isinstance(chat, dict) for chat in data):
            raise ValueError("неверная структура файла истории")
        for chat in data:
            if not isinstance(chat.get("id"), str):
                raise ValueError("у чата отсутствует корректный идентификатор")
            if not isinstance(chat.get("title", "Чат"), str):
                raise ValueError("у чата некорректное название")
            chat.setdefault("title", "Чат")
            messages = chat.get("messages", [])
            if not isinstance(messages, list):
                raise ValueError("список сообщений чата повреждён")
            for message in messages:
                if (not isinstance(message, dict) or message.get("role") not in ("user", "assistant")
                        or not isinstance(message.get("content", ""), str)):
                    raise ValueError("найдено некорректное сообщение в истории")
                images = message.get("images", [])
                files = message.get("files", [])
                if (not isinstance(images, list) or any(not isinstance(image, str) for image in images)
                        or not isinstance(files, list)
                        or any(not isinstance(item, dict) or not isinstance(item.get("content", ""), str)
                               for item in files)):
                    raise ValueError("найдено некорректное вложение в истории")
        return data
    except FileNotFoundError:
        return []
    except Exception as exc:
        # Keep the original file intact and refuse future writes rather than replacing
        # an unreadable history with an empty list.
        _CHAT_LOAD_FAILED = True
        log_error("load chat history", exc)
        return []


def save_chats(chats):
    """Persist conversations atomically and report failures instead of hiding them."""
    if _CHAT_LOAD_FAILED:
        log_error("save chat history", RuntimeError("история не загружена; запись заблокирована во избежание потери данных"))
        return False
    tmp = chats_path() + ".tmp"
    try:
        os.makedirs(os.path.dirname(chats_path()), exist_ok=True)
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(chats, f, ensure_ascii=False, indent=2)
            f.flush()
            os.fsync(f.fileno())
        if os.path.getsize(tmp) > MAX_CHAT_FILE_BYTES:
            raise ValueError(
                f"история превысит безопасный предел {MAX_CHAT_FILE_BYTES // 2**20} МБ"
            )
        os.replace(tmp, chats_path())
        return True
    except Exception as exc:
        log_error("save chat history", exc)
        try:
            if os.path.exists(tmp):
                os.remove(tmp)
        except OSError:
            pass
        return False


# ---------- работа с Ollama ----------

# ---------- голосовой ввод (whisper.cpp, работает офлайн) ----------
WHISPER_QUALITY = {
    "Точнее (small, около 470 МБ)": ("small", 487_601_967),
    "Быстрее (base, около 140 МБ)": ("base", 147_951_465),
}
DICTATION_LIMITS = (120, 300, 600, 900)
DICTATION_DEFAULT_SECONDS = 900


def normalize_dictation_limit(value):
    try:
        seconds = int(value)
    except (TypeError, ValueError):
        return DICTATION_DEFAULT_SECONDS
    return seconds if seconds in DICTATION_LIMITS else DICTATION_DEFAULT_SECONDS


WHISPER_LANG = {"Русский": "ru", "English": "en", "Авто": "auto"}
WHISPER_DEFAULT_QUALITY = "Точнее (small, около 470 МБ)"
# С октября 2026 «последний» релиз whisper.cpp не содержит готовых программ: сборки выкладываются
# отдельными предварительными релизами (b5454 и т.п.), поэтому ищем среди нескольких последних релизов.
GITHUB_RELEASES_API = "https://api.github.com/repos/ggml-org/whisper.cpp/releases?per_page=30"
WHISPER_ASSET_NAMES = ("whisper-bin-x64.zip", "whisper-bin-win-cpu-x64.zip")
WHISPER_FALLBACK_URL = "https://github.com/ggml-org/whisper.cpp/releases/download/b5454/whisper-bin-x64.zip"
WHISPER_ENGINE_SHA256 = "6ba69e3482d7826214f90a6a9c84ca07782aec1e1d0c6a7c30c994fd5d816ccb"
WHISPER_MODEL_URLS = [
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-{size}.bin",
    "https://huggingface.co/ggml-org/whisper.cpp/resolve/main/ggml-{size}.bin",
]


def whisper_dir():
    """Папку выбираем с латинским путём: whisper.cpp плохо работает с русскими буквами в пути."""
    candidates = [os.path.join(os.environ.get("ProgramData", r"C:\ProgramData"), "AIModelStore", "whisper"),
                  os.path.join(os.environ.get("PUBLIC", r"C:\Users\Public"), "AIModelStore", "whisper")]
    for path in candidates:
        try:
            os.makedirs(path, exist_ok=True)
            probe = os.path.join(path, ".test")
            with open(probe, "w") as f:
                f.write("1")
            os.remove(probe)
            return path
        except Exception:
            continue
    path = os.path.join(data_dir(), "whisper")
    os.makedirs(path, exist_ok=True)
    return path


def find_whisper_exe():
    base = os.path.join(whisper_dir(), "bin")
    for root, _, files in os.walk(base):
        for name in ("whisper-cli.exe", "main.exe"):
            if name in files:
                return os.path.join(root, name)
    return None


def whisper_model_path(size):
    return os.path.join(whisper_dir(), f"ggml-{size}.bin")


def whisper_model_ready(size):
    path = whisper_model_path(size)
    return os.path.exists(path) and os.path.getsize(path) > 50 * 2**20


class SpeedMeter:
    """Average transfer speed over the last few seconds of progress samples."""

    def __init__(self, window=6.0):
        self.window = window
        self.samples = []

    def update(self, done, now=None):
        """Record bytes received; return bytes per second or None while warming up."""
        now = time.monotonic() if now is None else now
        self.samples.append((now, done))
        cutoff = now - self.window
        if self.samples[0][0] < cutoff:
            self.samples = [s for s in self.samples if s[0] >= cutoff]
        first, last = self.samples[0], self.samples[-1]
        span = last[0] - first[0]
        if span < 1.0 or last[1] <= first[1]:
            return None
        return (last[1] - first[1]) / span


def download_to(url, path, progress=None, max_bytes=MAX_DOWNLOAD_BYTES, timeout=DOWNLOAD_TIMEOUT_SECONDS):
    """Скачивание с запасным вариантом через curl (как при установке Ollama)."""
    import urllib.parse
    parsed = urllib.parse.urlsplit(str(url))
    if parsed.scheme != "https" or not parsed.hostname:
        raise RuntimeError("разрешены только HTTPS-ссылки на скачивание")
    tmp = path + ".part"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "KernelAI"})
        with urllib.request.urlopen(req, timeout=min(timeout, 60)) as response, open(tmp, "wb") as out:
            if urllib.parse.urlsplit(response.geturl()).scheme != "https":
                raise RuntimeError("переход на небезопасную HTTP-ссылку запрещён")
            declared = response.headers.get("Content-Length")
            if declared and int(declared) > max_bytes:
                raise RuntimeError("загружаемый файл превышает допустимый размер")
            received = 0
            total = int(declared) if declared and declared.isdigit() else 0
            next_update = 0.0
            reported = 0
            deadline = time.monotonic() + timeout
            while True:
                now = time.monotonic()
                if now > deadline:
                    raise TimeoutError("загрузка превысила допустимое время")
                block = response.read(1024 * 1024)
                if not block:
                    break
                received += len(block)
                if received > max_bytes:
                    raise RuntimeError("загружаемый файл превышает допустимый размер")
                out.write(block)
                if progress and now >= next_update:
                    progress(received, total)
                    reported = received
                    next_update = now + PROGRESS_INTERVAL
            if progress and reported != received:
                progress(received, total)
            out.flush()
            os.fsync(out.fileno())
    except Exception as first_error:
        curl = shutil.which("curl.exe") or shutil.which("curl")
        if not curl:
            try:
                os.remove(tmp)
            except OSError:
                pass
            raise first_error
        if os.path.exists(tmp):
            os.remove(tmp)
        try:
            r = subprocess.run([curl, "-L", "--proto", "=https", "--proto-redir", "=https",
                                "--fail", "--retry", "3", "--connect-timeout", "20",
                                "--max-time", str(timeout), "--max-filesize", str(max_bytes),
                                "-s", "-o", tmp, url], creationflags=NO_WINDOW, cwd=HOME,
                               timeout=timeout + 30)
            if r.returncode != 0:
                if r.returncode == 63:
                    raise RuntimeError(
                        f"загружаемый файл больше безопасного предела {max_bytes / 2**30:g} ГБ"
                    )
                raise RuntimeError(f"не удалось скачать файл (curl, код {r.returncode})")
            if os.path.getsize(tmp) > max_bytes:
                raise RuntimeError("загружаемый файл превышает допустимый размер")
        except Exception:
            try:
                os.remove(tmp)
            except OSError:
                pass
            raise
    os.replace(tmp, path)


def safe_extract_zip(archive, destination, max_bytes=MAX_ARCHIVE_BYTES, max_files=2000):
    """Validate archive paths, file types and expanded size before extracting."""
    import stat
    import zipfile
    total = 0
    with zipfile.ZipFile(archive) as z:
        infos = z.infolist()
        if len(infos) > max_files:
            raise RuntimeError("в архиве слишком много файлов")
        for info in infos:
            name = info.filename.replace("\\", "/")
            normalized_name = name[:-1] if name.endswith("/") else name
            parts = normalized_name.split("/")
            mode = info.external_attr >> 16
            file_type = stat.S_IFMT(mode)
            if (not normalized_name or name.startswith("/") or ":" in name
                    or any(ord(char) < 32 for char in name)
                    or any(part in ("", ".", "..") for part in parts)
                    or stat.S_ISLNK(mode)
                    or file_type not in (0, stat.S_IFREG, stat.S_IFDIR)):
                raise RuntimeError("в архиве найден небезопасный путь или тип файла")
            total += info.file_size
            if total > max_bytes:
                raise RuntimeError("распакованный архив превышает допустимый размер")
            if info.file_size and (not info.compress_size or info.file_size > info.compress_size * 250):
                raise RuntimeError("в архиве найден подозрительный коэффициент сжатия")
        z.extractall(destination)


def verify_sha256(path, expected):
    expected = str(expected or "").strip().lower()
    if not re.fullmatch(r"[0-9a-f]{64}", expected):
        raise RuntimeError("не задана корректная контрольная сумма SHA-256")
    digest = __import__("hashlib").sha256()
    with open(path, "rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    if digest.hexdigest() != expected:
        try:
            os.remove(path)
        except OSError:
            pass
        raise RuntimeError("загруженный файл повреждён или не совпала контрольная сумма SHA-256")


def download_first(urls, path, progress=None, max_bytes=MAX_DOWNLOAD_BYTES):
    """Пробуем адреса по очереди, пока один не сработает."""
    errors = []
    for url in urls:
        try:
            download_to(url, path, progress, max_bytes=max_bytes)
            return
        except Exception as e:
            errors.append(str(e))
    raise RuntimeError("; ".join(errors[-2:]) or "не удалось скачать файл")


def whisper_engine_urls():
    urls = []
    try:
        req = urllib.request.Request(GITHUB_RELEASES_API, headers={"User-Agent": "KernelAI"})
        with urllib.request.urlopen(req, timeout=15) as r:
            releases = json.load(r)
        for rel in releases:                     # от новых к старым, включая предварительные
            for asset in rel.get("assets", []):
                if asset.get("name", "").lower() in WHISPER_ASSET_NAMES:
                    urls.append(asset["browser_download_url"])
            if urls:
                break
    except Exception:
        pass
    urls.append(WHISPER_FALLBACK_URL)
    return urls


def install_whisper_engine(progress=None):
    zpath = os.path.join(whisper_dir(), "engine.zip")
    download_first([WHISPER_FALLBACK_URL], zpath, progress, max_bytes=512 * 2**20)
    verify_sha256(zpath, WHISPER_ENGINE_SHA256)
    bin_dir = os.path.join(whisper_dir(), "bin")
    staging = bin_dir + ".staging-" + uuid.uuid4().hex
    os.makedirs(staging, exist_ok=True)
    try:
        safe_extract_zip(zpath, staging)
        if not any(os.path.isfile(os.path.join(root, name))
                   for root, _, files in os.walk(staging)
                   for name in files if name in ("whisper-cli.exe", "main.exe")):
            raise RuntimeError("в загруженном архиве нет программы распознавания")
        shutil.rmtree(bin_dir, ignore_errors=True)
        os.replace(staging, bin_dir)
        os.remove(zpath)
    except Exception:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    if not find_whisper_exe():
        raise RuntimeError("в загруженном архиве нет программы распознавания")


def ensure_whisper_model(size, progress=None):
    if whisper_model_ready(size):
        return
    download_first([u.format(size=size) for u in WHISPER_MODEL_URLS], whisper_model_path(size), progress,
                   max_bytes=1024 * 2**20)
    if not whisper_model_ready(size):
        raise RuntimeError("файл модели распознавания скачался не полностью")


def clean_transcript(text):
    text = re.sub(r"\[[^\]]*\]|\([^)]*\)", " ", text)     # [BLANK_AUDIO], (музыка) и т.п.
    return " ".join(text.split())


VC_REDIST_URL = "https://aka.ms/vs/17/release/vc_redist.x64.exe"
# STATUS_DLL_NOT_FOUND — типичный код, когда не хватает VCRUNTIME140.dll и т.п.
_VC_MISSING_CODES = {3221225781, -1073741515, 0xC0000135}


def vc_redist_marker():
    return os.path.join(data_dir(), "vc_redist_ok.txt")


def vc_redist_installed_hint():
    """Грубая проверка: есть ли типичные DLL Visual C++ в System32."""
    sys_root = os.environ.get("SystemRoot", r"C:\Windows")
    candidates = [
        os.path.join(sys_root, "System32", "VCRUNTIME140.dll"),
        os.path.join(sys_root, "System32", "MSVCP140.dll"),
        os.path.join(sys_root, "System32", "VCRUNTIME140_1.dll"),
    ]
    return all(os.path.exists(p) for p in candidates[:2])


# ---------- чтение вложений: текст, код, Word, PDF ----------
_ATT_CACHE = {}
MAX_ATTACH_CHARS = 200_000
MAX_ATTACH_CACHE_ITEMS = 16


DOCX_MAX_ENTRIES = 10_000
DOCX_MAX_UNCOMPRESSED = 64 * 2**20
DOCX_MAX_DOCUMENT_XML = 16 * 2**20
PDF_MAX_PAGES = 100
PDF_MAX_BYTES = 64 * 2**20


def read_attachment_text(path):
    """Extract bounded text from an attachment and keep only a small bounded cache."""
    try:
        stamp = os.path.getmtime(path)
    except OSError:
        stamp = 0
    cached = _ATT_CACHE.get(path)
    if cached and cached[0] == stamp:
        # Refresh insertion order so frequently used entries survive eviction.
        _ATT_CACHE.pop(path, None)
        _ATT_CACHE[path] = cached
        return cached[1]

    ext = os.path.splitext(path)[1].lower()
    if ext == ".docx":
        import html
        import zipfile
        try:
            with zipfile.ZipFile(path) as z:
                infos = z.infolist()
                if len(infos) > DOCX_MAX_ENTRIES:
                    raise RuntimeError("Документ Word содержит слишком много элементов.")
                if sum(item.file_size for item in infos) > DOCX_MAX_UNCOMPRESSED:
                    raise RuntimeError("Распакованный документ Word слишком велик.")
                try:
                    info = z.getinfo("word/document.xml")
                except KeyError as exc:
                    raise RuntimeError("В документе Word нет основного содержимого.") from exc
                if info.file_size > DOCX_MAX_DOCUMENT_XML:
                    raise RuntimeError("Документ Word слишком велик для безопасного извлечения текста.")
                if info.file_size and (not info.compress_size or info.file_size > info.compress_size * 250):
                    raise RuntimeError("Документ Word выглядит как архив с подозрительным сжатием.")
                xml = z.read("word/document.xml").decode("utf-8", errors="replace")
        except zipfile.BadZipFile as exc:
            raise RuntimeError("Документ Word повреждён.") from exc
        xml = re.sub(r"</w:p>", "\n", xml)
        xml = re.sub(r"<w:tab\s*/>", "\t", xml)
        xml = re.sub(r"<w:br[^>]*/>", "\n", xml)
        text = html.unescape(re.sub(r"<[^>]+>", "", xml))
    elif ext == ".pdf":
        try:
            from pypdf import PdfReader
        except ImportError:
            raise RuntimeError("для чтения PDF не хватает библиотеки pypdf (python -m pip install pypdf)")
        try:
            if os.path.getsize(path) > PDF_MAX_BYTES:
                raise RuntimeError("PDF слишком большой для безопасной обработки.")
        except OSError as exc:
            raise RuntimeError("Не удалось прочитать PDF.") from exc
        try:
            reader = PdfReader(path)
            page_count = len(reader.pages)
        except Exception as exc:
            raise RuntimeError("Не удалось прочитать PDF: файл повреждён или защищён.") from exc
        if page_count > PDF_MAX_PAGES:
            raise RuntimeError(f"В PDF слишком много страниц (максимум {PDF_MAX_PAGES}).")
        chunks = []
        used = 0
        try:
            for page in reader.pages:
                remaining = MAX_ATTACH_CHARS - used
                fragments = []
                page_chars = [0]

                class _PageTextLimit(Exception):
                    pass

                def collect(fragment, *args):
                    if not fragment:
                        return
                    take = min(len(fragment), max(0, remaining - page_chars[0]))
                    if take:
                        fragments.append(fragment[:take])
                        page_chars[0] += take
                    if take < len(fragment) or page_chars[0] >= remaining:
                        raise _PageTextLimit()

                try:
                    page.extract_text(visitor_text=collect)
                except _PageTextLimit:
                    pass
                part = "".join(fragments)
                if len(part) > remaining:
                    chunks.append(part[:remaining])
                    used = MAX_ATTACH_CHARS
                    break
                chunks.append(part)
                used += len(part)
                if used >= MAX_ATTACH_CHARS:
                    break
        except Exception as exc:
            raise RuntimeError("Не удалось извлечь текст из PDF: файл повреждён.") from exc
        text = "\n\n".join(chunks)
        if not text.strip():
            raise RuntimeError("в этом PDF нет текста (возможно, это скан, то есть картинки)")
    else:
        with open(path, "rb") as f:
            raw = f.read(MAX_ATTACH_CHARS * 4 + 1)
        # The "all files" picker may return executables, archives, and other
        # binary formats. Decoding those as cp1251 produces plausible-looking
        # garbage, so reject binary content before it reaches the model.
        if b"\x00" in raw:
            raise RuntimeError("Этот файл не похож на текстовый документ. Прикрепите изображение, PDF, DOCX или текстовый файл.")
        for enc in ("utf-8-sig", "cp1251"):
            try:
                text = raw.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        else:
            text = raw.decode("utf-8", errors="replace")
        controls = sum(1 for char in text if ord(char) < 32 and char not in "\n\r\t\f")
        if text and controls / len(text) > 0.01:
            raise RuntimeError("Этот файл не похож на текстовый документ. Прикрепите изображение, PDF, DOCX или текстовый файл.")

    if len(text) > MAX_ATTACH_CHARS:
        text = text[:MAX_ATTACH_CHARS] + "\n[... файл обрезан ...]"
    _ATT_CACHE[path] = (stamp, text)
    while len(_ATT_CACHE) > MAX_ATTACH_CACHE_ITEMS:
        _ATT_CACHE.pop(next(iter(_ATT_CACHE)))
    return text


def estimate_tokens_text(text):
    """Оценка числа токенов: кириллица «дороже» латиницы (примерно 2.6 и 3.8 символа на токен)."""
    if not text:
        return 0
    cyr = len(re.findall(r"[а-яёА-ЯЁ]", text))
    other = len(text) - cyr
    return max(1, int(cyr / 2.6 + other / 3.8))


_MODEL_CONTEXT_LIMIT = {}


def model_context_limit(model):
    """Advertised maximum context from Ollama /api/show, cached per model."""
    key = str(model or "").strip()
    if not key:
        return None
    if key in _MODEL_CONTEXT_LIMIT:
        return _MODEL_CONTEXT_LIMIT[key]
    value = None
    try:
        with ollama_request("/api/show", data=json.dumps({"model": key}).encode("utf-8"),
                            timeout=8) as response:
            data = json.load(response)
        info = data.get("model_info") or {}
        values = [int(item) for name, item in info.items()
                  if name.endswith(".context_length") and isinstance(item, int) and item > 0]
        value = max(values) if values else None
    except Exception:
        value = None
    _MODEL_CONTEXT_LIMIT[key] = value
    return value


def normalize_context_mode(mode=None, label=None):
    """Derive a mode from the new key or migrate the old num_ctx_label."""
    value = str(mode or "").strip().lower()
    if value in ("auto", "manual", "max"):
        return value
    return "auto" if str(label or "Авто (по умолчанию)") == "Авто (по умолчанию)" else "manual"


def read_context_length(model):
    """Реальный размер контекста загруженной модели (Ollama отдаёт его в /api/ps), если доступен."""
    try:
        with ollama_request("/api/ps", timeout=2) as r:
            for m in json.load(r).get("models") or []:
                if model in (m.get("name"), m.get("model")):
                    value = m.get("context_length")
                    return int(value) if value else None
    except Exception:
        pass
    return None


THINKING_LEVELS = ("low", "medium", "high", "max")


def thinking_level(value):
    level = str(value or "").strip().lower()
    return level if level in THINKING_LEVELS else "medium"


def think_value(level):
    """Map a UI level to Ollama's documented think values (low/medium/high).

    The Qwen4 template's internal reasoning_effort (xhigh/high/low/off) is
    mapped by Ollama itself, so xhigh is never sent from the application.
    """
    level = thinking_level(level)
    return {"low": "low", "medium": "medium", "high": "high", "max": "high"}[level]


def run_elevated(path, args, on_tick=None, timeout=600):
    """Запускает программу с запросом прав Windows (UAC) и ждёт её завершения. Возвращает код выхода."""
    if os.name != "nt":
        return subprocess.run([path] + args.split(), cwd=HOME).returncode
    import ctypes
    from ctypes import wintypes

    class SHELLEXECUTEINFOW(ctypes.Structure):
        _fields_ = [("cbSize", wintypes.DWORD), ("fMask", ctypes.c_ulong), ("hwnd", wintypes.HWND),
                    ("lpVerb", wintypes.LPCWSTR), ("lpFile", wintypes.LPCWSTR),
                    ("lpParameters", wintypes.LPCWSTR), ("lpDirectory", wintypes.LPCWSTR),
                    ("nShow", ctypes.c_int), ("hInstApp", wintypes.HINSTANCE), ("lpIDList", ctypes.c_void_p),
                    ("lpClass", wintypes.LPCWSTR), ("hkeyClass", wintypes.HKEY), ("dwHotKey", wintypes.DWORD),
                    ("hIconOrMonitor", wintypes.HANDLE), ("hProcess", wintypes.HANDLE)]

    shell32 = ctypes.WinDLL("shell32", use_last_error=True)
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
    shell32.ShellExecuteExW.argtypes = [ctypes.POINTER(SHELLEXECUTEINFOW)]
    shell32.ShellExecuteExW.restype = wintypes.BOOL
    kernel32.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel32.WaitForSingleObject.restype = wintypes.DWORD
    kernel32.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
    kernel32.GetExitCodeProcess.restype = wintypes.BOOL
    kernel32.TerminateProcess.argtypes = [wintypes.HANDLE, wintypes.UINT]
    kernel32.CloseHandle.argtypes = [wintypes.HANDLE]

    info = SHELLEXECUTEINFOW()
    info.cbSize = ctypes.sizeof(info)
    info.fMask = 0x40                       # SEE_MASK_NOCLOSEPROCESS: нужен дескриптор процесса
    info.lpVerb = "runas"                   # запрос прав администратора
    info.lpFile = path
    info.lpParameters = args
    info.lpDirectory = HOME
    info.nShow = 0                          # SW_HIDE
    if not shell32.ShellExecuteExW(ctypes.byref(info)):
        if ctypes.get_last_error() == 1223:
            raise RuntimeError("вы отклонили запрос Windows на установку компонента")
        raise OSError(f"не удалось запустить установщик (ошибка Windows {ctypes.get_last_error()})")
    handle = info.hProcess
    started = time.time()
    try:
        while kernel32.WaitForSingleObject(handle, 2000) != 0:     # 0 = процесс завершился
            elapsed = int(time.time() - started)
            if on_tick:
                on_tick(elapsed)
            if elapsed > timeout:
                kernel32.TerminateProcess(handle, 1)
                raise RuntimeError("установка заняла слишком много времени")
        code = wintypes.DWORD()
        kernel32.GetExitCodeProcess(handle, ctypes.byref(code))
        return int(code.value)
    finally:
        kernel32.CloseHandle(handle)


# ---------- обновления программы ----------
def drive_file_id(url):
    m = re.search(r"/file/d/([\w-]+)", url) or re.search(r"[?&]id=([\w-]+)", url)
    return m.group(1) if m else None


def direct_url(url):
    """Ссылку на Google Диск превращаем в прямую ссылку на скачивание."""
    if "drive.google.com" in url or "docs.google.com" in url:
        file_id = drive_file_id(url)
        if file_id:
            return f"https://drive.usercontent.google.com/download?id={file_id}&export=download&confirm=t"
    return url


def version_tuple(value):
    return tuple(int(x) for x in re.findall(r"\d+", str(value))[:4]) or (0,)


def fetch_manifest():
    if not UPDATE_MANIFEST_URL:
        raise RuntimeError("адрес обновлений не задан")
    req = urllib.request.Request(direct_url(UPDATE_MANIFEST_URL), headers={"User-Agent": "KernelAI"})
    with urllib.request.urlopen(req, timeout=10) as r:
        raw = r.read(200_000).decode("utf-8-sig", errors="replace")
    if raw.lstrip().startswith("<"):
        raise RuntimeError("Google Диск вернул страницу вместо файла. Проверьте, что у файла стоит доступ "
                           "«Все, у кого есть ссылка».")
    data = json.loads(raw)
    if not data.get("version") or not data.get("url"):
        raise RuntimeError("в файле обновления нет версии или ссылки")
    return data


def check_for_update():
    """Возвращает данные об обновлении, если вышла версия новее текущей, иначе None."""
    data = fetch_manifest()
    return data if version_tuple(data["version"]) > version_tuple(APP_VERSION) else None


def update_dir():
    path = os.path.join(tempfile.gettempdir(), "AIModelStoreUpdate")
    os.makedirs(path, exist_ok=True)
    return path


def _is_exe(path):
    try:
        with open(path, "rb") as f:
            return f.read(2) == b"MZ" and os.path.getsize(path) > 1_000_000
    except OSError:
        return False


def download_update(info, progress=None):
    """Скачивает новый .exe, проверяет его и возвращает путь к файлу."""
    dest = os.path.join(update_dir(), "Kernel_AI_new.exe")
    if os.path.exists(dest):
        os.remove(dest)
    expected = (info.get("sha256") or "").strip().lower()
    if not re.fullmatch(r"[0-9a-f]{64}", expected):
        raise RuntimeError("обновление отклонено: в манифесте нет корректной SHA-256 суммы")
    update_url = direct_url(info["url"])
    if not update_url.startswith("https://"):
        raise RuntimeError("ссылка обновления должна использовать HTTPS")
    download_to(update_url, dest, progress, max_bytes=2 * 2**30)
    if not _is_exe(dest):
        # Google мог прислать страницу с предупреждением: достаём из неё подтверждение и пробуем ещё раз
        with open(dest, "rb") as f:
            page = f.read(300_000).decode("utf-8", errors="replace")
        file_id = drive_file_id(info["url"])
        token = re.search(r"confirm=([\w-]+)", page)
        uuid = re.search(r'name="uuid"\s+value="([^"]+)"', page)
        if file_id and token:
            retry = (f"https://drive.usercontent.google.com/download?id={file_id}&export=download"
                     f"&confirm={token.group(1)}" + (f"&uuid={uuid.group(1)}" if uuid else ""))
            os.remove(dest)
            download_to(retry, dest, progress)
        if not _is_exe(dest):
            raise RuntimeError("вместо программы скачалась посторонняя страница. Проверьте ссылку и доступ "
                               "«Все, у кого есть ссылка».")
    import hashlib
    digest = hashlib.sha256()
    with open(dest, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            digest.update(block)
    if digest.hexdigest() != expected:
        os.remove(dest)
        raise RuntimeError("файл обновления повреждён или подменён (не совпала контрольная сумма)")
    return dest


def apply_update_mode(old_path, parent_pid):
    """Режим «--apply-update»: новая версия подменяет старую, после того как та закрылась, и запускает её."""
    try:
        if os.name == "nt":
            import ctypes
            handle = ctypes.windll.kernel32.OpenProcess(0x00100000, False, int(parent_pid))   # SYNCHRONIZE
            if handle:
                ctypes.windll.kernel32.WaitForSingleObject(handle, 30000)
                ctypes.windll.kernel32.CloseHandle(handle)
        last_error = None
        for _ in range(80):
            try:
                tmp = old_path + ".new"
                shutil.copyfile(sys.executable, tmp)
                os.replace(tmp, old_path)
                last_error = None
                break
            except OSError as e:
                last_error = e
                time.sleep(0.5)
        if last_error is not None:
            raise last_error
        subprocess.Popen([old_path], cwd=os.path.dirname(old_path), creationflags=DETACHED, close_fds=True,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    except Exception as e:
        log_error("применение обновления", e)
        try:
            import ctypes
            ctypes.windll.user32.MessageBoxW(
                0, "Не удалось установить обновление: " + str(e) + "\nСкачайте новую версию вручную.",
                "Kernel AI", 0x10)
        except Exception:
            pass


CONTEXT_HELP_TEXT = (
    "Контекст: сколько вашего разговора модель «держит в голове» прямо сейчас.\n\n"
    "Это не лимит программы и не ограничение для вас, а размер рабочей памяти самой модели. "
    "Индикатор показывает, какая часть уже занята вашими сообщениями, её ответами и прикреплёнными файлами.\n\n"
    "Когда индикатор почти заполнен, самые старые сообщения перестают учитываться, и модель начинает "
    "«забывать» начало разговора.\n\n"
    "Что делать: начать новый чат или увеличить значение в Настройки → «Длина контекста». "
    "Чем оно больше, тем дольше модель помнит, но тем больше нужно оперативной памяти и тем медленнее ответы.\n\n"
    "Числа приблизительные."
)


def ensure_vc_redist(progress=None, status=None):
    """
    Ставит Microsoft Visual C++ Redistributable (x64) тихо.
    Нужен whisper.cpp и некоторым другим нативным программам на «чистой» Windows.
    status(msg) — человекочитаемые этапы (скачивание / установка / ожидание).
    """
    def say(msg):
        if status:
            try:
                status(msg)
            except Exception:
                pass

    if vc_redist_installed_hint() or os.path.exists(vc_redist_marker()):
        return False   # уже есть, ничего не делали

    folder = os.path.join(data_dir(), "downloads")
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, "vc_redist.x64.exe")

    if not (os.path.exists(path) and os.path.getsize(path) > 1_000_000):
        say("Скачиваю Visual C++ Redistributable (~20–40 МБ). Это разовый шаг...")
        last = [0.0]

        def hooked(done, total):
            if progress:
                progress(done, total)
            now = time.time()
            if total > 0 and now - last[0] >= 0.5:
                last[0] = now
                pct = int(done * 100 / total)
                say(f"Скачиваю Visual C++: {pct}% ({done / 2**20:.0f} из {total / 2**20:.0f} МБ)")

        download_to(VC_REDIST_URL, path, hooked, max_bytes=100 * 2**20)
        say("Скачивание Visual C++ завершено.")

    verify_windows_authenticode(path, "Microsoft Corporation")

    say("Устанавливаю Visual C++. Обычно 1–3 минуты, иногда до 5. "
        "Индикатор может не двигаться — установщик Windows работает в фоне, это нормально...")
    # Установщик требует прав администратора: запускаем через запрос Windows (UAC)
    def tick(elapsed):
        if elapsed < 30:
            say(f"Устанавливаю Visual C++... ({elapsed} с). Идёт установка компонента Windows.")
        elif elapsed < 90:
            say(f"Устанавливаю Visual C++... ({elapsed} с). Ещё чуть-чуть, не закрывайте программу.")
        else:
            say(f"Устанавливаю Visual C++... ({elapsed} с). Долго, но так бывает на чистой системе.")

    say("Сейчас Windows попросит разрешение на установку компонента: нажмите «Да».")
    rc = run_elevated(path, "/install /quiet /norestart", tick)

    # Код 0 = ок, 1638 = уже установлена более новая, 3010 = нужен перезапуск
    if rc not in (0, 1638, 3010):
        raise RuntimeError(
            f"не удалось установить Visual C++ Redistributable (код {rc}). "
            "Скачайте «VC++ Redistributable x64» с сайта Microsoft и установите вручную.")
    say("Visual C++ установлен." + (
        " Может понадобиться перезапуск программы." if rc == 3010 else ""))
    try:
        with open(vc_redist_marker(), "w", encoding="utf-8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S"))
    except Exception:
        pass
    return True


def is_vc_missing_error(returncode):
    return returncode in _VC_MISSING_CODES


def transcribe_wav(wav_path, size, lang):
    exe = find_whisper_exe()
    if not exe:
        raise RuntimeError("не установлен движок распознавания речи")
    out_base = wav_path[:-4]
    threads = max(2, min(8, (os.cpu_count() or 4) // 2))
    cmd = [exe, "-m", whisper_model_path(size), "-f", wav_path, "-l", lang,
           "-nt", "-otxt", "-of", out_base, "-t", str(threads)]
    result = subprocess.run(cmd, capture_output=True, creationflags=NO_WINDOW,
                            cwd=os.path.dirname(exe), timeout=900)
    txt = out_base + ".txt"
    if not os.path.exists(txt):
        if is_vc_missing_error(result.returncode):
            raise RuntimeError("VC_REDIST_MISSING")
        tail = (result.stderr or b"").decode("utf-8", errors="replace").strip().splitlines()[-1:]
        raise RuntimeError("распознавание не удалось" + (f" ({tail[0][:120]})" if tail else f" (код {result.returncode})"))
    with open(txt, encoding="utf-8", errors="replace") as f:
        return clean_transcript(f.read())


# ---------- настройки памяти и ответов ----------
KEEP_ALIVE_OPTIONS = {
    "5 минут": "5m",
    "5 минут (по умолчанию)": "5m",
    "15 минут": "15m",
    "15 минут (по умолчанию)": "15m",
    "1 час": "1h",
    "Пока открыта программа": -1,
    "Выгружать сразу после ответа": 0,
}
CONTEXT_SIZES = (8192, 16384, 32768, 65536, 131072, 262144, 524288, 1048576)
CONTEXT_MAX = CONTEXT_SIZES[-1]


def auto_context_limit(prompt_tokens, num_predict, safety=1024):
    """Pick the smallest supported context that fits prompt + answer budget.

    Returns (limit, required). Never returns the model's advertised 1M context:
    only what the application has been tested with.
    """
    required = (int(max(0, prompt_tokens) * 1.15)
                + max(0, int(num_predict or 0))
                + max(0, int(safety)))
    for size in CONTEXT_SIZES:
        if size >= required:
            return size, required
    return CONTEXT_MAX, required


CTX_OPTIONS = {
    "Авто (по умолчанию)": 0,
    "8 192": 8192,
    "16 384": 16384,
    "32 768": 32768,
    "65 536": 65536,
    "131 072": 131072,
    "262 144": 262144,
    "524 288": 524288,
    "1 048 576": 1048576,
}
CREATIVITY = {"Точнее": 0.3, "Сбалансированно": None, "Креативнее": 1.0}


def unload_all():
    """Выгружаем из памяти все загруженные модели. Возвращает, сколько выгрузили."""
    count = 0
    try:
        with ollama_request("/api/ps", timeout=2) as r:
            models = json.load(r).get("models") or []
        for m in models:
            name = m.get("name") or m.get("model")
            ollama_request(
                "/api/generate",
                data=json.dumps({"model": name, "keep_alive": 0}).encode("utf-8"),
                timeout=10,
            ).close()
            count += 1
    except Exception:
        pass
    return count


def friendly_error(text):
    low = text.lower()
    if "image" in low or "vision" in low or "multimodal" in low:
        return "эта модель не умеет работать с картинками. Выберите модель с поддержкой изображений."
    return text


# ---------- журнал ошибок ----------
LOG = logging.getLogger("aistore")


def log_dir():
    path = os.path.join(data_dir(), "logs")
    os.makedirs(path, exist_ok=True)
    return path


def setup_logging():
    """Пишем журнал в файл. Тексты ваших чатов в журнал не попадают, только технические сообщения."""
    try:
        handler = logging.handlers.RotatingFileHandler(
            os.path.join(log_dir(), "app.log"), maxBytes=300_000, backupCount=2, encoding="utf-8")
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
        LOG.setLevel(logging.INFO)
        LOG.addHandler(handler)
        LOG.info("Запуск: версия %s, %s, Python %s", APP_VERSION, platform.platform(), platform.python_version())

        def log_uncaught(kind, value, tb):
            try:
                text = "".join(traceback.format_exception(kind, value, tb))
                LOG.error("Необработанная ошибка: %s", redact_secrets(text)[:8000])
            except Exception:
                pass

        def log_thread_uncaught(args):
            try:
                text = "".join(traceback.format_exception(args.exc_type, args.exc_value, args.exc_traceback))
                LOG.error("Ошибка в потоке: %s", redact_secrets(text)[:8000])
            except Exception:
                pass

        sys.excepthook = log_uncaught
        threading.excepthook = log_thread_uncaught
    except Exception:
        pass


_PEM_SECRET_RE = re.compile(
    r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----.*?-----END [A-Z0-9 ]*PRIVATE KEY-----", re.S)
_TOKEN_SECRET_RES = [
    re.compile(r"\bsk-[A-Za-z0-9_-]{12,}\b"),
    re.compile(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b"),
    re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b"),
    re.compile(r"\bAIza[0-9A-Za-z_-]{30,}\b"),
    re.compile(r"\bhf_[A-Za-z0-9]{20,}\b"),
]
_KEY_VALUE_SECRET_RE = re.compile(
    r"(?i)\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret)\b"
    r"([\"']?\s*[:=]\s*[\"']?)([^\s\"'&,;]{4,})")
_BEARER_SECRET_RE = re.compile(r"(?i)\b(bearer|basic)(\s+)([A-Za-z0-9._~+/-]{8,}=*)")


def _mask_secret(value):
    value = str(value)
    if len(value) <= 8:
        return "***"
    return value[:4] + "…" + value[-2:]


def redact_secrets(text):
    """Mask common credential shapes in logs. This is best-effort, not a guarantee."""
    text = str(text or "")
    if not text:
        return text
    text = _PEM_SECRET_RE.sub("-----BEGIN PRIVATE KEY----- [СКРЫТО] -----END PRIVATE KEY-----", text)
    for pattern in _TOKEN_SECRET_RES:
        text = pattern.sub(lambda match: _mask_secret(match.group(0)), text)
    text = _BEARER_SECRET_RE.sub(
        lambda match: match.group(1) + match.group(2) + _mask_secret(match.group(3)), text)
    text = _KEY_VALUE_SECRET_RE.sub(
        lambda match: match.group(1) + match.group(2) + _mask_secret(match.group(3)), text)
    return text


def log_error(where, exc):
    try:
        if isinstance(exc, BaseException):
            text = "".join(traceback.format_exception(type(exc), exc, exc.__traceback__))
        else:
            text = repr(exc)
        text = redact_secrets(text)
        if len(text) > 8000:
            text = text[:8000] + " …"
        LOG.error("%s: %s", redact_secrets(where), text)
    except Exception:
        pass


_DIAG_LOCK = threading.Lock()


def log_diagnostic(where, text):
    """Full technical details go to their own rotating file, separate from app.log."""
    try:
        payload = (f"{time.strftime('%Y-%m-%d %H:%M:%S')} {redact_secrets(where)}\n"
                   f"{redact_secrets(str(text or '')[:2_000_000])}\n")
        with _DIAG_LOCK:
            path = os.path.join(log_dir(), "diagnostics.log")
            try:
                if os.path.getsize(path) > 2_000_000:
                    for number in (2, 1):
                        source = path + ("" if number == 1 else f".{number - 1}")
                        target = path + f".{number}"
                        if os.path.exists(source):
                            os.replace(source, target)
            except OSError:
                pass
            with open(path, "a", encoding="utf-8") as stream:
                stream.write(payload)
    except Exception:
        pass


REGEN_OPTIONS = [
    ("Другой вариант", "other"),
    ("Подробнее", "detailed"),
    ("Короче", "short"),
    ("Проще", "simple"),
    ("Точнее, без выдумок", "precise"),
    ("Креативнее", "creative"),
    ("Свои пожелания...", "custom"),
]
REGEN_TEXT = {
    "other": "Дай другой вариант ответа на мой последний запрос: сделай иначе, чем в предыдущем ответе.",
    "detailed": "Перепиши ответ подробнее: добавь детали, примеры и пояснения.",
    "short": "Перепиши ответ короче: оставь только самое главное.",
    "simple": "Перепиши ответ проще: понятным языком, без сложных терминов.",
    "precise": "Перепиши ответ точнее и серьёзнее: только проверенные факты, без выдумок. "
               "Если в чём-то не уверен, так и скажи.",
    "creative": "Перепиши ответ креативнее: смелее, оригинальнее, с нестандартными идеями.",
}
REGEN_TEMP = {"precise": 0.2, "creative": 1.1}


# ---------- озвучивание ответов (Piper, работает офлайн) ----------
TTS_VOICES = {
    "Денис (мужской)": "denis",
    "Руслан (мужской)": "ruslan",
    "Дмитрий (мужской)": "dmitri",
    "Ирина (женский)": "irina",
}
TTS_DEFAULT_VOICE = "Денис (мужской)"
TTS_ENGINE_URL = "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip"
TTS_ENGINE_SHA256 = "f3c58906402b24f3a96d92145f58acba6d86c9b5db896d207f78dc80811efcea"
TTS_VOICE_URL = "https://huggingface.co/rhasspy/piper-voices/resolve/main/ru/ru_RU/{v}/medium/ru_RU-{v}-medium.onnx"


def tts_dir():
    for base in (os.path.join(os.environ.get("ProgramData", r"C:\ProgramData"), "AIModelStore", "tts"),
                 os.path.join(os.environ.get("PUBLIC", r"C:\Users\Public"), "AIModelStore", "tts")):
        try:
            os.makedirs(base, exist_ok=True)
            probe = os.path.join(base, ".test")
            with open(probe, "w") as f:
                f.write("1")
            os.remove(probe)
            return base
        except Exception:
            continue
    path = os.path.join(data_dir(), "tts")
    os.makedirs(path, exist_ok=True)
    return path


def find_piper_exe():
    for root, _, files in os.walk(os.path.join(tts_dir(), "engine")):
        if "piper.exe" in files:
            return os.path.join(root, "piper.exe")
    return None


def tts_voice_path(voice):
    return os.path.join(tts_dir(), "voices", f"ru_RU-{voice}-medium.onnx")


def tts_ready(voice):
    path = tts_voice_path(voice)
    return (bool(find_piper_exe()) and os.path.exists(path) and os.path.getsize(path) > 10 * 2**20
            and os.path.exists(path + ".json"))


def install_tts(voice, progress_for):
    if not find_piper_exe():
        zpath = os.path.join(tts_dir(), "engine.zip")
        download_first([TTS_ENGINE_URL], zpath, progress_for("Скачиваю движок озвучивания"),
                       max_bytes=512 * 2**20)
        verify_sha256(zpath, TTS_ENGINE_SHA256)
        engine = os.path.join(tts_dir(), "engine")
        staging = engine + ".staging-" + uuid.uuid4().hex
        os.makedirs(staging, exist_ok=True)
        try:
            safe_extract_zip(zpath, staging)
            if not any(name.lower() == "piper.exe"
                       for _, _, files in os.walk(staging) for name in files):
                raise RuntimeError("в загруженном архиве нет программы озвучивания")
            shutil.rmtree(engine, ignore_errors=True)
            os.replace(staging, engine)
            os.remove(zpath)
        except Exception:
            shutil.rmtree(staging, ignore_errors=True)
            raise
        if not find_piper_exe():
            raise RuntimeError("в загруженном архиве нет программы озвучивания")
    os.makedirs(os.path.join(tts_dir(), "voices"), exist_ok=True)
    onnx = tts_voice_path(voice)
    url = TTS_VOICE_URL.format(v=voice)
    if not (os.path.exists(onnx) and os.path.getsize(onnx) > 10 * 2**20):
        download_first([url], onnx, progress_for("Скачиваю голос"), max_bytes=512 * 2**20)
    if not os.path.exists(onnx + ".json"):
        download_first([url + ".json"], onnx + ".json", max_bytes=10 * 2**20)


def verify_windows_authenticode(path, expected_organization):
    """Require a valid Windows Authenticode signature from the expected publisher."""
    if os.name != "nt":
        raise RuntimeError("проверка цифровой подписи установщика поддерживается только в Windows")
    from backend.core import authenticode
    path = os.path.abspath(path)
    signer = ""
    try:
        if authenticode.trusted(path):
            signer = authenticode.signer_organization(path)
    except OSError as exc:
        log_error("проверка подписи", exc)
    if not signer or expected_organization.casefold() not in signer.casefold():
        try:
            os.remove(path)
        except OSError:
            pass
        raise RuntimeError("цифровая подпись установщика отсутствует, недействительна или принадлежит другому издателю")
    return signer


def verify_ollama_installer(path):
    """Require a valid Windows Authenticode signature from Ollama Inc."""
    return verify_windows_authenticode(path, "Ollama Inc")


def tts_clean_text(text):
    """Готовим ответ к чтению вслух: без кода, ссылок, разметки и смайликов."""
    text = re.sub(r"```.*?```", "\n Здесь приведён код. \n", text, flags=re.S)
    text = re.sub(r"```.*", "\n Здесь приведён код. ", text, flags=re.S)
    text = clean_markdown(text)
    text = re.sub(r"https?://\S+", " ссылка ", text)
    lines = []
    for line in text.split("\n"):
        line = re.sub(r"[^\w\s.,!?;:()\-—«»\"'%+/=№]", " ", line).strip()
        if line:
            lines.append(line if line[-1] in ".!?…:;" else line + ".")
    return re.sub(r"\s+", " ", " ".join(lines)).strip()


def split_for_tts(text, limit=260):
    """Режем текст на куски, чтобы озвучка начиналась сразу, а не после обработки всего ответа."""
    chunks, cur = [], ""
    for sentence in re.split(r"(?<=[.!?…])\s+", text):
        if cur and len(cur) + len(sentence) + 1 > limit:
            chunks.append(cur)
            cur = sentence
        else:
            cur = (cur + " " + sentence).strip()
    if cur:
        chunks.append(cur)
    return chunks


def fix_voice_config(voice):
    """Старый движок Piper не принимает «фонемы» из нескольких символов. Убираем такие записи из конфигурации голоса."""
    import unicodedata
    path = tts_voice_path(voice) + ".json"
    with open(path, encoding="utf-8") as f:
        cfg = json.load(f)
    changed = False
    for section in ("phoneme_id_map", "phoneme_map"):
        table = cfg.get(section)
        if not isinstance(table, dict):
            continue
        for key in list(table.keys()):
            if len(key) != 1:
                value = table.pop(key)
                changed = True
                norm = unicodedata.normalize("NFC", key)
                if len(norm) == 1 and norm not in table:
                    table[norm] = value
    if changed:
        if not os.path.exists(path + ".orig"):
            shutil.copy(path, path + ".orig")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(cfg, f, ensure_ascii=False)
    return changed


def synth_piper(text, voice, out_wav, _retry=True, holder=None):
    exe = find_piper_exe()
    if not exe:
        raise RuntimeError("не установлен движок озвучивания")
    p = subprocess.Popen([exe, "--model", tts_voice_path(voice), "--output_file", out_wav],
                         stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                         creationflags=NO_WINDOW, cwd=os.path.dirname(exe))
    if holder is not None:
        holder["p"] = p                      # чтобы остановить озвучку можно было мгновенно
    try:
        _, err_bytes = p.communicate(input=text.encode("utf-8"), timeout=300)
    except subprocess.TimeoutExpired:
        p.kill()
        raise RuntimeError("озвучивание заняло слишком много времени")
    if not (os.path.exists(out_wav) and os.path.getsize(out_wav) > 44):
        err = (err_bytes or b"").decode("utf-8", errors="replace")
        if "single codepoint" in err and _retry:
            if fix_voice_config(voice):
                return synth_piper(text, voice, out_wav, _retry=False, holder=holder)
            raise RuntimeError("этот голос не подходит к установленному движку озвучивания. "
                               "Выберите другой голос в Настройках (например, Руслан или Ирина)")
        tail = err.strip().splitlines()[-1:]
        raise RuntimeError("озвучивание не удалось" + (f" ({tail[0][:120]})" if tail else f" (код {p.returncode})"))


# ---------- экспорт и поиск по чатам ----------
def export_chat_text(chat):
    lines = [f'# {chat.get("title", "Чат")}', "",
             time.strftime("%d.%m.%Y %H:%M", time.localtime(chat.get("updated", 0))), ""]
    for m in chat.get("messages", []):
        lines += [f'**{"Вы" if m["role"] == "user" else "Модель"}:**', ""]
        if m.get("image_names"):
            lines += ["(картинки: " + ", ".join(m["image_names"]) + ")", ""]
        if m.get("files"):
            lines += ["(файлы: " + ", ".join(f.get("name", "?") for f in m["files"]) + ")", ""]
        lines += [m.get("content") or "", ""]
    return "\n".join(lines)


SUGGESTIONS = [
    ("Написать код", "Напиши код, который:"),
    ("Перевести текст", "Переведи с английского на русский:"),
    ("Улучшить текст", "Перепиши этот текст, чтобы он звучал лучше:"),
    ("Краткое содержание", "Сделай краткое содержание этого текста:"),
]


def model_loaded(model):
    """True, если модель уже в памяти Ollama; False, если ещё нет; None, если не удалось узнать."""
    try:
        with ollama_request("/api/ps", timeout=1.5) as r:
            data = json.load(r)
        for m in data.get("models") or []:
            if model in (m.get("name"), m.get("model")):
                return True
        return False
    except Exception:
        return None


def clean_markdown(text):
    """Убираем служебные символы разметки (**, #, `), чтобы текст не пестрел звёздочками."""
    lines = []
    for line in text.split("\n"):
        line = re.sub(r"^\s{0,3}#{1,6}\s+", "", line)
        line = re.sub(r"^(\s*)[-*+]\s+", r"\1• ", line)
        lines.append(line)
    t = "\n".join(lines)
    t = re.sub(r"\*\*(.+?)\*\*", r"\1", t)
    t = re.sub(r"__(.+?)__", r"\1", t)
    t = re.sub(r"`([^`\n]+)`", r"\1", t)
    return t


def fmt_eta(seconds):
    seconds = int(seconds)
    if seconds < 60:
        return f"{seconds} с"
    if seconds < 3600:
        return f"{seconds // 60} мин {seconds % 60:02d} с"
    return f"{seconds // 3600} ч {(seconds % 3600) // 60:02d} мин"


STATUS_TEXT = {
    "pulling manifest": "Подготовка...",
    "verifying sha256 digest": "Проверка файлов...",
    "writing manifest": "Завершение...",
    "removing any unused layers": "Завершение...",
    "success": "Готово",
}


def ollama_standalone_dir():
    """Managed headless Ollama CLI directory (never installs a tray app)."""
    return os.path.join(data_dir(), "ollama")


def ollama_standalone_exe():
    return os.path.join(ollama_standalone_dir(), "ollama.exe")


def resolve_ollama_standalone():
    """Return (zip_url, sha256, tag) for the official latest Windows CLI release."""
    req = urllib.request.Request(OLLAMA_RELEASES_API, headers={"User-Agent": "KernelAI"})
    with urllib.request.urlopen(req, timeout=30) as response:
        release = json.load(response)
    assets = {
        item.get("name"): item.get("browser_download_url")
        for item in release.get("assets", [])
    }
    zip_url = assets.get(OLLAMA_STANDALONE_ASSET)
    sums_url = assets.get(OLLAMA_CHECKSUM_ASSET)
    if not zip_url or not sums_url:
        raise RuntimeError("в последнем релизе Ollama нет автономного Windows CLI")
    req = urllib.request.Request(sums_url, headers={"User-Agent": "KernelAI"})
    with urllib.request.urlopen(req, timeout=30) as response:
        checksums = response.read().decode("utf-8", "replace")
    expected = ""
    for line in checksums.splitlines():
        digest, sep, name = line.strip().partition("  ")
        if sep and name.strip().lstrip("./").lower() == OLLAMA_STANDALONE_ASSET \
                and re.fullmatch(r"[0-9a-fA-F]{64}", digest):
            expected = digest.lower()
            break
    if not expected:
        raise RuntimeError("не найдена контрольная сумма автономного CLI Ollama")
    return zip_url, expected, str(release.get("tag_name") or "")


def disable_ollama_tray():
    """Stop the Ollama tray app and remove its login shortcut so no windows pop up."""
    shortcut = os.path.join(
        os.environ.get("APPDATA", ""), "Microsoft", "Windows",
        "Start Menu", "Programs", "Startup", "Ollama.lnk")
    try:
        if os.path.exists(shortcut):
            os.remove(shortcut)
    except OSError as exc:
        log_error("удаление ярлыка Ollama", exc)
    if psutil is None:
        return
    for proc in psutil.process_iter(["name"]):
        try:
            if (proc.info.get("name") or "").lower() == OLLAMA_TRAY_EXE.lower():
                proc.terminate()
        except (psutil.NoSuchProcess, psutil.AccessDenied, OSError):
            pass


def find_ollama():
    managed = ollama_standalone_exe()
    if os.path.isfile(managed):
        return managed
    path = shutil.which("ollama")
    if path:
        return path
    local = os.environ.get("LOCALAPPDATA", "")
    candidate = os.path.join(local, "Programs", "Ollama", "ollama.exe")
    return candidate if os.path.exists(candidate) else None


def is_running():
    """True only when the local endpoint answers like an Ollama server."""
    try:
        with ollama_request("/api/version", timeout=2) as response:
            data = json.load(response)
    except Exception:
        return False
    version = str(data.get("version") or "") if isinstance(data, dict) else ""
    return bool(re.match(r"\d+\.\d+\.\d+", version))


def start_ollama():
    """Start the Ollama server silently and at most once; never open a console window."""
    global _OLLAMA_PROCESS
    exe = find_ollama()
    if not exe:
        return False

    with _OLLAMA_START_LOCK:
        if is_running():
            return True

        # Reuse an already-started child while it is still initializing.
        if _OLLAMA_PROCESS is not None and _OLLAMA_PROCESS.poll() is None:
            process = _OLLAMA_PROCESS
        else:
            startupinfo = None
            creationflags = NO_WINDOW
            if os.name == "nt":
                startupinfo = subprocess.STARTUPINFO()
                startupinfo.dwFlags |= subprocess.STARTF_USESHOWWINDOW
                startupinfo.wShowWindow = subprocess.SW_HIDE
            process = subprocess.Popen(
                [exe, "serve"],
                env={**os.environ, "OLLAMA_HOST": "127.0.0.1:11434"},
                cwd=HOME,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                close_fds=True,
                creationflags=creationflags,
                startupinfo=startupinfo,
            )
            _OLLAMA_PROCESS = process

        for _ in range(60):
            if is_running():
                return True
            if process.poll() is not None:
                _OLLAMA_PROCESS = None
                return False
            time.sleep(0.5)
        return is_running()


def installed_models():
    # A freshly started server can answer /api/version before /api/tags is ready.
    last_error = None
    for attempt in range(4):
        try:
            with ollama_request("/api/tags", timeout=5) as r:
                data = json.load(r)
            return {m["name"] for m in data.get("models", [])}
        except Exception as exc:
            last_error = exc
            if attempt < 3:
                time.sleep(0.5)
    raise last_error


_MODEL_CAPABILITIES = {}
_MODEL_THINKING = {}


def model_thinking_options(model):
    """Return Ollama's declared thinking values for a model, or None.

    /api/show exposes e.g. {"values": [false, "low", "high"], "default": "high"}.
    The list differs between models, so callers must never assume a value.
    """
    key = str(model or "").strip()
    if not key:
        return None
    cached = _MODEL_THINKING.get(key)
    if cached is not None:
        return {"values": list(cached["values"]), "default": cached.get("default")}
    try:
        with ollama_request("/api/show", data=json.dumps({"model": key}).encode("utf-8"), timeout=8) as r:
            data = json.load(r)
    except Exception:
        return None
    info = data.get("thinking") if isinstance(data, dict) else None
    values = info.get("values") if isinstance(info, dict) else None
    if not isinstance(values, list):
        return None
    result = {"values": list(values), "default": info.get("default")}
    _MODEL_THINKING[key] = result
    return {"values": list(result["values"]), "default": result.get("default")}


def model_capabilities(model):
    """Ollama /api/show capabilities (tools, thinking, vision...), or None if unknown."""
    key = str(model or "").strip()
    if not key:
        return None
    if key in _MODEL_CAPABILITIES:
        return set(_MODEL_CAPABILITIES[key])
    try:
        with ollama_request("/api/show", data=json.dumps({"model": key}).encode("utf-8"), timeout=8) as r:
            data = json.load(r)
    except Exception:
        return None
    if not isinstance(data, dict) or "capabilities" not in data:
        return None
    capabilities = {str(item) for item in (data.get("capabilities") or [])}
    _MODEL_CAPABILITIES[key] = capabilities
    return set(capabilities)


# ---------- мониторинг системы ----------
METRICS = [
    ("cpu_load", "Нагрузка процессора", "ЦП"),
    ("gpu_load", "Нагрузка видеокарты", "ГПУ"),
    ("ram", "Загруженность оперативной памяти", "ОЗУ"),
    ("model", "Где работает модель", "Модель"),
]
DEFAULT_METRICS = ["cpu_load", "gpu_load", "ram", "model"]


def read_gpu():
    """Нагрузка видеокарты NVIDIA через nvidia-smi (ставится вместе с драйвером)."""
    try:
        out = subprocess.run(
            ["nvidia-smi", "--query-gpu=utilization.gpu", "--format=csv,noheader,nounits"],
            capture_output=True, text=True, timeout=3, creationflags=NO_WINDOW, cwd=HOME)
        if out.returncode != 0:
            return {}
        load = float(out.stdout.strip().splitlines()[0])
        return {"gpu_load": f"{load:.0f}%"}
    except Exception:
        return {}

"""Kernel AI shared core helpers extracted from the original app.py.
UI-specific CustomTkinter code is intentionally excluded.
"""
import base64
import json
import logging
import logging.handlers
import os
import platform
import queue
import random
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import uuid
import webbrowser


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

OLLAMA_URL = "http://127.0.0.1:11434"

def ollama_request(path, data=None, method=None, timeout=10, headers=None):
    """Local Ollama call via 127.0.0.1, never through system proxy."""
    url = OLLAMA_URL + path
    hdrs = {"Content-Type": "application/json"}
    if headers:
        hdrs.update(headers)
    req = urllib.request.Request(url, data=data, headers=hdrs, method=method)
    # Bypass system proxy for loopback
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    return opener.open(req, timeout=timeout)

OLLAMA_INSTALLER_URL = "https://ollama.com/download/OllamaSetup.exe"
OLLAMA_SITE = "https://ollama.com/download"
OLLAMA_RELEASE_API = "https://api.github.com/repos/ollama/ollama/releases/latest"
OLLAMA_PORTABLE_ASSET = "ollama-windows-amd64.zip"
OLLAMA_PORTABLE_MAX_DOWNLOAD = 6 * 2**30
OLLAMA_PORTABLE_MAX_UNPACKED = 12 * 2**30
NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
DETACHED = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
_OLLAMA_START_LOCK = threading.RLock()
_OLLAMA_PROCESS = None
_OLLAMA_SHUTDOWN_REQUESTED = False
_CHAT_LOAD_FAILED = False
DOWNLOAD_TIMEOUT_SECONDS = 3600
MAX_DOWNLOAD_BYTES = 5 * 2**30
MAX_ARCHIVE_BYTES = 512 * 2**20
MAX_CHAT_FILE_BYTES = 768 * 2**20
HOME = os.path.expanduser("~")   # рабочая папка для внешних программ (не временная папка .exe)
APP_VERSION = "2.0.15"
# Адрес latest.json на GitHub (raw). Программа сверяет version с APP_VERSION.
UPDATE_MANIFEST_URL = "https://raw.githubusercontent.com/kyrylopov/Kernels/main/latest.json"

# Цвета: (светлая тема, тёмная тема)
BG = ("#d9d7cf", "#141517")            # фон окна и чата
PANEL = ("#e8e6df", "#1c1e22")         # боковая панель, карточки
AI_BUBBLE = ("#f0eee8", "#1c1e22")     # ответы модели
INPUT_BG = ("#f4f3ee", "#1c1e22")      # строка ввода
LINE = ("#bebbb1", "#2b2e33")
LINE_STRONG = ("#a29e92", "#3a3e45")
HOVER = ("#d2d0c7", "#262930")
TEXT = ("#202327", "#e9eaec")
MUTED = ("#555961", "#8c919a")
ACCENT = ("#2f6fdb", "#5b93ef")
ACCENT_HOVER = ("#2559b8", "#4a7fd6")
ME_BUBBLE = ("#c8d8ee", "#25354d")
CODE_BG = ("#e3e1d9", "#101113")


def app_dir():
    """Папка с ресурсами: внутри .exe это временная папка PyInstaller."""
    return getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))


def models_file():
    """Если рядом с .exe лежит свой models.json, берём его (можно менять список без пересборки)."""
    base = os.path.dirname(sys.executable) if getattr(sys, "frozen", False) \
        else os.path.dirname(os.path.abspath(__file__))
    custom = os.path.join(base, "models.json")
    return custom if os.path.exists(custom) else os.path.join(app_dir(), "models.json")


def data_dir():
    base = os.environ.get("APPDATA") or app_dir()
    folder = os.path.join(base, "AIModelStore")
    os.makedirs(folder, exist_ok=True)
    return folder


def settings_path():
    return os.path.join(data_dir(), "settings.json")


def chats_path():
    return os.path.join(data_dir(), "chats.json")


def chats_dir():
    folder = os.path.join(data_dir(), "chats")
    os.makedirs(folder, exist_ok=True)
    return folder


def chat_assets_dir():
    folder = os.path.join(data_dir(), "chat_assets")
    os.makedirs(folder, exist_ok=True)
    return folder


def _safe_chat_filename(chat_id):
    cleaned = re.sub(r"[^A-Za-z0-9_-]", "", str(chat_id or ""))
    if not cleaned:
        raise ValueError("некорректный идентификатор чата")
    return os.path.join(chats_dir(), f"{cleaned}.json")


def _atomic_write_json(path, data):
    tmp = path + ".tmp"
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)


def _save_image_asset(b64_data):
    """Store a base64 image as a binary asset file keyed by SHA-256 and return its token."""
    if not isinstance(b64_data, str) or b64_data.startswith("asset:"):
        return b64_data
    import hashlib
    raw = base64.b64decode(b64_data, validate=True)
    digest = hashlib.sha256(raw).hexdigest()
    asset_path = os.path.join(chat_assets_dir(), f"{digest}.bin")
    if not os.path.exists(asset_path):
        tmp = asset_path + ".tmp"
        with open(tmp, "wb") as f:
            f.write(raw)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, asset_path)
    return f"asset:{digest}"


def _load_image_asset(token):
    """Resolve an 'asset:<sha256>' token back into a base64 string."""
    if not isinstance(token, str) or not token.startswith("asset:"):
        return token
    digest = token[6:]
    if not re.fullmatch(r"[0-9a-f]{64}", digest):
        return ""
    asset_path = os.path.join(chat_assets_dir(), f"{digest}.bin")
    try:
        with open(asset_path, "rb") as f:
            return base64.b64encode(f.read()).decode("ascii")
    except OSError:
        return ""


def _dehydrate_chat(chat):
    """Return a copy of chat with base64 images externalized to chat_assets/."""
    out = dict(chat)
    msgs = []
    for m in chat.get("messages") or []:
        msg = dict(m)
        if msg.get("images"):
            msg["images"] = [_save_image_asset(img) for img in msg["images"]]
        msgs.append(msg)
    out["messages"] = msgs
    return out


def _hydrate_chat(chat):
    """Return a copy of chat with asset tokens resolved back to base64 images."""
    out = dict(chat)
    msgs = []
    for m in chat.get("messages") or []:
        msg = dict(m)
        if msg.get("images"):
            resolved = [_load_image_asset(img) for img in msg["images"]]
            msg["images"] = [img for img in resolved if img]
        msgs.append(msg)
    out["messages"] = msgs
    return out


def _validate_chat_list(data):
    if not isinstance(data, list) or any(not isinstance(chat, dict) for chat in data):
        raise ValueError("неверная структура файла истории")
    for chat in data:
        _validate_chat_dict(chat)


def _validate_chat_dict(chat):
    if not isinstance(chat, dict) or not isinstance(chat.get("id"), str):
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


def install_state_path():
    return os.path.join(data_dir(), "install_state.json")


def load_install_state():
    try:
        with open(install_state_path(), encoding="utf-8") as file:
            state = json.load(file)
        return state if isinstance(state, dict) else {}
    except (OSError, ValueError):
        return {}


def save_install_state(state):
    path = install_state_path()
    temp = path + ".tmp"
    try:
        with open(temp, "w", encoding="utf-8") as file:
            json.dump(state, file, ensure_ascii=False, indent=2)
            file.flush()
            os.fsync(file.fileno())
        os.replace(temp, path)
        return True
    except OSError as exc:
        log_error("save install state", exc)
        try:
            os.remove(temp)
        except OSError:
            pass
        return False


def set_ollama_installed(installed, executable=None):
    state = load_install_state()
    state["ollama_installed"] = bool(installed)
    state["ollama_executable"] = executable if installed else None
    state["ollama_checked_at"] = int(time.time())
    return save_install_state(state)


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
    _CHAT_LOAD_FAILED = False
    cdir = chats_dir()
    legacy_path = chats_path()
    try:
        # Per-chat files in chats/ are the primary storage.
        chat_files = [
            os.path.join(cdir, name)
            for name in os.listdir(cdir)
            if name.endswith(".json") and name != "index.json"
        ]
        if chat_files:
            loaded = []
            for path in chat_files:
                with open(path, encoding="utf-8") as f:
                    chat = json.load(f)
                _validate_chat_dict(chat)
                loaded.append(_hydrate_chat(chat))
            loaded.sort(key=lambda c: c.get("updated", 0), reverse=True)
            return loaded

        # Migrate legacy monolithic chats.json if present.
        if not os.path.exists(legacy_path):
            return []
        if os.path.getsize(legacy_path) > MAX_CHAT_FILE_BYTES:
            raise ValueError("файл истории превышает безопасный лимит размера")
        with open(legacy_path, encoding="utf-8") as f:
            data = json.load(f)
        _validate_chat_list(data)
        for chat in data:
            save_single_chat(chat)
        try:
            os.replace(legacy_path, legacy_path + ".migrated")
        except OSError:
            pass
        return data
    except FileNotFoundError:
        return []
    except Exception as exc:
        # Keep the original files intact and refuse future writes rather than replacing
        # an unreadable history with an empty list.
        _CHAT_LOAD_FAILED = True
        log_error("load chat history", exc)
        return []


def save_single_chat(chat):
    """Persist a single chat atomically to chats/<id>.json with externalized images."""
    if _CHAT_LOAD_FAILED:
        log_error("save chat history", RuntimeError("история не загружена; запись заблокирована во избежание потери данных"))
        return False
    try:
        _validate_chat_dict(chat)
        path = _safe_chat_filename(chat["id"])
        dehydrated = _dehydrate_chat(chat)
        _atomic_write_json(path, dehydrated)
        return True
    except Exception as exc:
        log_error("save single chat", exc)
        return False


def delete_single_chat(chat_id):
    """Remove a single chat file from chats/."""
    if _CHAT_LOAD_FAILED:
        return False
    try:
        path = _safe_chat_filename(chat_id)
        if os.path.exists(path):
            os.remove(path)
        return True
    except Exception as exc:
        log_error("delete single chat", exc)
        return False


def save_chats(chats):
    """Persist conversations atomically per-chat and report failures instead of hiding them."""
    if _CHAT_LOAD_FAILED:
        log_error("save chat history", RuntimeError("история не загружена; запись заблокирована во избежание потери данных"))
        return False
    try:
        _validate_chat_list(chats)
        keep_files = set()
        for chat in chats:
            path = _safe_chat_filename(chat["id"])
            keep_files.add(os.path.basename(path))
            _atomic_write_json(path, _dehydrate_chat(chat))
        cdir = chats_dir()
        for name in os.listdir(cdir):
            if name.endswith(".json") and name != "index.json" and name not in keep_files:
                try:
                    os.remove(os.path.join(cdir, name))
                except OSError:
                    pass
        return True
    except Exception as exc:
        log_error("save chat history", exc)
        return False


def load_models(path=None):
    target = str(path) if path else models_file()
    with open(target, encoding="utf-8-sig") as f:
        models = json.load(f)
    if not isinstance(models, list):
        raise ValueError("В models.json должен находиться список моделей")
    # В JSON лежит та же команда, что вы вводили в терминале.
    # Из неё берём название модели: всё, что идёт после "ollama run".
    for m in models:
        if not isinstance(m, dict) or not m.get("command"):
            raise ValueError("У каждой модели должно быть поле command")
        cmd = str(m["command"]).strip()
        for prefix in ("ollama run ", "ollama pull "):
            if cmd.startswith(prefix):
                cmd = cmd[len(prefix):]
                break
        m["id"] = cmd.strip()
    return models


# ---------- работа с Ollama ----------

# ---------- голосовой ввод (whisper.cpp, работает офлайн) ----------
WHISPER_QUALITY = {
    "Точнее (small, около 470 МБ)": ("small", 487_601_967),
    "Быстрее (base, около 140 МБ)": ("base", 147_951_465),
}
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


def draw_mic_icon(color, size=96):
    """Рисуем значок микрофона сами, чтобы не зависеть от шрифтов Windows."""
    from PIL import Image, ImageDraw
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    w = size
    line = max(2, int(0.07 * w))
    d.rounded_rectangle([0.36 * w, 0.08 * w, 0.64 * w, 0.56 * w], radius=0.14 * w, fill=color)
    d.arc([0.24 * w, 0.28 * w, 0.76 * w, 0.76 * w], start=0, end=180, fill=color, width=line)
    d.line([0.5 * w, 0.76 * w, 0.5 * w, 0.9 * w], fill=color, width=line)
    d.line([0.35 * w, 0.9 * w, 0.65 * w, 0.9 * w], fill=color, width=line)
    return img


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


def download_to(url, path, progress=None, max_bytes=MAX_DOWNLOAD_BYTES, timeout=DOWNLOAD_TIMEOUT_SECONDS):
    """Скачивание с запасным вариантом через curl (как при установке Ollama)."""
    import urllib.error
    import urllib.parse
    parsed = urllib.parse.urlsplit(str(url))
    if parsed.scheme != "https" or not parsed.hostname:
        raise RuntimeError("разрешены только HTTPS-ссылки на скачивание")
    tmp = path + ".part"
    last_t = [0.0]
    last_done = [-1]

    def hook(blocks, block_size, total):
        if not progress or total <= 0:
            return
        done = min(blocks * block_size, total)
        now = time.time()
        # Троттлинг: не чаще 4 раз/с, чтобы не забивать UI-очередь
        if now - last_t[0] < 0.25 and done != total and (done - last_done[0]) < max(total // 100, 1):
            return
        last_t[0] = now
        last_done[0] = done
        progress(done, total)

    try:
        req = urllib.request.Request(url, headers={"User-Agent": "KernelAI"})
        with urllib.request.urlopen(req, timeout=min(timeout, 60)) as response, open(tmp, "wb") as out:
            if urllib.parse.urlsplit(response.geturl()).scheme != "https":
                raise RuntimeError("переход на небезопасную HTTP-ссылку запрещён")
            declared = response.headers.get("Content-Length")
            if declared and int(declared) > max_bytes:
                raise RuntimeError("загружаемый файл превышает допустимый размер")
            received = 0
            deadline = time.monotonic() + timeout
            while True:
                if time.monotonic() > deadline:
                    raise TimeoutError("загрузка превысила допустимое время")
                block = response.read(1024 * 1024)
                if not block:
                    break
                received += len(block)
                if received > max_bytes:
                    raise RuntimeError("загружаемый файл превышает допустимый размер")
                out.write(block)
                if progress:
                    progress(received, int(declared) if declared and declared.isdigit() else 0)
            out.flush()
            os.fsync(out.fileno())
    except urllib.error.HTTPError as first_error:
        try:
            os.remove(tmp)
        except OSError:
            pass
        raise RuntimeError(
            f"сервер вернул HTTP {first_error.code} при скачивании. "
            "Проверьте, что файл опубликован и его имя совпадает со ссылкой в latest.json."
        ) from first_error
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
                if r.returncode == 22:
                    raise RuntimeError(
                        "сервер отклонил ссылку (HTTP 4xx/5xx). "
                        "Проверьте, что релиз опубликован и имя EXE совпадает со ссылкой в latest.json."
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
    # piper.exe needs VCRUNTIME140_1.dll as well: without it the system hint must
    # not claim that the runtime is complete.
    return all(os.path.exists(p) for p in candidates)


# ---------- чтение вложений: текст, код, Word, PDF ----------
_ATT_CACHE = {}
MAX_ATTACH_CHARS = 200_000
MAX_ATTACH_CACHE_ITEMS = 16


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
        with zipfile.ZipFile(path) as z:
            info = z.getinfo("word/document.xml")
            if info.file_size > 16 * 2**20:
                raise RuntimeError("Документ Word слишком велик для безопасного извлечения текста.")
            xml = z.read("word/document.xml").decode("utf-8", errors="replace")
        xml = re.sub(r"</w:p>", "\n", xml)
        xml = re.sub(r"<w:tab\s*/>", "\t", xml)
        xml = re.sub(r"<w:br[^>]*/>", "\n", xml)
        text = html.unescape(re.sub(r"<[^>]+>", "", xml))
    elif ext == ".pdf":
        try:
            from pypdf import PdfReader
        except ImportError:
            raise RuntimeError("для чтения PDF не хватает библиотеки pypdf (python -m pip install pypdf)")
        reader = PdfReader(path)
        if len(reader.pages) > 100:
            raise RuntimeError("В PDF слишком много страниц (максимум 100).")
        chunks = []
        used = 0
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
        text = "\n\n".join(chunks)
        if not text.strip():
            raise RuntimeError("в этом PDF нет текста (возможно, это скан, то есть картинки)")
    else:
        with open(path, "rb") as f:
            raw = f.read(MAX_ATTACH_CHARS * 4 + 1)
        for enc in ("utf-8-sig", "cp1251"):
            try:
                text = raw.decode(enc)
                break
            except UnicodeDecodeError:
                continue
        else:
            text = raw.decode("utf-8", errors="replace")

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


# ---------- запуск с запросом прав администратора (Windows) ----------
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

    verify_windows_authenticode(path, "O=Microsoft Corporation")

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
    "5 минут (по умолчанию)": "5m",
    "15 минут": "15m",
    "1 час": "1h",
    "Пока открыта программа": -1,
    "Выгружать сразу после ответа": 0,
}
CTX_OPTIONS = {
    "Авто (по умолчанию)": 0,
    "8 192": 8192,
    "16 384": 16384,
    "32 768": 32768,
    "65 536": 65536,
    "131 072": 131072,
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
        sys.excepthook = lambda t, v, tb: LOG.error("Необработанная ошибка", exc_info=(t, v, tb))
        threading.excepthook = lambda a: LOG.error("Ошибка в потоке", exc_info=(a.exc_type, a.exc_value, a.exc_traceback))
    except Exception:
        pass


def log_error(where, exc):
    try:
        LOG.error("%s: %r", where, exc, exc_info=exc if isinstance(exc, BaseException) else None)
    except Exception:
        pass


# ---------- «Повторить ответ» с пожеланием ----------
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


def ensure_piper_runtime():
    """Copy the Visual C++ runtime next to piper.exe.

    piper.exe is a separate native program, so it cannot use the DLLs bundled
    for the Python process unless they sit in its own folder (or in System32).
    Keeping them app-local makes TTS work even when the system runtime is
    incomplete and avoids an administrator prompt.
    """
    exe = find_piper_exe()
    if not exe:
        return False
    folder = os.path.dirname(exe)
    needed = ("vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll")
    if all(os.path.exists(os.path.join(folder, name)) for name in needed):
        return True
    sources = []
    for base in (
        getattr(sys, "_MEIPASS", None),
        os.path.dirname(os.path.abspath(sys.executable)),
        getattr(sys, "base_prefix", None),
        os.path.join(os.environ.get("SystemRoot", r"C:\Windows"), "System32"),
    ):
        if base and base not in sources:
            sources.append(base)
    for name in needed:
        destination = os.path.join(folder, name)
        if os.path.exists(destination):
            continue
        for base in sources:
            candidate = os.path.join(base, name)
            if os.path.isfile(candidate):
                try:
                    shutil.copy2(candidate, destination)
                    break
                except OSError:
                    continue
    return all(os.path.exists(os.path.join(folder, name)) for name in needed)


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


def verify_windows_authenticode(path, expected_organization, allow_unsigned=False):
    """Require a valid Windows Authenticode signature from the expected publisher."""
    if os.name != "nt":
        raise RuntimeError("проверка цифровой подписи установщика поддерживается только в Windows")
    expected_pattern = re.escape(expected_organization)
    script = ("$s=Get-AuthenticodeSignature -LiteralPath $env:KERNELAI_VERIFY_PATH; "
              "if ($s.Status -eq 'NotSigned') { exit 4 }; "
              "if ($s.Status -ne 'Valid') { exit 2 }; "
              f"if ($s.SignerCertificate.Subject -notmatch '{expected_pattern}') {{ exit 3 }}; "
              "Write-Output $s.SignerCertificate.Subject")
    env = os.environ.copy()
    env["KERNELAI_VERIFY_PATH"] = os.path.abspath(path)
    try:
        result = subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True, text=True, timeout=120, creationflags=NO_WINDOW, env=env,
        )
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError(
            "Windows не успел проверить цифровую подпись за 120 секунд. Проверьте подключение и повторите попытку."
        ) from exc
    if allow_unsigned and result.returncode == 4:
        return False
    if result.returncode != 0:
        try:
            os.remove(path)
        except OSError:
            pass
        raise RuntimeError("цифровая подпись установщика отсутствует, недействительна или принадлежит другому издателю")
    return result.stdout.strip()


def verify_ollama_installer(path):
    """Require a valid Windows Authenticode signature from Ollama Inc."""
    return verify_windows_authenticode(path, "O=Ollama Inc")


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
    try:
        ensure_piper_runtime()
    except Exception:
        pass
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
        if is_vc_missing_error(p.returncode) or "VCRUNTIME" in err.upper() or "MSVCP140" in err.upper():
            raise RuntimeError("VC_REDIST_MISSING")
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


def chat_matches(chat, query):
    q = query.lower()
    return q in chat.get("title", "").lower() or any(q in m.get("content", "").lower()
                                                     for m in chat.get("messages", []))


SUGGESTIONS = [
    ("Написать код", "Напиши код, который:"),
    ("Перевести текст", "Переведи с английского на русский:"),
    ("Улучшить текст", "Перепиши этот текст, чтобы он звучал лучше:"),
    ("Краткое содержание", "Сделай краткое содержание этого текста:"),
]


def parse_blocks(text):
    """Разбираем ответ на заголовки, пункты списков, абзацы и разделители."""
    blocks, para = [], []

    def flush():
        if para:
            blocks.append(("p", "\n".join(para)))
            para.clear()

    for line in text.split("\n"):
        if not line.strip():
            flush()
            continue
        head = re.match(r"^\s{0,3}(#{1,6})\s+(.*)$", line)
        bold_line = re.fullmatch(r"\s*\*\*(.+?)\*\*:?\s*", line)
        item = re.match(r"^(\s*)([-*+]|\d+[.)])\s+(.*)$", line)
        if re.fullmatch(r"\s*([-*_])\1{2,}\s*", line):
            flush()
            blocks.append(("hr",))
        elif head:
            flush()
            blocks.append(("h", len(head.group(1)), head.group(2).strip()))
        elif bold_line:
            flush()
            blocks.append(("h", 3, bold_line.group(1).strip()))
        elif item:
            flush()
            blocks.append(("li", len(item.group(1)), item.group(2), item.group(3)))
        else:
            para.append(line)
    flush()
    return blocks


def inline_segments(text):
    """Делим строку на куски: обычный, **жирный**, `код`."""
    segs = []
    for part in re.split(r"(\*\*.+?\*\*|`[^`\n]+`)", text):
        if not part:
            continue
        if part.startswith("**") and part.endswith("**") and len(part) > 4:
            segs.append((part[2:-2], "bold"))
        elif part.startswith("`") and part.endswith("`") and len(part) > 2:
            segs.append((part[1:-1], "code"))
        else:
            segs.append((part, ""))
    return segs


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


def _valid_ollama_executable(path):
    try:
        with open(path, "rb") as f:
            return f.read(2) == b"MZ" and os.path.getsize(path) >= 1_000_000
    except OSError:
        return False


def ollama_portable_dir():
    return os.path.join(data_dir(), "ollama")


def ollama_portable_executable():
    path = os.path.join(ollama_portable_dir(), "ollama.exe")
    return path if _valid_ollama_executable(path) else None


def is_portable_ollama(path):
    try:
        return os.path.normcase(os.path.abspath(path or "")) == os.path.normcase(
            os.path.abspath(os.path.join(ollama_portable_dir(), "ollama.exe")))
    except (OSError, TypeError):
        return False


def find_installed_ollama():
    candidates = [shutil.which("ollama")]
    local = os.environ.get("LOCALAPPDATA", "")
    if local:
        candidates.append(os.path.join(local, "Programs", "Ollama", "ollama.exe"))
    for variable in ("ProgramW6432", "ProgramFiles"):
        base = os.environ.get(variable, "")
        if base:
            candidates.append(os.path.join(base, "Ollama", "ollama.exe"))
    for candidate in candidates:
        if not candidate:
            continue
        try:
            path = os.path.abspath(candidate)
            # Ignore stale PATH entries and empty Windows app execution aliases.
            if _valid_ollama_executable(path):
                return path
        except OSError:
            continue
    return None


def find_ollama():
    """Prefer a normal installation, then the private standalone copy."""
    return find_installed_ollama() or ollama_portable_executable()


def latest_ollama_portable_asset():
    request = urllib.request.Request(
        OLLAMA_RELEASE_API,
        headers={"User-Agent": "KernelAI", "Accept": "application/vnd.github+json"},
    )
    with urllib.request.urlopen(request, timeout=20) as response:
        release = json.loads(response.read(2 * 1024 * 1024).decode("utf-8"))
    if not isinstance(release, dict) or release.get("draft") or release.get("prerelease"):
        raise RuntimeError("GitHub не вернул последний стабильный выпуск Ollama.")
    tag = str(release.get("tag_name") or "")
    if not re.fullmatch(r"v?\d+(?:\.\d+){1,3}", tag):
        raise RuntimeError("GitHub вернул выпуск Ollama без корректного номера версии.")
    asset = next((item for item in release.get("assets", [])
                  if item.get("name") == OLLAMA_PORTABLE_ASSET), None)
    if not asset:
        raise RuntimeError("В последнем выпуске Ollama не найден официальный Windows ZIP.")
    url = asset.get("browser_download_url", "")
    if not url.startswith("https://github.com/ollama/ollama/releases/download/"):
        raise RuntimeError("GitHub вернул неожиданную ссылку на архив Ollama.")
    size = int(asset.get("size") or 0)
    if size <= 0 or size > OLLAMA_PORTABLE_MAX_DOWNLOAD:
        raise RuntimeError("Размер архива Ollama отсутствует или превышает допустимый предел.")
    digest = str(asset.get("digest") or "")
    if digest and not re.fullmatch(r"sha256:[0-9a-fA-F]{64}", digest):
        raise RuntimeError("GitHub вернул некорректную SHA-256 сумму архива Ollama.")
    return {
        "version": tag,
        "url": url,
        "size": size,
        "sha256": digest.partition(":")[2].lower() if digest else None,
    }


def _verify_ollama_binary_signature(path):
    """Return False for unsigned files; reject invalid signatures and other publishers."""
    return bool(verify_windows_authenticode(path, "O=Ollama Inc", allow_unsigned=True))


def install_portable_ollama(progress=None, status=None, update=False):
    """Download and atomically replace Ollama's standalone Windows runtime."""
    current = ollama_portable_executable()
    if update and not current:
        raise RuntimeError("Портативная Ollama не установлена.")
    release = latest_ollama_portable_asset()
    current_version_text = get_ollama_version(current) if current else ""
    current_version_match = re.search(r"\d+(?:\.\d+)+", current_version_text)
    release_version = version_tuple(release["version"])
    current_version = version_tuple(current_version_match.group(0)) if current_version_match else ()
    if current and current_version and release_version == current_version:
        return {"executable": current, "version": release["version"], "unchanged": True}

    downloads = os.path.join(data_dir(), "downloads")
    os.makedirs(downloads, exist_ok=True)
    archive = os.path.join(downloads, "ollama-windows-amd64.zip")
    stage = ollama_portable_dir() + ".staging-" + uuid.uuid4().hex
    backup = ollama_portable_dir() + ".backup-" + uuid.uuid4().hex
    if status:
        status("Скачиваю автономный движок Ollama…")
    try:
        download_to(release["url"], archive, progress,
                    max_bytes=OLLAMA_PORTABLE_MAX_DOWNLOAD, timeout=3600)
        if os.path.getsize(archive) != release["size"]:
            raise RuntimeError("Размер загруженного архива Ollama не совпал с данными GitHub.")
        if release["sha256"]:
            verify_sha256(archive, release["sha256"])
        if os.path.getsize(archive) < 1_000_000:
            raise RuntimeError("Архив Ollama слишком маленький и не похож на полный выпуск.")
        if status:
            status("Проверяю архив Ollama…")
        os.makedirs(stage, exist_ok=False)
        safe_extract_zip(archive, stage, max_bytes=OLLAMA_PORTABLE_MAX_UNPACKED, max_files=20_000)
        candidates = []
        for root, _, files in os.walk(stage):
            if "ollama.exe" in {name.lower() for name in files}:
                candidate = os.path.join(root, next(name for name in files if name.lower() == "ollama.exe"))
                libs = os.path.join(root, "lib", "ollama")
                if _valid_ollama_executable(candidate) and os.path.isdir(libs) and os.listdir(libs):
                    candidates.append(candidate)
        if len(candidates) != 1:
            raise RuntimeError("В архиве не найдена однозначная пара ollama.exe и lib\\ollama.")
        executable = candidates[0]
        # If signed, require Ollama Inc.; an unsigned binary is accepted only
        # after the archive digest (when available) and ZIP structure checks above.
        _verify_ollama_binary_signature(executable)
        source_dir = os.path.dirname(executable)
        if status:
            status("Подготавливаю автономную Ollama…")
        destination = ollama_portable_dir()
        os.makedirs(os.path.dirname(destination), exist_ok=True)
        if os.path.exists(destination):
            if not os.path.isdir(destination):
                raise RuntimeError("Папка автономной Ollama занята файлом; её нельзя безопасно обновить.")
            if current and _OLLAMA_PROCESS is not None and _OLLAMA_PROCESS.poll() is None:
                stop_ollama()
            elif update and is_running():
                raise RuntimeError("Перед обновлением автономной Ollama закройте её внешний процесс и повторите попытку.")
            os.replace(destination, backup)
        try:
            os.replace(source_dir, destination)
        except Exception:
            if os.path.isdir(backup) and not os.path.exists(destination):
                os.replace(backup, destination)
            raise
        installed = os.path.join(destination, "ollama.exe")
        if not _valid_ollama_executable(installed):
            if os.path.isdir(backup):
                shutil.rmtree(destination, ignore_errors=True)
                os.replace(backup, destination)
            raise RuntimeError("После распаковки автономный файл Ollama не прошёл проверку.")
        if not get_ollama_version(installed):
            if os.path.isdir(backup):
                shutil.rmtree(destination, ignore_errors=True)
                os.replace(backup, destination)
            else:
                shutil.rmtree(destination, ignore_errors=True)
            raise RuntimeError("Автономный файл Ollama распакован, но не запускается.")
        return {"executable": installed, "version": release["version"],
                "unchanged": False, "backup": backup if os.path.isdir(backup) else None}
    finally:
        try:
            os.remove(archive)
        except OSError:
            pass
        shutil.rmtree(stage, ignore_errors=True)


def finalize_portable_ollama_update(result):
    backup = (result or {}).get("backup")
    if backup:
        shutil.rmtree(backup, ignore_errors=True)


def rollback_portable_ollama_update(result):
    backup = (result or {}).get("backup")
    if not backup or not os.path.isdir(backup):
        return False
    stop_ollama()
    destination = ollama_portable_dir()
    shutil.rmtree(destination, ignore_errors=True)
    os.replace(backup, destination)
    set_ollama_installed(True, os.path.join(destination, "ollama.exe"))
    return True


def get_ollama_version(executable):
    try:
        result = subprocess.run([executable, "--version"], capture_output=True, text=True,
                                timeout=10, creationflags=NO_WINDOW, cwd=HOME)
        return (result.stdout or result.stderr).strip() if result.returncode == 0 else ""
    except Exception:
        return ""


def is_running():
    try:
        with ollama_request("/api/tags", timeout=2):
            return True
    except Exception:
        return False


def start_ollama():
    """Start the Ollama server silently and at most once; never open a console window."""
    global _OLLAMA_PROCESS
    with _OLLAMA_START_LOCK:
        if _OLLAMA_SHUTDOWN_REQUESTED:
            return False
        if is_running():
            return True
        exe = find_ollama()
        if not exe:
            return False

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
                cwd=HOME,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                close_fds=True,
                creationflags=creationflags,
                startupinfo=startupinfo,
            )
            _OLLAMA_PROCESS = process

        for _ in range(30):
            if is_running():
                return True
            if process.poll() is not None:
                _OLLAMA_PROCESS = None
                return False
            time.sleep(0.5)
        return is_running()


def stop_ollama(shutdown=False):
    """Stop only the Ollama process tree that this app started itself."""
    global _OLLAMA_PROCESS, _OLLAMA_SHUTDOWN_REQUESTED
    with _OLLAMA_START_LOCK:
        if shutdown:
            _OLLAMA_SHUTDOWN_REQUESTED = True
        process = _OLLAMA_PROCESS
        _OLLAMA_PROCESS = None
    if process is None or process.poll() is not None:
        return False
    try:
        if os.name == "nt":
            subprocess.run(["taskkill.exe", "/PID", str(process.pid), "/T", "/F"],
                           capture_output=True, timeout=10, creationflags=NO_WINDOW)
        else:
            process.terminate()
        try:
            process.wait(timeout=5)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait(timeout=3)
        return True
    except Exception as exc:
        log_error("остановка запущенной приложением Ollama", exc)
        return False


def installed_models():
    with ollama_request("/api/tags", timeout=5) as r:
        data = json.load(r)
    return {m["name"] for m in data.get("models", [])}


# ---------- мониторинг системы ----------

# (ключ, полное название, короткое название для боковой панели)
METRICS = [
    ("cpu_load", "Нагрузка процессора", "ЦП"),
    ("gpu_load", "Нагрузка видеокарты", "ГПУ"),
    ("ram", "Загруженность оперативной памяти", "ОЗУ"),
]
DEFAULT_METRICS = ["cpu_load", "gpu_load", "ram"]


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

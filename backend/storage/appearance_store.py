"""Local storage for appearance profiles and deduplicated wallpaper assets."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile

from backend import core


def folder():
    return Path(core.data_dir()) / "appearance"


def atomic_write(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
        temp = Path(stream.name)
        try:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        except BaseException:
            stream.close()
            temp.unlink(missing_ok=True)
            raise
    try:
        os.replace(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def start_wallpaper_session():
    """Only collect between sessions: open editors may still undo a wallpaper change."""
    import sqlite3
    directory = folder()
    directory.mkdir(parents=True, exist_ok=True)
    guard = sqlite3.connect(directory / "sessions.sqlite", isolation_level=None,
                            check_same_thread=False, timeout=5)
    try:
        # A read transaction on the schema holds a shared lock until close().
        guard.execute("BEGIN")
        guard.execute("SELECT count(*) FROM sqlite_master").fetchone()
        guard.execute("PRAGMA busy_timeout=0")
        try:
            guard.execute("COMMIT")
            guard.execute("BEGIN EXCLUSIVE")
        except sqlite3.OperationalError:
            pass
        else:
            try:
                collect_unused_wallpapers(directory)
            except (OSError, ValueError, TypeError, KeyError):
                # If any library (including a recovery copy) is unreadable, keep all assets.
                pass
            finally:
                guard.execute("COMMIT")
        guard.execute("PRAGMA busy_timeout=5000")
        guard.execute("BEGIN")
        guard.execute("SELECT count(*) FROM sqlite_master").fetchone()
        return guard
    except Exception:
        guard.close()
        raise


def collect_unused_wallpapers(directory):
    if not (directory / "profiles.json").is_file():
        return
    used = set()
    for path in directory.glob("profiles*.json"):
        library = json.loads(path.read_text(encoding="utf-8"))
        if library["version"] != 1:
            return
        for theme in [library["draft"], *(p["theme"] for p in library["profiles"])]:
            if "image" in theme:
                used.add(theme["image"])
    for path in directory.iterdir():
        if re.fullmatch(r"[a-f0-9]{64}\.(?:png|jpeg|webp)", path.name) and path.name not in used:
            path.unlink(missing_ok=True)


def load():
    path = folder() / "profiles.json"
    try:
        if path.stat().st_size > 4 * 1024**2:
            raise ValueError("profiles.json is too large")
        return json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return None
    except (ValueError, OSError) as exc:
        core.log_error("appearance", exc)
        return {"error": True}


def save(value):
    if not isinstance(value, dict) or value.get("version") != 1:
        raise ValueError("Invalid appearance library")
    backup_original = bool(value.get("backup_original"))
    payload = {key: item for key, item in value.items() if key != "backup_original"}
    data = json.dumps(payload, ensure_ascii=False, allow_nan=False).encode("utf-8")
    if len(data) > 4 * 1024**2:
        raise ValueError("Invalid appearance library")
    path = folder() / "profiles.json"
    if backup_original and path.exists():
        import uuid
        atomic_write(folder() / f"profiles-recovery-{uuid.uuid4().hex}.json", path.read_bytes())
    atomic_write(path, data)
    return True


def put_image(uri):
    header, encoded = uri.split(",", 1)
    if header not in {"data:image/jpeg;base64", "data:image/png;base64", "data:image/webp;base64"} or len(encoded) > 24 * 1024**2:
        raise ValueError("Invalid image")
    data = base64.b64decode(encoded, validate=True)
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        ext = "png"
    elif data.startswith(b"\xff\xd8\xff"):
        ext = "jpeg"
    elif data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        ext = "webp"
    else:
        raise ValueError("Invalid image format")
    if header != f"data:image/{ext};base64":
        raise ValueError("Invalid image type")
    key = hashlib.sha256(data).hexdigest() + "." + ext
    path = folder() / key
    if not path.exists():
        atomic_write(path, data)
    return key


def get_image(key):
    if not isinstance(key, str) or not re.fullmatch(r"[a-f0-9]{64}\.(?:png|jpeg|webp)", key):
        raise ValueError("Invalid image key")
    data = (folder() / key).read_bytes()
    return f"data:image/{key.split('.')[-1]};base64," + base64.b64encode(data).decode("ascii")


def export(window, value):
    import webview
    data = json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False).encode("utf-8")
    if len(data) > 26 * 1024**2:
        raise ValueError("Profile is too large")
    mode = webview.FileDialog.SAVE if hasattr(webview, "FileDialog") else webview.SAVE_DIALOG
    chosen = window.create_file_dialog(mode, save_filename="kernel-theme.json", file_types=("JSON (*.json)",))
    if chosen:
        path = Path(chosen if isinstance(chosen, str) else chosen[0])
        atomic_write(path, data)
    return bool(chosen)


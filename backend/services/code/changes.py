"""Preview, commit and reverse one approved Kernel Code filesystem operation.

The host owns the permission dialog. A preview is bound to this instance and
consumed once. No user-provided path is ever taken from an approval response.
"""
from __future__ import annotations

import codecs
import copy
import difflib
import hashlib
import json
import os
import stat
import tempfile
import time
import uuid
from contextlib import nullcontext
from dataclasses import dataclass
from pathlib import Path

from backend.services.code.project_fs import (
    IGNORED_DIRS, MAX_VIEW_BYTES, ProjectFS, checked_bytes, checked_stat,
    decode_text, exact_child, relative_name,
)
from backend.storage.code_store import PROFILE_LOCK

MAX_BACKUP = 512 * 1024**2
MAX_ENTRIES = 20_000
MAX_DIFF_CHARS = 512_000
TOOLS = {"write_file", "edit_file", "create_directory", "delete_path", "rename_path"}


def _cancelled(stop):
    if stop is not None and stop.is_set():
        raise InterruptedError("Действие остановлено.")


def _require(condition):
    if not condition:
        raise RuntimeError("Конфликт версий. Проверьте проект и заново подтвердите действие.")


@dataclass(frozen=True)
class Snapshot:
    digest: str | None
    size: int = 0
    count: int = 0
    directory: bool = False


MISSING = Snapshot(None)
EMPTY_DIR = Snapshot(hashlib.sha256(b"directory").hexdigest(), directory=True)


def _file_snapshot(raw):
    return Snapshot(hashlib.sha256(raw).hexdigest(), len(raw), 1)


def _snapshot(path, *, copy_to=None, stop=None):
    """Fingerprint a file or a complete tree, optionally copying the same bytes.

    For destructive operations fail closed on *any* unreadable or excluded node.
    No project walk filters or symlink-following copy utilities are used.
    """
    _cancelled(stop)
    try:
        info = checked_stat(path)
    except FileNotFoundError:
        return MISSING
    directory = stat.S_ISDIR(info.st_mode)
    total = files = visited = 0
    tree = hashlib.sha256(b"directory")
    pending = [("", path)]
    while pending:
        _cancelled(stop)
        rel, source = pending.pop()
        visited += 1
        if visited > MAX_ENTRIES:
            raise ValueError("Слишком много объектов для резервной копии.")
        if rel:
            _require(relative_name(rel) == rel)
            if ProjectFS.is_secret(rel) or source.name.casefold() in IGNORED_DIRS:
                raise PermissionError("Папка содержит закрытые или служебные файлы.")
            exact_child(path, rel, must_exist=True)
        current = checked_stat(source)
        target = None
        if copy_to is not None:
            target = exact_child(copy_to, rel) if rel else copy_to
        if stat.S_ISDIR(current.st_mode):
            if target:
                target.mkdir()
            names = sorted(os.listdir(source), reverse=True)
            if visited + len(pending) + len(names) > MAX_ENTRIES:
                raise ValueError("Слишком много объектов для резервной копии.")
            pending.extend(((f"{rel}/{n}" if rel else n), source / n) for n in names)
            file_hash = None
        else:
            if current.st_size + total > MAX_BACKUP:
                raise ValueError("Слишком большой объём для резервной копии.")
            digest = hashlib.sha256()
            written = 0
            with source.open("rb") as stream, (target.open("xb") if target else nullcontext()) as out:
                _require(os.path.samestat(current, os.fstat(stream.fileno())))
                while block := stream.read(1024**2):
                    _cancelled(stop)
                    written += len(block)
                    if total + written > MAX_BACKUP:
                        raise ValueError("Превышен лимит резервной копии.")
                    digest.update(block)
                    if out:
                        out.write(block)
                if out:
                    out.flush()
                    os.fsync(out.fileno())
            _require(written == current.st_size)
            if target and os.name != "nt":
                target.chmod(stat.S_IMODE(current.st_mode) & 0o777)
            total += written
            files += 1
            file_hash = digest.hexdigest()
        after = checked_stat(source)
        _require(os.path.samestat(current, after) and current.st_mtime_ns == after.st_mtime_ns)
        if rel:
            tree.update(json.dumps([rel, file_hash], ensure_ascii=False).encode("utf-8"))
    return Snapshot(tree.hexdigest() if directory else file_hash, total, files, directory)


def _text_diff(old_path, new_path, old_raw, new_raw):
    old, new = decode_text(old_raw), decode_text(new_raw)
    left, right = old.splitlines(keepends=True), new.splitlines(keepends=True)
    lines = difflib.unified_diff(left, right, fromfile="a/" + old_path, tofile="b/" + new_path, n=2)
    added = removed = length = 0
    chunks = []
    for index, line in enumerate(lines):
        length += len(line)
        if length > MAX_DIFF_CHARS:
            raise ValueError("Слишком большая разница для просмотра. Разбейте правку на части.")
        if index >= 2:
            added += line.startswith("+")
            removed += line.startswith("-")
        chunks.append(line if line.endswith("\n") else line + "\n\\ No newline at end of file\n")
    return "".join(chunks), added, removed


def _write_bytes(before: bytes, args, edit: bool):
    original = decode_text(before)
    bom = codecs.BOM_UTF8 if before.startswith(codecs.BOM_UTF8) else b""

    def formatted(value):
        if not isinstance(value, str):
            raise ValueError("Требуется текст.")
        if "\r\n" in original and "\n" not in original.replace("\r\n", ""):
            return value.replace("\r\n", "\n").replace("\n", "\r\n")
        return value

    if edit:
        old, new = formatted(args["old_text"]), formatted(args["new_text"])
        replace_all = args.get("replace_all", False)
        if type(replace_all) is not bool:
            raise ValueError("Ожидается логическое значение replace_all.")
        occurrences = original.count(old) if old else 0
        if not occurrences or (occurrences != 1 and not replace_all):
            raise ValueError("Фрагмент отсутствует, пуст или неоднозначен. Уточните замену.")
        if len(original) + occurrences * (len(new) - len(old)) > MAX_VIEW_BYTES:
            raise ValueError("Результат превышает 2 МиБ.")
        result = original.replace(old, new)
    else:
        result = formatted(args["content"])
        if bom:
            result = result.removeprefix("\ufeff")
    raw = bom + result.encode("utf-8")
    if len(raw) > MAX_VIEW_BYTES:
        raise ValueError("Результат превышает 2 МиБ.")
    decode_text(raw)
    return raw


def _publish(source: Path, destination: Path):
    # Windows rename fails when a destination already exists. On POSIX use
    # link+unlink for regular files to avoid clobbering a new destination.
    if os.path.lexists(destination):
        raise FileExistsError("Путь назначения уже занят.")
    if os.name != "nt" and source.is_file():
        os.link(source, destination)
        source.unlink()
    else:
        source.rename(destination)


def _stage_write(path, raw, expected, stop):
    out = tempfile.NamedTemporaryFile(dir=path.parent, delete=False)
    temp = Path(out.name)
    try:
        with out:
            out.write(raw)
            out.flush()
            os.fsync(out.fileno())
        if expected and os.name != "nt":
            temp.chmod(stat.S_IMODE(checked_stat(path).st_mode) & 0o777)
        _require(_snapshot(temp, stop=stop) == _file_snapshot(raw))
        _require(_snapshot(path, stop=stop).digest == expected)
        _cancelled(stop)
        if expected:
            os.replace(temp, path)
        else:
            _publish(temp, path)
    finally:
        temp.unlink(missing_ok=True)


def _remove(path, expected, stop):
    """Move the approved object aside before deleting its verified contents."""
    temporary = path.with_name(".kernel-remove-" + uuid.uuid4().hex)
    _cancelled(stop)
    _publish(path, temporary)
    try:
        _require(_snapshot(temporary).digest == expected)
    except Exception:
        _publish(temporary, path)
        raise
    if temporary.is_dir():
        # The snapshot has rejected all symbolic links and special files.
        for folder, _, names in os.walk(temporary, topdown=False, followlinks=False):
            folder = exact_child(temporary, Path(folder).relative_to(temporary).as_posix(), must_exist=True)
            for name in names:
                exact_child(folder, name, must_exist=True).unlink()
            folder.rmdir()
    else:
        temporary.unlink()


class Changes:
    def __init__(self, store, project_id, task_id):
        self.store = store
        self.project_id = project_id
        self.task_id = task_id
        project = store.get_project(project_id)
        if not project:
            raise ValueError("Проект закрыт.")
        self.fs = ProjectFS(project["path"])
        self._pending = None

    def _task(self):
        self.fs.check_root()
        project = self.store.get_project(self.project_id)
        _require(project and self.fs.identity == project["identity"])
        task = self.store.get_task(self.project_id, self.task_id)
        if not task:
            raise ValueError("Задача не найдена.")
        return task

    def _find(self, task, change_id):
        for change in task["changes"]:
            if change["id"] == change_id:
                # Only journals with complete version metadata can authorize an
                # undo. An older K backup alone does not establish that version.
                kind = change.get("kind")
                if kind not in {"write", "create", "mkdir", "delete", "rename"}:
                    raise ValueError("Неизвестный тип изменения.")
                for side, expected in (("before", kind not in {"mkdir", "create"}),
                                       ("after", kind != "delete")):
                    digest = change.get(side + "_hash")
                    if change.get(side + "_exists") is not expected or (
                            expected and (not isinstance(digest, str) or len(digest) != 64)
                    ) or (not expected and digest is not None):
                        raise ValueError("Журнал изменений не содержит проверяемых версий.")
                _require((kind == "rename") == bool(change.get("new_path")))
                _require(kind != "rename" or change["before_hash"] == change["after_hash"])
                _require(kind != "mkdir" or change["after_hash"] == EMPTY_DIR.digest)
                target = self.fs.resolve(relative_name(change.get("new_path") or change["path"]))
                parents = change.get("parents")
                _require(isinstance(parents, list))
                for rel in parents:
                    _require(self.fs.resolve(relative_name(rel)) in target.parents)
                return change
        raise ValueError("Изменение не найдено.")

    def _backup(self, change, side):
        if side == "after" and change["kind"] == "rename":
            side = "before"
        return self.store.backup_path(self.project_id, self.task_id, change["id"], side)

    def _verified(self, change, side, stop=None):
        expected = change[side + "_hash"]
        if not expected:
            return None
        backup = self._backup(change, side)
        if _snapshot(backup, stop=stop).digest != expected:
            raise RuntimeError("Резервная копия отсутствует или повреждена. Операция отменена.")
        return backup

    def _parents(self, target):
        missing = []
        for parent in target.parents:
            if parent == self.fs.root:
                break
            if not parent.exists():
                missing.append(self.fs.rel(parent))
            elif not parent.is_dir():
                raise NotADirectoryError(parent.name)
        return missing[::-1]

    @staticmethod
    def _identity(path):
        try:
            info = checked_stat(path)
        except FileNotFoundError:
            return None
        return f"{info.st_dev}:{info.st_ino}"

    def _identities(self, plan):
        """Bind approval to the existing targets and all parent directories."""
        versions = {}
        for name in (plan["path"], plan["new_path"]):
            if name:
                path = self.fs.resolve(name)
                while path != self.fs.root:
                    versions[path] = self._identity(path)
                    path = path.parent
        return versions

    def _prepare(self, plan, undo, raw=None):
        self._pending = (copy.deepcopy(plan), undo, raw, self._identities(plan))
        return plan

    def preview_mutation(self, tool, args, reads):
        self._pending = None
        if tool not in TOOLS:
            raise ValueError("Неизвестная операция с файлами.")
        self._task()
        rel = relative_name(args["path"])
        source = self.fs.resolve(rel)
        before = _snapshot(source)
        destination = source
        new_rel = None
        data = None
        added = removed = 0
        if tool in {"write_file", "edit_file"}:
            if before.directory:
                raise IsADirectoryError(rel)
            if before == MISSING and tool == "edit_file":
                raise FileNotFoundError(rel)
            if before != MISSING:
                read = reads.get(rel)
                complete = isinstance(read, str) or (isinstance(read, dict) and read.get("complete") is True)
                digest = read.get("sha256") if isinstance(read, dict) else read
                if digest != before.digest or (tool == "write_file" and not complete):
                    raise PermissionError("Сначала прочитайте актуальную версию файла инструментом read_file.")
            old = checked_bytes(source, MAX_VIEW_BYTES) if before != MISSING else b""
            if before != MISSING:
                _require(_file_snapshot(old) == before)
            data = _write_bytes(old, args, tool == "edit_file")
            after = _file_snapshot(data)
            if before == after:
                raise ValueError("Содержимое уже совпадает.")
            kind = "create" if before == MISSING else "write"
            diff, added, removed = _text_diff(rel, rel, old, data)
            diff = diff or "Создание пустого файла или изменение метки UTF-8."
        elif tool == "create_directory":
            if before != MISSING:
                raise FileExistsError("Путь уже существует.")
            kind, after, diff = "mkdir", EMPTY_DIR, "Создание каталога."
        elif before == MISSING:
            raise FileNotFoundError(rel)
        elif tool == "rename_path":
            new_rel = relative_name(args["new_path"])
            destination = self.fs.resolve(new_rel)
            if destination.exists() or source in destination.parents:
                raise FileExistsError("Путь назначения занят или находится внутри исходного каталога.")
            kind, after = "rename", before
            diff = f"Перемещение без замены. Файлов {before.count}, байт {before.size}."
        else:
            kind, after = "delete", MISSING
            diff = f"Удаление. Файлов {before.count}, байт {before.size}."
            if not before.directory and before.size <= MAX_VIEW_BYTES:
                raw = checked_bytes(source, MAX_VIEW_BYTES)
                _require(_file_snapshot(raw) == before)
                try:
                    details, added, removed = _text_diff(rel, rel, raw, b"")
                    diff += "\n" + details
                except ValueError:
                    diff += "\nДвоичный или слишком большой файл."
        parents = self._parents(destination)
        if parents:
            diff = "Создание папок " + ", ".join(parents) + "\n" + diff
        plan = {"id": uuid.uuid4().hex[:24], "path": rel, "new_path": new_rel, "kind": kind,
                "before_hash": before.digest, "after_hash": after.digest, "parents": parents,
                "before_exists": before != MISSING, "after_exists": after != MISSING,
                "directory": before.directory or after.directory, "added": added, "removed": removed,
                "diff": diff}
        return self._prepare(plan, False, data)

    def diff_change(self, change_id):
        change = self._find(self._task(), change_id)
        self.fs.resolve(relative_name(change["path"]))
        old, new = self._verified(change, "before"), self._verified(change, "after")
        if change["kind"] == "rename":
            self.fs.resolve(relative_name(change["new_path"]))
            return f"{change['path']} → {change['new_path']}"
        if change["directory"]:
            return f"Изменение каталога {change['path']}."
        try:
            return _text_diff(change["path"], change["path"],
                              checked_bytes(old, MAX_VIEW_BYTES) if old else b"",
                              checked_bytes(new, MAX_VIEW_BYTES) if new else b"")[0] or "Пустой файл."
        except ValueError:
            return "Двоичный или слишком большой файл."

    def _matches(self, change, after, stop=None):
        old = self.fs.resolve(relative_name(change["path"]))
        if change["kind"] == "rename":
            new = self.fs.resolve(relative_name(change["new_path"]))
            if (old if after else new).exists():
                return False
            if after:
                old = new
        return _snapshot(old, stop=stop).digest == change["after_hash" if after else "before_hash"]

    def preview_revert(self, change_id):
        self._pending = None
        task = self._task()
        change = self._find(task, change_id)
        if change.get("reverted") or change.get("state") not in {"applied", "prepared", "reverting"}:
            raise RuntimeError("Изменение не поддерживает откат или уже отменено.")
        affected = {change["path"], change["new_path"]} - {None}
        for newer in task["changes"][task["changes"].index(change) + 1:]:
            if (not newer.get("reverted") and newer.get("state") != "failed"
                    and affected.intersection({newer["path"], newer.get("new_path")})):
                raise RuntimeError("Сначала отмените более поздние изменения файла.")
        previous = change["state"] != "applied" and self._matches(change, False)
        if not previous:
            _require(self._matches(change, True))
            for rel, expected in change.get("created_dirs", {}).items():
                _require(self._identity(self.fs.resolve(rel)) == expected)
        diff = self.diff_change(change_id)
        plan = {**change, "unchanged": previous,
                "diff": ("Файлы уже в исходном состоянии. Закрыть запись журнала." if previous else
                         "Отменить показанное изменение.\n" + diff)}
        return self._prepare(plan, True)

    def _record(self, task, plan, raw, stop):
        change = {key: value for key, value in plan.items() if key != "diff"}
        change.update(state="prepared", ts=time.time(), reverted=False, backup=None)
        folder = self.store.change_folder(self.project_id, self.task_id, change["id"])
        folder.mkdir(parents=True, exist_ok=False)
        if change["before_exists"]:
            backup = self._backup(change, "before")
            backup.parent.mkdir(parents=True, exist_ok=True)
            src = self.fs.resolve(change["path"], must_exist=True)
            _require(_snapshot(src, copy_to=backup, stop=stop).digest == change["before_hash"])
            change["backup"] = backup.relative_to(folder).as_posix()
            self._verified(change, "before", stop)
        if raw is not None or change["kind"] == "mkdir":
            after = self._backup(change, "after")
            after.parent.mkdir(parents=True, exist_ok=True)
            if raw is not None:
                with after.open("xb") as out:
                    out.write(raw)
                    out.flush()
                    os.fsync(out.fileno())
            else:
                after.mkdir()
            self._verified(change, "after", stop)
        _cancelled(stop)
        task["changes"].append(change)
        self.store.save_task(task)
        return change

    def _perform(self, change, undo, raw, stop):
        kind = change["kind"]
        source = self.fs.resolve(change["path"])
        destination = self.fs.resolve(change["new_path"]) if kind == "rename" else source
        parents = change["parents"]
        if not undo:
            _require(self._parents(destination) == parents)
            change["created_dirs"] = {}
            for rel in parents:
                _cancelled(stop)
                parent = self.fs.resolve(rel)
                parent.mkdir()
                change["created_dirs"][rel] = self._identity(parent)
        _require(self._matches(change, undo, stop))
        _cancelled(stop)
        if kind == "rename":
            original, target = (destination, source) if undo else (source, destination)
            _publish(original, target)
        elif kind == "write" or (kind == "create" and not undo):
            if undo:
                raw = checked_bytes(self._verified(change, "before", stop), MAX_VIEW_BYTES)
                _require(_file_snapshot(raw).digest == change["before_hash"])
            _stage_write(source, raw, change["after_hash" if undo else "before_hash"], stop)
        elif kind == "mkdir" and not undo:
            source.mkdir()
            change["created_dirs"][change["path"]] = self._identity(source)
        elif kind == "delete" and undo:
            backup = self._verified(change, "before", stop)
            with tempfile.TemporaryDirectory(dir=source.parent) as temp:
                staged = Path(temp) / "restored"
                _require(_snapshot(backup, copy_to=staged, stop=stop).digest == change["before_hash"])
                _require(_snapshot(staged, stop=stop).digest == change["before_hash"])
                _cancelled(stop)
                _publish(staged, source)
        else:
            _remove(source, change["after_hash" if undo else "before_hash"], stop)
        if undo:
            for rel in reversed(parents):
                parent = self.fs.resolve(relative_name(rel))
                _require(parent in destination.parents)
                expected = change.get("created_dirs", {}).get(rel)
                if expected and self._identity(parent) == expected and not any(parent.iterdir()):
                    parent.rmdir()

    def _apply(self, plan, undo, stop):
        with PROFILE_LOCK:
            pending, self._pending = self._pending, None
            if not pending or pending[1] != undo or pending[0] != plan:
                raise PermissionError("План изменён или уже использован.")
            plan, _, raw, identities = pending
            _cancelled(stop)
            task = self._task()
            _require(identities == self._identities(plan))
            if undo:
                change = self._find(task, plan["id"])
                _require(change == {k: v for k, v in plan.items() if k not in {"diff", "unchanged"}})
                self._verified(change, "before", stop)
                self._verified(change, "after", stop)
                _require(self._matches(change, not plan["unchanged"], stop))
                change["state"] = "reverting"
                self.store.save_task(task)
            else:
                _require(self._matches(plan, False, stop))
                change = self._record(task, plan, raw, stop)
            # If the process stops here, the task and copies contain both hashes.
            # A new preview can recover the operation, never blindly repeat it.
            if not undo or not plan["unchanged"]:
                _require(identities == self._identities(plan))
                self._perform(change, undo, raw, stop)
            _require(self._matches(change, not undo))
            change.update(state="reverted" if undo else "applied", reverted=undo)
            self.store.save_task(task)
            return {"ok": True, "change": change, "diff": plan["diff"],
                    "message": ("Отменено " if undo else "Применено ") + change["path"]}

    def apply_mutation(self, plan, stop=None):
        return self._apply(plan, False, stop)

    def apply_revert(self, plan, stop=None):
        return self._apply(plan, True, stop)

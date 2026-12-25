"""Noninteractive, bounded project processes. Commands run with the user's OS rights."""
from __future__ import annotations

import os
import subprocess
import threading
import time
import uuid
from collections import deque
from dataclasses import dataclass, field

from .launch import Plan, powershell
from .protocol import clean

NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0)
CREATE_SUSPENDED = 0x4
MAX_STORED_OUTPUT = 256 * 1024
MAX_LINE_BYTES = 64 * 1024
MAX_COMMANDS = 50
MAX_ACTIVE = 8
MAX_LINES = 4096


def _decode(raw: bytes) -> str:
    for encoding in ("utf-8", "cp866", "cp1251"):
        try:
            return raw.decode(encoding)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def find_window_for_pid(pid: int):
    """Best-effort: first visible top-level window owned by pid (Windows only)."""
    if os.name != "nt" or not pid:
        return None
    pids = {int(pid)}
    try:
        import psutil
        pids.update(child.pid for child in psutil.Process(pid).children(recursive=True))
    except Exception:
        pass
    try:
        import ctypes
        from ctypes import wintypes
        user32 = ctypes.windll.user32
        found = []

        @ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)
        def callback(hwnd, _lparam):
            try:
                if not user32.IsWindowVisible(hwnd):
                    return True
                owner = wintypes.DWORD()
                user32.GetWindowThreadProcessId(hwnd, ctypes.byref(owner))
                if owner.value in pids:
                    found.append(int(hwnd))
                    return False
            except Exception:
                pass
            return True

        user32.EnumWindows(callback, 0)
        return found[0] if found else None
    except Exception:
        return None


def shell_plan(root, command, timeout=240):
    if (type(command) is not str or not command.strip() or len(command) > 4000
            or "\x00" in command or type(timeout) is not int or not 5 <= timeout <= 900):
        raise ValueError("Недопустимая команда или таймаут.")
    wrapped = ("[Console]::OutputEncoding=[Text.Encoding]::UTF8; "
               "$OutputEncoding=[Text.Encoding]::UTF8; $ErrorActionPreference='Continue'; "
               + command + "\n$success=$?; if ($LASTEXITCODE) { exit $LASTEXITCODE }; "
               "if (-not $success) { exit 1 }")
    argv = (powershell(), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", wrapped)
    return Plan.create(root, "PowerShell", argv, timeout=timeout)


def _environment():
    keys = {"windir", "systemroot", "path", "pathext", "temp", "tmp", "userprofile", "comspec",
            "localappdata", "appdata", "programfiles", "programfiles(x86)", "programdata",
            "homedrive", "homepath", "home", "lang", "systemdrive"}
    env = {k: v for k, v in os.environ.items() if k.lower() in keys}
    env.update(PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1", TERM="dumb")
    return env


class _WindowsJob:
    """Keep the entire process tree under one non-inheritable Windows job handle."""

    def __init__(self):
        import ctypes
        from ctypes import wintypes

        class Limits(ctypes.Structure):
            _fields_ = [
                ("times", ctypes.c_int64 * 2), ("flags", wintypes.DWORD),
                ("working_set", ctypes.c_size_t * 2), ("active_process_limit", wintypes.DWORD),
                ("affinity", ctypes.c_size_t), ("priority", wintypes.DWORD),
                ("scheduling", wintypes.DWORD), ("io_counters", ctypes.c_uint64 * 6),
                ("memory_limits", ctypes.c_size_t * 4),
            ]

        self.api = ctypes.WinDLL("kernel32", use_last_error=True)
        self.api.CreateJobObjectW.restype = wintypes.HANDLE
        handle = self.api.CreateJobObjectW(None, None)
        if not handle:
            raise ctypes.WinError(ctypes.get_last_error())
        self.handle = wintypes.HANDLE(handle)
        limits = Limits()
        limits.flags = 0x2000  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
        if not self.api.SetInformationJobObject(self.handle, 9, ctypes.byref(limits), ctypes.sizeof(limits)):
            error = ctypes.get_last_error()
            self.api.CloseHandle(self.handle)
            raise ctypes.WinError(error)

    def attach(self, process):
        import ctypes
        from ctypes import wintypes

        api = self.api
        if not api.AssignProcessToJobObject(self.handle, wintypes.HANDLE(int(process._handle))):
            raise ctypes.WinError(ctypes.get_last_error())
        # Popen closes the primary thread handle. Reopen it while the program
        # is suspended so it cannot start an untracked child before assignment.
        class ThreadInfo(ctypes.Structure):
            _fields_ = [("size", wintypes.DWORD), ("usage", wintypes.DWORD),
                        ("thread_id", wintypes.DWORD), ("pid", wintypes.DWORD),
                        ("priority", wintypes.LONG), ("delta", wintypes.LONG),
                        ("flags", wintypes.DWORD)]

        api.CreateToolhelp32Snapshot.restype = api.OpenThread.restype = wintypes.HANDLE
        snapshot = wintypes.HANDLE(api.CreateToolhelp32Snapshot(4, 0))  # TH32CS_SNAPTHREAD
        if snapshot.value == wintypes.HANDLE(-1).value:
            raise ctypes.WinError(ctypes.get_last_error())
        try:
            info = ThreadInfo(ctypes.sizeof(ThreadInfo))
            found = api.Thread32First(snapshot, ctypes.byref(info))
            while found:
                if info.pid == process.pid:
                    thread = wintypes.HANDLE(api.OpenThread(0x802, False, info.thread_id))
                    if not thread:
                        raise ctypes.WinError(ctypes.get_last_error())
                    try:
                        if api.GetProcessIdOfThread(thread) != process.pid or api.ResumeThread(thread) != 1:
                            raise OSError("Не удалось запустить процесс в группе Windows.")
                        return
                    finally:
                        api.CloseHandle(thread)
                found = api.Thread32Next(snapshot, ctypes.byref(info))
            raise OSError("Не найден начальный поток процесса.")
        finally:
            api.CloseHandle(snapshot)

    def close(self):
        import ctypes
        from ctypes import wintypes

        class Accounting(ctypes.Structure):
            _fields_ = [("times", ctypes.c_int64 * 4), ("faults", wintypes.DWORD),
                        ("total", wintypes.DWORD), ("active", wintypes.DWORD),
                        ("terminated", wintypes.DWORD)]

        try:
            if not self.api.TerminateJobObject(self.handle, 1):
                return False
            info = Accounting()
            deadline = time.monotonic() + 2
            while self.api.QueryInformationJobObject(self.handle, 1, ctypes.byref(info),
                                                      ctypes.sizeof(info), None):
                if info.active == 0:
                    return True
                if time.monotonic() >= deadline:
                    break
                time.sleep(.01)
            return False
        finally:
            self.api.CloseHandle(self.handle)


@dataclass
class Entry:
    owner: dict
    process: subprocess.Popen
    plan: Plan
    label: str
    job: _WindowsJob | None = None
    command_id: str = field(default_factory=lambda: uuid.uuid4().hex)
    started: float = field(default_factory=time.monotonic)
    ready: threading.Event = field(default_factory=threading.Event)
    lock: threading.Lock = field(default_factory=threading.Lock)
    lines: deque = field(default_factory=deque)
    size: int = 0
    truncated: bool = False
    cancelled: bool = False
    timed_out: bool = False
    duration: float | None = None
    code: int | None = None
    read_error: bool = False
    cleanup_error: bool = False

    def append(self, name, text):
        with self.lock:
            if self.ready.is_set():
                return False
            size = len(text.encode("utf-8", errors="replace")) + 1
            self.lines.append((name, text, size))
            self.size += size
            while self.size > MAX_STORED_OUTPUT or len(self.lines) > MAX_LINES:
                self.size -= self.lines.popleft()[2]
                self.truncated = True
            return True

    def text(self, stream=None):
        with self.lock:
            lines = [text for channel, text, _ in self.lines if not stream or stream == channel]
            return ("[… начало пропущено …]\n" if self.truncated and lines else "") + "\n".join(lines)

    def status(self):
        return {**self.owner, "command_id": self.command_id, "code": self.code,
                "cancelled": self.cancelled, "timed_out": self.timed_out,
                "duration": self.duration if self.duration is not None else round(time.monotonic()-self.started, 3),
                "read_error": self.read_error}

    def result(self):
        ok = (self.ready.is_set() and self.code == 0 and not self.cancelled
              and not self.timed_out and not self.read_error)
        return {**self.status(), "ok": ok, "done": self.ready.is_set(), "stdout": self.text("stdout"),
                "stderr": self.text("stderr"), "output": self.text()}


def _finish_tree(entry):
    with entry.lock:
        process = entry.process
        if entry.job:
            entry.cleanup_error = not entry.job.close()
            entry.job = None
        elif os.name != "nt":
            import signal
            try:
                os.killpg(process.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            except OSError:
                entry.cleanup_error = True
        try:
            if process.poll() is None:
                process.kill()
                process.wait(timeout=3)
        except (OSError, subprocess.TimeoutExpired):
            entry.cleanup_error = True
        if entry.cleanup_error:
            entry.read_error = True


class TerminalManager:
    def __init__(self, emit):
        self.emit = emit
        self.lock = threading.RLock()
        self.entries = {}
        self.closed = False

    def start(self, run, plan, label=None):
        if plan.root != run.root or plan.html or not plan.argv:
            raise PermissionError("Некорректный план запуска.")
        plan.verify()
        with self.lock:
            run.check()
            if self.closed:
                raise RuntimeError("Терминал закрыт.")
            active = [e for e in self.entries.values() if not e.ready.is_set()]
            if plan.timeout is None:
                for entry in active:
                    if entry.owner == run.owner() and entry.plan == plan:
                        return entry, True
            if len(active) >= MAX_ACTIVE:
                raise RuntimeError("Слишком много запущенных процессов.")
            for key, entry in list(self.entries.items()):
                if len(self.entries) < MAX_COMMANDS:
                    break
                if entry.ready.is_set():
                    self.entries.pop(key)
            label = clean(label or plan.display())
            job = _WindowsJob() if os.name == "nt" else None
            process = None
            try:
                process = subprocess.Popen(
                    plan.command(), cwd=plan.root, stdin=subprocess.DEVNULL,
                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, env=_environment(),
                    creationflags=NO_WINDOW | CREATE_SUSPENDED if job else 0,
                    start_new_session=not job,
                )
                entry = Entry(run.owner(), process, plan, label, job)
                if job:
                    run.check()
                    job.attach(process)
            except Exception:
                if job:
                    job.close()
                if process is not None:
                    process.kill()
                    process.wait(timeout=3)
                    process.stdout.close()
                    process.stderr.close()
                raise
            self.entries[entry.command_id] = entry
        readers = []
        try:
            self.emit("code_terminal_started", {**entry.owner, "command_id": entry.command_id,
                                               "command": entry.label, "label": plan.title})
            for name in ("stdout", "stderr"):
                reader = threading.Thread(target=self._read, args=(entry, name), daemon=True)
                reader.start()
                readers.append(reader)
            threading.Thread(target=self._wait, args=(entry, readers), daemon=True).start()
        except Exception:
            _finish_tree(entry)
            process.stdout.close()
            process.stderr.close()
            entry.cancelled = True
            self._complete(entry, readers)
            raise
        return entry, False

    def _read(self, entry, name):
        try:
            with getattr(entry.process, name) as stream:
                # Coalesce bursts. Always keep the tail even when live UI events are throttled.
                sent = 0
                next_reset = time.monotonic() + 1
                suppressed = False
                while raw := stream.readline(MAX_LINE_BYTES):
                    text = clean(_decode(raw).rstrip("\r\n"))
                    if len(raw) >= MAX_LINE_BYTES and not raw.endswith(b"\n"):
                        text += " [… строка обрезана]"
                    if not entry.append(name, text):
                        break
                    if time.monotonic() >= next_reset:
                        sent, suppressed = 0, False
                        next_reset = time.monotonic() + 1
                    if sent >= MAX_STORED_OUTPUT:
                        if suppressed:
                            continue
                        text, suppressed = "[… часть вывода доступна только в итоговом буфере …]", True
                    sent += max(512, len(raw))
                    self.emit("code_terminal_output", {**entry.owner, "command_id": entry.command_id,
                                                       "stream": name, "text": text})
        except Exception:
            entry.read_error = True

    def _wait(self, entry, readers):
        try:
            entry.code = entry.process.wait(timeout=entry.plan.timeout)
        except subprocess.TimeoutExpired:
            entry.timed_out = True
        except Exception:
            entry.read_error = True
        finally:
            _finish_tree(entry)
            self._complete(entry, readers)

    def _complete(self, entry, readers):
        entry.code = entry.process.poll()
        # Do not publish a successful exit before both pipes have drained.
        for reader in readers:
            reader.join(timeout=5)
            if reader.is_alive():
                entry.read_error = True
        entry.duration = round(time.monotonic() - entry.started, 3)
        entry.ready.set()
        self.emit("code_terminal_done", entry.status())

    def wait(self, run, plan, label=None):
        entry, _ = self.start(run, plan, label)
        while not entry.ready.wait(.2):
            if run.stop.is_set() and not entry.cancelled:
                self._stop(entry)
        return entry.result()

    def launch(self, run, plan):
        entry, existing = self.start(run, plan)
        deadline = time.monotonic() + (0 if existing else 1.5)
        hwnd = None
        while not entry.ready.is_set():
            hwnd = find_window_for_pid(entry.process.pid)
            if hwnd or time.monotonic() >= deadline:
                break
            entry.ready.wait(.1)
        if entry.process.poll() is not None:
            entry.ready.wait(2)
            result = entry.result()
            return {**result, "exited": True, "pid": entry.process.pid}
        return {**entry.status(), "ok": True, "running": True, "already_running": existing,
                "pid": entry.process.pid, "window_detected": bool(hwnd), "window_handle": hwnd}

    def launched(self, run):
        with self.lock:
            return [{**e.status(), "pid": e.process.pid, "running": not e.ready.is_set(),
                     "command": e.label} for e in self.entries.values()
                    if e.owner == run.owner() and e.plan.timeout is None]

    def _owned(self, command_id, project_id, run=None):
        with self.lock:
            entry = self.entries.get(command_id)
            if not entry or entry.owner["project_id"] != project_id or (
                    run is not None and entry.owner != run.owner()):
                raise PermissionError("Команда не принадлежит этой задаче или проекту.")
            return entry

    def output(self, command_id, project_id):
        entry = self._owned(command_id, project_id)
        return {"ok": True, "text": entry.text(), "done": entry.ready.is_set()}

    def stop(self, command_id, project_id, run=None):
        return self._stop(self._owned(command_id, project_id, run))

    def _stop(self, entry):
        with self.lock:
            if entry.ready.is_set():
                return {"ok": False, "error": "Команда уже завершена."}
            entry.cancelled = True
        _finish_tree(entry)
        if entry.cleanup_error or entry.process.poll() is None:
            return {"ok": False, "error": "Не удалось подтвердить остановку процесса."}
        return {"ok": True}

    def stop_all(self, project_id=None, task_id=None, run_id=None):
        with self.lock:
            if project_id is None:
                self.closed = True
            entries = [e for e in self.entries.values() if not e.ready.is_set()
                       and (project_id is None or e.owner["project_id"] == project_id)
                       and (task_id is None or e.owner["task_id"] == task_id)
                       and (run_id is None or e.owner["run_id"] == run_id)]
        for entry in entries:
            self._stop(entry)
        return all(e.ready.wait(3) and not e.cleanup_error for e in entries)

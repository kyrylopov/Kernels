"""Short lived, single-use approvals. No plan is received back from JavaScript."""
from __future__ import annotations

import copy
import threading
import time
import uuid
from dataclasses import dataclass, field


@dataclass
class Run:
    project_id: str
    task_id: str | None
    root: str
    settings: dict = field(default_factory=dict)
    developer: dict = field(default_factory=dict)
    run_id: str = field(default_factory=lambda: uuid.uuid4().hex)
    stop: threading.Event = field(default_factory=threading.Event)
    thread: threading.Thread | None = None
    response: object | None = None
    approval_seconds: float = 0
    started: float = field(default_factory=time.monotonic)

    def owner(self):
        return {"project_id": self.project_id, "task_id": self.task_id, "run_id": self.run_id}

    def check(self):
        if self.stop.is_set():
            raise InterruptedError("Работа остановлена.")


@dataclass
class _Pending:
    run: Run
    deadline: float
    ready: threading.Event = field(default_factory=threading.Event)
    approved: bool = False


class ApprovalQueue:
    def __init__(self, emit, timeout=300):
        self.emit = emit
        self.timeout = timeout
        self.lock = threading.Lock()
        self.pending = {}
        self.closed = False

    def request(self, run, kind, title, details, payload=None):
        started = time.monotonic()
        request_id = uuid.uuid4().hex
        item = _Pending(run, started + self.timeout)
        with self.lock:
            if self.closed or run.stop.is_set():
                return False
            self.pending[request_id] = item
        try:
            self.emit("code_approval_request", {
                **run.owner(), "request_id": request_id, "kind": kind, "title": title,
                "details": details + "\n\nПапка проекта: " + run.root,
                "payload": copy.deepcopy(payload or {}), "expires_at": time.time() + self.timeout,
            })
            item.ready.wait(max(0, item.deadline - time.monotonic()))
            with self.lock:
                return (item.approved and not self.closed and not run.stop.is_set()
                        and time.monotonic() < item.deadline)
        finally:
            run.approval_seconds += time.monotonic() - started
            with self.lock:
                self.pending.pop(request_id, None)

    def answer(self, request_id, approved):
        with self.lock:
            item = self.pending.pop(request_id, None) if isinstance(request_id, str) else None
            if item is None:
                return False
            valid = (type(approved) is bool and not self.closed and not item.run.stop.is_set()
                     and time.monotonic() < item.deadline)
            item.approved = valid and approved is True
            item.ready.set()
            return valid

    def cancel(self, run=None):
        with self.lock:
            if run is None:
                self.closed = True
            else:
                run.stop.set()
            for key, item in list(self.pending.items()):
                if run is None or item.run is run:
                    item.run.stop.set()
                    self.pending.pop(key)
                    item.ready.set()

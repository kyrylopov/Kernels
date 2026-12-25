"""A task can have one execution at a time. Each execution has a fresh identity."""
from __future__ import annotations

import threading
import time

from backend import core

from .project_fs import ProjectFS
from .protocol import InvalidStream, Protocol, STEP_LIMIT, clean, short
from .tools import ToolRunner


class SaveError(RuntimeError):
    pass


class AgentEngine:
    def __init__(self, host):
        self.host = host

    def start(self, run, task, text, files, images, image_names):
        # Start the worker before saving the user message. A failed start must not
        # append a phantom turn. The worker cannot run until the commit succeeds.
        ready = threading.Event()
        entry = None

        def worker():
            ready.wait()
            if entry is not None:
                self._run(run, task, entry)

        run.thread = threading.Thread(target=worker, daemon=True, name="KernelCode-" + run.run_id[:8])
        run.thread.start()
        try:
            run.check()
            entry = self.host._code_store.append_message(
                task, "user", text, files=files, images=images, image_names=image_names)
            self.host._code_emit("code_task_changed", {**run.owner(), "message_id": entry["id"],
                                                       "task": self.host._code_brief(task)})
        finally:
            ready.set()

    def _run(self, run, task, entry):
        host = self.host
        reason, error = "completed", None
        model_seconds = tool_seconds = 0.0

        def emit(event, **details):
            host._code_emit(event, {**run.owner(), **details})

        def answer(text, duration):
            run.check()
            saved = host._code_message(run, "assistant", text, duration=duration)
            emit("code_agent_text", text=text, message_id=saved["id"], final=True, duration=duration)

        try:
            run.check()
            fs = ProjectFS(run.root)
            if run.developer.get("mock_mode"):
                emit("code_agent_status", stage="Тестовый режим")
                run.stop.wait(run.developer.get("mock_delay_ms", 100) / 1000)
                run.check()
                if run.developer.get("mock_failure"):
                    raise RuntimeError("Имитированная ошибка агента.")
                summary = fs.summary()
                sample = run.developer.get("mock_response") or (
                    f"В выбранном проекте {summary['files']} доступных файлов. "
                    "Для выполнения задачи с моделью отключите тестовый режим.")
                answer("Тестовый режим Kernel Code. Модель не вызывалась, файлы не изменялись, "
                       "команды не запускались.\n\n" + clean(sample), 0)
            else:
                host._code_live(run)
                emit("code_agent_status", stage="Анализирую проект")
                model = Protocol(run, fs, task, entry)
                runner = ToolRunner(host, run, fs)
                last_error = None
                for _ in range(STEP_LIMIT[model.level]):
                    host._code_live(run)
                    emit("code_agent_status", stage="Думаю")
                    started = time.monotonic()
                    try:
                        text, calls, context = model.ask()
                    finally:
                        elapsed = round(time.monotonic() - started, 3)
                        model_seconds += elapsed
                    run.check()
                    emit("code_context", **context)
                    if not calls:
                        answer(text, elapsed)
                        if last_error:
                            reason, error = "tool_error", last_error
                        break
                    for name, args in calls:
                        run.check()
                        started = time.monotonic()
                        try:
                            result = runner.execute(name, args)
                        finally:
                            tool_seconds += time.monotonic() - started
                        run.check()
                        if result.status == "denied":
                            reason, error = "denied", "Действие не подтверждено."
                            break
                        if result.status == "error":
                            # A later successful call does not establish that the failed step was fixed.
                            last_error = short(result.text, 500) or f"Ошибка инструмента {name}."
                        model.result(name, result.status + "\n" + result.text)
                    if reason == "denied":
                        break
                else:
                    reason, error = "step_limit", "Достигнут предел шагов агента без итогового ответа."
        except Exception as exc:
            reason = ("save_failed" if isinstance(exc, SaveError)
                      else "invalid_stream" if isinstance(exc, InvalidStream) else "error")
            error = short(clean(exc), 800) or "Ошибка агента."
        finally:
            if run.stop.is_set():
                reason, error = "stopped", None
            elapsed = round(time.monotonic() - run.started, 3)
            approval = round(run.approval_seconds, 3)
            active = max(0, round(elapsed - approval, 3))
            timings = {"model": round(model_seconds, 3), "tools": max(0, round(tool_seconds - approval, 3)),
                       "approval": approval, "other": max(0, round(elapsed - tool_seconds - model_seconds, 3))}
            try:
                status = error or ("Работа остановлена." if reason == "stopped" else "Работа завершена.")
                host._code_message(run, "status", status, duration=active, extra={**timings, "total": elapsed})
            except Exception:
                reason, error = "save_failed", "Не удалось сохранить результат работы агента."
            host._code_release(run)
            if error:
                emit("code_agent_error", error=error, reason=reason)
            emit("code_agent_done", ok=reason == "completed", reason=reason, error=error,
                 stopped=reason == "stopped", elapsed=elapsed, active=active, approval=approval, timings=timings)

"""The model can invoke only explicitly registered actions. No dynamic bridge lookup."""
from __future__ import annotations

import itertools
import re
import time
import uuid
import webbrowser
from dataclasses import dataclass

from .launch import launch_plan
from .protocol import clean, dumps, short, validate
from .terminal import shell_plan
from .verification import verification_plan

MUTATIONS = {"write_file", "edit_file", "create_directory", "delete_path", "rename_path"}
TITLES = {
    "list_files": "Список файлов", "read_file": "Чтение файла", "search_code": "Поиск по коду",
    "project_info": "Сведения о проекте", "write_file": "Запись файла", "edit_file": "Изменение файла",
    "create_directory": "Создание папки", "delete_path": "Удаление", "rename_path": "Переименование",
    "run_command": "Команда PowerShell", "launch_program": "Запуск программы",
    "list_processes": "Список программ", "stop_process": "Остановка программы",
    "verify_project": "Проверка проекта", "revert": "Откат изменения", "manual": "Команда терминала",
}

RISKY_COMMAND = re.compile(
    r"(\brm\b|\bdel\b|\brd\b|\brmdir\b|remove-item|\bformat\b|diskpart|bcdedit|"
    r"\bshutdown\b|restart-computer|stop-computer|"
    r"git\s+(reset|clean|checkout\s+--|push)|"
    r"pip\s+uninstall|npm\s+uninstall|taskkill|stop-process|"
    r"reg\s+delete|set-executionpolicy|invoke-expression|\biex\b|"
    r"curl[^\n|]*\|\s*(ba)?sh|iwr[^\n|]*\|\s*iex|wget[^\n|]*\|\s*(ba)?sh)",
    re.I,
)


def warnings(command):
    """Informational hints for the approval dialog. Never a safety decision."""
    low = str(command or "").lower()
    warnings = []
    if re.search(r"(?:^|[\s\"'])[a-z]:[\\/]", low) or "\\\\" in low:
        warnings.append("• В команде есть абсолютный или сетевой путь: она может затронуть файлы вне проекта.")
    if re.search(r"https?://|ftp://|\bcurl\b|\bwget\b|invoke-webrequest|\biwr\b|start-bitstransfer", low):
        warnings.append("• Команда может использовать сеть.")
    if re.search(r"\breg(\.exe)?\b|schtasks|start-process|new-service|set-executionpolicy|\bsc(\.exe)?\b", low):
        warnings.append("• Команда может изменить настройки Windows или запустить другой процесс.")
    if re.search(r"\bcmd(\.exe)?\b|powershell|pwsh|\bpython\b|\bpy\b|\bnode\b|\bnpm\b|\bpip\b", low):
        warnings.append("• Команда запускает интерпретатор или другую программу, которая может выполнить произвольный код.")
    if re.search(r"-enc(?:odedcommand)?\b|frombase64string|downloadstring|invoke-command", low):
        warnings.append("• Команда содержит закодированные или динамически загружаемые фрагменты: проверьте её особенно внимательно.")
    if RISKY_COMMAND.search(str(command or "")):
        warnings.append("• В команде есть потенциально разрушительные конструкции (удаление, форматирование, "
                        "выключение, git reset/push, iex и подобные). Это лишь подсказка, а не оценка безопасности.")
    return "\n".join(warnings)


def confirm_process(host, run, kind, plans, command=""):
    host._code_live(run, process=True)
    details = "\n\n".join(plan.display() for plan in plans)
    if clean(details) != details:
        raise PermissionError("Не передавайте секреты в команде запуска.")
    if command:
        details += "\n\n" + warnings(command)
    details += ("\n\nВыполняется с правами вашего пользователя. Доступ к сети и файлам вне проекта "
                "не ограничен. Последствия команд не откатываются автоматически.")
    approved = host._code_approvals.request(
        run, kind, TITLES["run_command" if kind == "command" else
                          "verify_project" if kind == "verify" else
                          "launch_program" if kind == "launch" else "manual"],
        details, {"commands": [list(plan.argv) for plan in plans], "cwd": run.root})
    if approved:
        host._code_live(run, process=True)
    return approved


def change(host, run, tool, args, reads=None):
    from .changes import Changes
    host._code_live(run)
    changes = Changes(host._code_store, run.project_id, run.task_id)
    revert = tool == "revert"
    plan = (changes.preview_revert(args["change_id"]) if revert
            else changes.preview_mutation(tool, args, reads or {}))
    details = plan["path"]
    if plan.get("new_path"):
        details += " → " + plan["new_path"]
    details += f"\n+{plan.get('added', 0)} / -{plan.get('removed', 0)}"
    details += "\n\n" + str(plan.get("diff") or "")
    if len(details) > 512_000 or clean(details) != details:
        raise PermissionError("Невозможно безопасно показать все изменения. Сократите правку и удалите секреты.")
    if not host._code_approvals.request(run, tool, TITLES[tool], details,
                                        {"path": plan["path"], "new_path": plan.get("new_path")}):
        return None
    host._code_live(run)
    # Changes serializes commits under PROFILE_LOCK. Leave the host lock free
    # so a concurrent stop can interrupt a large backup before the commit.
    apply = changes.apply_revert if revert else changes.apply_mutation
    result = apply(plan, stop=run.stop)
    if not result.get("ok"):
        raise RuntimeError(result.get("error", "Не удалось записать изменение."))
    host._code_emit("code_changes_changed", run.owner())
    return result


@dataclass
class Result:
    text: str
    status: str = "ok"
    diff: str | None = None


def denied():
    return Result("Пользователь не подтвердил действие. Не пытайтесь выполнить его другим способом.", "denied")


def command_result(data):
    lines = [f"Код выхода: {data['code']}"]
    if data["timed_out"]:
        lines.append("Превышено время ожидания.")
    elif data["cancelled"]:
        lines.append("Процесс остановлен.")
    elif data.get("read_error"):
        lines.append("Не удалось полностью прочитать вывод процесса.")
    for key in ("stdout", "stderr"):
        if data.get(key):
            groups = itertools.groupby(data[key].splitlines())
            output = []
            for line, repeats in groups:
                n = sum(1 for _ in repeats)
                output.append(line if n == 1 else f"{line} [повтор ×{n}]")
            lines.append(key.upper() + "\n" + "\n".join(output)[-2200:])
    return Result("\n".join(lines), "ok" if data["ok"] else "error")


class ToolRunner:
    def __init__(self, host, run, fs):
        self.host = host
        self.run = run
        self.fs = fs
        self.reads = {}

    def execute(self, name, args):
        validate(name, args)
        host, run = self.host, self.run
        run.check()
        public_args = {key: short(clean(value), 500) if isinstance(value, str) else value
                       for key, value in args.items()
                       if key in {"path", "new_path", "command", "query", "start_line", "end_line",
                                  "depth", "timeout_seconds", "replace_all", "command_id"}}
        action_id = uuid.uuid4().hex
        event = {**run.owner(), "action_id": action_id, "tool": name,
                 "args": public_args, "title": TITLES[name]}
        host._code_emit("code_agent_action", {**event, "status": "running"})
        started = time.monotonic()
        waiting = run.approval_seconds
        try:
            result = self._dispatch(name, args)
        except Exception as exc:
            result = Result(str(exc), "error")
        result.text = clean(result.text)
        approval = run.approval_seconds - waiting
        duration = round(max(0, time.monotonic() - started - approval), 3)
        diff = short(clean(result.diff), 24000) if result.diff else None
        action = {"id": action_id, "tool": name, "args": public_args, "status": result.status,
                  "duration": duration, "approval": round(approval, 3), "diff": diff,
                  "result": short(result.text, 4000)}
        entry = host._code_message(run, "action", action=action)
        host._code_emit("code_agent_action", {**event, "status": result.status,
                                              "duration": duration, "message_id": entry["id"],
                                              "diff": diff, "excerpt": short(result.text, 1200)})
        return result

    def _dispatch(self, name, args):
        host, run, fs = self.host, self.run, self.fs
        host._code_live(run)
        path = args.get("path", ".")
        if name == "list_files":
            base = fs.resolve(path, must_exist=True)
            if not base.is_dir():
                raise NotADirectoryError(path)
            prefix = "" if base == fs.root else fs.rel(base) + "/"
            lines, errors = [], []
            for rel, size, is_dir in fs.walk(errors=errors):
                if rel.startswith(prefix) and rel[len(prefix):].count("/") < args.get("depth", 2):
                    lines.append(("[dir] " if is_dir else f"[{size} B] ") + rel)
                    if len(lines) == 300:
                        lines.append("[список ограничен 300 записями]")
                        break
            return Result("\n".join(lines + errors) or "(пусто)")
        if name == "read_file":
            data = fs.read_text(path, args.get("start_line"), args.get("end_line"))
            text = data["path"] + data["note"] + "\n" + data["text"]
            complete = data["complete"] and len(text) <= 5400 and clean(text) == text
            self.reads[data["path"]] = (data["sha256"] if complete else
                                        {"sha256": data["sha256"], "complete": False})
            return Result(text)
        if name == "search_code":
            return Result(dumps(fs.search(args["query"], args.get("include"))))
        if name == "project_info":
            return Result(dumps({"summary": fs.summary(), "tree": [i["path"] for i in fs.tree(200)]}))
        if name in MUTATIONS:
            applied = change(host, run, name, args, self.reads)
            if not applied:
                return denied()
            self.reads.clear()
            return Result(applied["message"], diff=applied["diff"])
        terminal = host._code_terminal
        if name == "list_processes":
            return Result(dumps(terminal.launched(run)))
        if name == "stop_process":
            command_id = args["command_id"]
            found = next((p for p in terminal.launched(run)
                          if p["command_id"] == command_id and p["running"]), None)
            if not found:
                raise PermissionError("Процесс этого запуска не найден.")
            if not host._code_approvals.request(run, name, TITLES[name],
                                                f"PID {found['pid']}\n{found['command']}"):
                return denied()
            host._code_live(run)
            result = terminal.stop(command_id, run.project_id, run)
            return Result("Процесс остановлен.") if result["ok"] else Result(result["error"], "error")
        host._code_live(run, process=True)
        if name == "run_command":
            cmd = args["command"]
            plan = shell_plan(run.root, cmd, args.get("timeout_seconds", 240))
            if not confirm_process(host, run, "command", [plan], cmd):
                return denied()
            return command_result(terminal.wait(run, plan, cmd))
        if name == "launch_program":
            plan = launch_plan(fs, path, args.get("args", ""))
            if not confirm_process(host, run, "launch", [plan]):
                return denied()
            if plan.html:
                plan.verify()
                run.check()
                if not webbrowser.open(plan.html):
                    raise RuntimeError("Не удалось передать HTML-файл браузеру.")
                return Result("HTML передан браузеру. Появление окна не подтверждено.")
            result = terminal.launch(run, plan)
            if result.get("exited"):
                return command_result(result)
            return Result(dumps(result))
        if name == "verify_project":
            task = host._code_task(run.project_id, run.task_id)
            steps, notes = verification_plan(fs, task["changes"], args.get("paths"))
            if not steps:
                return Result("\n".join(notes), "skipped")
            if not confirm_process(host, run, "verify", steps):
                return denied()
            status = "ok"
            for step in steps:
                host._code_live(run, process=True)
                result = command_result(terminal.wait(run, step))
                if result.status != "ok":
                    status = "error"
                notes.append(step.title + "\n" + result.text)
            return Result("\n".join(notes), status)
        raise ValueError("Недопустимый инструмент.")

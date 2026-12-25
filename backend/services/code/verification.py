"""Pure planning. The same tuple of commands is displayed and executed."""
from dataclasses import dataclass

from .launch import Plan, python_command
from .project_fs import ProjectFS, checked_stat


def _discovery(fs):
    """Track test*.py and package initializers without importing project code."""
    directory = "tests" if fs.resolve("tests").is_dir() else "."
    pending = [fs.resolve(directory, must_exist=True)]
    files = []
    tests_found = False
    while pending:
        folder = pending.pop()
        for path in folder.iterdir():
            if path.is_dir():
                checked_stat(path)
                init = path / "__init__.py"
                if init.is_file():
                    files.append(fs.rel(init))
                    pending.append(path)
            elif path.match("test*.py"):
                files.append(fs.rel(path))
                tests_found = True
    return directory, tuple(sorted(files)) if tests_found else ()


@dataclass(frozen=True)
class _VerificationPlan(Plan):
    discovery: tuple = ()

    def verify(self):
        if _discovery(ProjectFS(self.root)) != self.discovery:
            raise PermissionError("После подтверждения изменился набор тестов. Подтвердите новый план.")
        super().verify()

    def display(self):
        text = super().display()
        if "unittest" in self.argv:
            text += "\nФайлы проверок:\n" + "\n".join(self.discovery[1])
        return text


def verification_plan(fs, changes, paths=None):
    raw = paths or [c.get("new_path") or c.get("path") for c in changes
                    if not c.get("reverted") and c.get("after_exists", True)]
    targets = []
    for rel in raw:
        if not isinstance(rel, str) or not rel.lower().endswith(".py"):
            continue
        path = fs.resolve(rel, must_exist=bool(paths))
        if path.is_file() and path not in targets:
            targets.append(path)
    notes = []
    if len(targets) > 40:
        notes.append("Проверены только первые 40 файлов.")
    targets = targets[:40]
    discovery = _discovery(fs)
    unit_dir, tests = discovery
    steps = []
    if targets or tests:
        python = python_command(fs.root)
        files = tuple(dict.fromkeys([*targets, *(fs.root / path for path in tests)]))
        if targets:
            argv = (*python, "-I", "-m", "py_compile", *map(str, targets))
            steps.append(_VerificationPlan.create(fs.root, "Синтаксис Python", argv, files,
                                                   timeout=120, discovery=discovery))
        if tests:
            argv = (*python, "-m", "unittest", "discover", "-s", unit_dir, "-v")
            steps.append(_VerificationPlan.create(fs.root, "Тесты unittest", argv, files,
                                                   timeout=900, discovery=discovery))
    if not targets:
        notes.append("Нет изменённых файлов Python для проверки синтаксиса.")
    if not tests:
        notes.append("Тесты Python не обнаружены.")
    return tuple(steps), notes

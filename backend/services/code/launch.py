"""Resolve the displayed execution plan before asking for consent."""
from __future__ import annotations

import hashlib
import os
import shlex
import shutil
import subprocess
import sys
from dataclasses import dataclass
from pathlib import Path

from .project_fs import ProjectFS, exact_child


def powershell():
    return str(Path(os.environ.get("SystemRoot", r"C:\Windows"))
               / "System32/WindowsPowerShell/v1.0/powershell.exe")


def python_command(root):
    root = Path(root).resolve()
    frozen = getattr(sys, "frozen", False)
    for folder in (".venv", "venv", "env"):
        for rel in ("Scripts/python.exe", "bin/python"):
            path = root / folder / rel
            if path.is_file():
                path = exact_child(root, f"{folder}/{rel}", must_exist=True)
                if frozen and os.path.samefile(path, sys.executable):
                    raise PermissionError("Нельзя использовать приложение как интерпретатор Python.")
                return (str(path),)
    if not frozen and Path(sys.executable).name.lower().startswith("python"):
        return (sys.executable,)
    for name in ("py.exe", "python.exe", "python3", "python"):
        executable = shutil.which(name)
        if executable and not (frozen and os.path.samefile(executable, sys.executable)):
            executable = str(Path(executable).absolute())
            return (executable, "-3") if name == "py.exe" else (executable,)
    raise RuntimeError("Python не найден. Установите Python или создайте окружение проекта.")


def _identity(path):
    path = Path(path)
    stat = path.stat()
    if not path.is_file() or stat.st_size > 512 * 1024**2:
        raise ValueError("Невозможно проверить запускаемый файл.")
    with path.open("rb") as stream:
        return (str(path.resolve()), stat.st_dev, stat.st_ino, stat.st_size,
                hashlib.file_digest(stream, "sha256").hexdigest())


@dataclass(frozen=True)
class Plan:
    root: str
    title: str
    argv: tuple
    files: tuple
    timeout: int | None
    html: str | None = None
    root_identity: str = ""

    @classmethod
    def create(cls, root, title, argv, files=(), timeout=None, html=None, **options):
        project = ProjectFS(root)
        checked = ([argv[0]] if argv else []) + list(files)
        return cls(str(root), title, tuple(argv), tuple((str(p), _identity(p)) for p in checked),
                   timeout, html, project.identity, **options)

    def verify(self):
        if (ProjectFS(self.root).identity != self.root_identity
                or any(_identity(path) != expected for path, expected in self.files)):
            raise PermissionError("После подтверждения изменился исполняемый файл или проект.")

    def command(self):
        return list(self.argv)

    def display(self):
        command = self.html or self.command()
        if not isinstance(command, str):
            command = subprocess.list2cmdline(command)
        limit = f" (таймаут {self.timeout} с)" if self.timeout is not None else ""
        return f"{self.title}{limit}\n{command}"


class _BatchPlan(Plan):
    def command(self):
        # cmd.exe /s strips the outer quotes. Its quoting rules are different
        # from those of the C runtime used by subprocess.list2cmdline.
        prefix = subprocess.list2cmdline(self.argv[:5])
        body = " ".join(f'"{item}"' for item in self.argv[5:])
        return f'{prefix} "{body}"'


def split_arguments(arguments):
    if not arguments:
        return ()
    if os.name != "nt":
        return tuple(shlex.split(arguments))
    import ctypes
    from ctypes import wintypes
    parse = ctypes.windll.shell32.CommandLineToArgvW
    parse.argtypes = [wintypes.LPCWSTR, ctypes.POINTER(ctypes.c_int)]
    parse.restype = ctypes.POINTER(wintypes.LPWSTR)
    length = ctypes.c_int()
    argv = parse("program " + arguments, ctypes.byref(length))
    if not argv:
        raise ValueError("Некорректные аргументы.")
    try:
        return tuple(argv[1:length.value])
    finally:
        ctypes.windll.kernel32.LocalFree(ctypes.cast(argv, ctypes.c_void_p))


def launch_plan(fs, path, arguments=""):
    target = fs.resolve(path, must_exist=True)
    suffix = target.suffix.lower()
    extra = split_arguments(arguments)
    if not target.is_file() or (getattr(sys, "frozen", False) and os.path.samefile(target, sys.executable)):
        raise ValueError("Недопустимый файл запуска.")
    if suffix in (".html", ".htm"):
        if extra:
            raise ValueError("HTML открывается без аргументов.")
        return Plan.create(fs.root, "Открыть файл во внешнем браузере", (), (target,), html=target.as_uri())
    if suffix == ".py":
        prefix = python_command(fs.root)
    elif suffix == ".ps1":
        prefix = (powershell(), "-NoLogo", "-NoProfile", "-NonInteractive", "-File")
    elif suffix in (".bat", ".cmd"):
        prefix = (str(Path(os.environ.get("SystemRoot", r"C:\Windows")) / "System32/cmd.exe"),
                  "/d", "/v:off", "/s", "/c")
        if any(c in value for value in (str(target), *extra) for c in '%"\r\n\x00'):
            raise ValueError("Недопустимый путь или аргумент командного файла.")
        return _BatchPlan.create(fs.root, "Запуск программы", (*prefix, str(target), *extra), (target,))
    elif suffix in (".exe", ".com"):
        prefix = ()
    else:
        raise ValueError(f"Неподдерживаемый тип программы: {suffix}")
    argv = (*prefix, str(target), *extra)
    return Plan.create(fs.root, "Запуск программы", argv, (target,) if prefix else ())

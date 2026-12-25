"""Read-only, bounded project access shared by the UI and agent tools."""
from __future__ import annotations

import fnmatch
import hashlib
import ntpath
import os
import re
import stat
from pathlib import Path, PureWindowsPath

IGNORED_DIRS = {
    ".git", ".hg", ".svn", "node_modules", "__pycache__", ".venv", "venv", "env",
    "dist", "build", ".idea", ".vscode", "target", ".next", ".nuxt", ".svelte-kit",
    "coverage", ".pytest_cache", ".mypy_cache", ".ruff_cache", "site-packages",
}
SECRET_PATTERN = re.compile(
    r"(^\.env(\.(?!example$|sample$|template$).*)?$|^id_(rsa|dsa|ecdsa|ed25519).*$|"
    r".*\.(pem|key|pfx|p12|kdbx)$|^credentials.*$|^secrets?(\..*)?$|^\.npmrc$|^\.netrc$|"
    r"^\.git-credentials$|.*_rsa$|.*_ed25519$)", re.I)
LANGUAGE_BY_EXT = {
    ".py": "Python", ".js": "JavaScript", ".mjs": "JavaScript", ".cjs": "JavaScript",
    ".ts": "TypeScript", ".tsx": "TypeScript", ".jsx": "JavaScript", ".html": "HTML",
    ".css": "CSS", ".scss": "SCSS", ".json": "JSON", ".md": "Markdown", ".rs": "Rust",
    ".go": "Go", ".java": "Java", ".kt": "Kotlin", ".cs": "C#", ".cpp": "C++", ".cc": "C++",
    ".c": "C", ".h": "C/C++ header", ".hpp": "C++ header", ".php": "PHP", ".rb": "Ruby",
    ".swift": "Swift", ".lua": "Lua", ".sql": "SQL", ".sh": "Shell", ".ps1": "PowerShell",
    ".bat": "Batch", ".cmd": "Batch", ".vue": "Vue", ".svelte": "Svelte", ".dart": "Dart",
    ".yml": "YAML", ".yaml": "YAML", ".toml": "TOML", ".xml": "XML",
}
CONFIG_FILES = [
    "package.json", "requirements.txt", "pyproject.toml", "setup.py", "Cargo.toml", "go.mod",
    "pom.xml", "build.gradle", "CMakeLists.txt", "Dockerfile", "docker-compose.yml",
    "tsconfig.json", "vite.config.js", "vite.config.ts", "webpack.config.js", "Makefile",
    ".gitignore", "README.md", "README.rst", "Gemfile", "composer.json", "mix.exs",
]
ENTRY_CANDIDATES = [
    "main.py", "app.py", "manage.py", "src/main.py", "index.js", "src/index.js", "server.js",
    "src/main.ts", "src/index.ts", "src/App.jsx", "src/App.tsx", "app/page.tsx", "main.go",
    "src/main.rs", "Program.cs", "index.php", "lib/main.dart",
]
MAX_VIEW_BYTES = 2 * 1024 * 1024
MAX_AGENT_READ = 120_000
MAX_SEARCH_FILE = 512 * 1024

IGNORED_DIRS.update({".buildenv", ".cache", ".tox", ".nox", ".gradle", ".turbo",
                     "aimodelstore", "aimodelstore-developer", "kernel_code"})
SECRET_NAMES = {".ssh", ".aws", ".gnupg", ".azure", ".kube", ".docker", ".pypirc",
                ".gitconfig", ".gitmodules", ".vault", "kubeconfig", "auth.json",
                ".codex", ".envrc", ".bash_history", ".zsh_history", ".credentials"}
PRIVATE_CONTENT = re.compile(
    r"-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|"
    r"\b(?:sk-[A-Za-z0-9_-]{16,}|(?:ghp_|github_pat_)[a-zA-Z0-9_]{20,}|AKIA[A-Z0-9]{16})\b|"
    r"""(?i:\b(?:password|passwd|api[_-]?key|access[_-]?token|client[_-]?secret)["']?\s*[:=]\s*["'][^"'$\r\n]{6,}["'])"""
)


class PathOutsideProject(PermissionError):
    """Raised for names that cannot be safely confined to the selected root."""


def _reserved_name(part: str) -> bool:
    # Keep Windows rules on every host. Python 3.15 removed Path.is_reserved().
    if hasattr(ntpath, "isreserved"):
        return ntpath.isreserved(part)
    return PureWindowsPath(part).is_reserved()  # Python <= 3.12


def relative_name(value, *, root_ok=False):
    if not isinstance(value, str) or not value:
        raise ValueError("Укажите относительный путь.")
    name = value.replace("\\", "/")
    if name.startswith("/") or ":" in name:
        raise PathOutsideProject("Требуется относительный путь без имени диска и потоков NTFS.")
    parts = []
    for part in name.split("/"):
        if part in ("", "."):
            continue
        if (part.endswith((" ", ".")) or part == ".." or _reserved_name(part)
                or re.search(r'[\x00-\x1f<>:"|?*]', part)
                or re.search(r"~\d+(?:\.|$)", part)):
            raise PathOutsideProject("Путь содержит недопустимое имя.")
        parts.append(part)
    if not parts and not root_ok:
        raise PathOutsideProject("Операции с корнем проекта запрещены.")
    return "/".join(parts) or "."


def checked_stat(path: Path):
    info = path.lstat()
    if (getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
            or not (stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode))
            or (stat.S_ISREG(info.st_mode) and info.st_nlink != 1)):
        raise PathOutsideProject("Ссылки, точки перенаправления и специальные файлы запрещены.")
    return info


def exact_child(root: Path, rel: str, *, must_exist=False) -> Path:
    """Check each existing component, including links pointing back inside root."""
    path = root
    checked_stat(path)
    for component in relative_name(rel, root_ok=True).split("/"):
        path = path / component
        try:
            checked_stat(path)
        except FileNotFoundError:
            if must_exist:
                raise
    if path.resolve() != path:
        raise PathOutsideProject("Обнаружено перенаправление пути.")
    return path


def checked_bytes(path: Path, limit: int):
    before = checked_stat(path)
    if not stat.S_ISREG(before.st_mode):
        raise IsADirectoryError(path.name)
    if before.st_size > limit:
        raise ValueError(f"Файл превышает лимит {limit} байт.")
    with path.open("rb") as stream:
        opened = os.fstat(stream.fileno())
        if not os.path.samestat(opened, before):
            raise PathOutsideProject("Файл подменён перед чтением.")
        raw = stream.read(limit + 1)
    after = checked_stat(path)
    if (len(raw) > limit or len(raw) != before.st_size
            or after.st_mtime_ns != before.st_mtime_ns or not os.path.samestat(after, before)):
        raise RuntimeError("Файл изменился во время чтения.")
    return raw


def decode_text(raw):
    if b"\x00" in raw:
        raise ValueError("Это двоичный файл.")
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as exc:
        raise ValueError("Требуется текстовый файл в UTF-8.") from exc
    if PRIVATE_CONTENT.search(text):
        raise PermissionError("В файле обнаружены конфиденциальные данные.")
    return text


class ProjectFS:
    def __init__(self, root: str | Path):
        path = Path(root)
        if not path.is_absolute() or path.parent == path or str(path).startswith("\\\\"):
            raise PathOutsideProject("Выберите локальную папку проекта.")
        self.root = path
        self._root_info = checked_stat(path)
        if not stat.S_ISDIR(self._root_info.st_mode):
            raise NotADirectoryError(str(root))
        if self.is_secret(str(path)) or any(p.casefold() in IGNORED_DIRS for p in path.parts):
            raise PathOutsideProject("Недоступная папка проекта.")
        self.check_root()

    def check_root(self):
        if self.root.resolve() != self.root or not os.path.samestat(self._root_info, checked_stat(self.root)):
            raise PathOutsideProject("Папка проекта была заменена.")

    @property
    def identity(self):
        return f"{self._root_info.st_dev}:{self._root_info.st_ino}"

    @staticmethod
    def is_secret(rel: str) -> bool:
        for part in str(rel).replace("\\", "/").split("/"):
            name = part.casefold()
            if (name in SECRET_NAMES or SECRET_PATTERN.fullmatch(name)
                    or name.endswith((".ppk", ".jks", ".keystore", ".ovpn", ".gpg", ".sqlite", ".sqlite3"))):
                return True
        return False

    def resolve(self, rel: str, must_exist: bool = False) -> Path:
        name = relative_name(rel, root_ok=True)
        if self.is_secret(name) or any(p.casefold() in IGNORED_DIRS for p in name.split("/")):
            raise PermissionError("Доступ к служебным файлам и секретам запрещён.")
        self.check_root()
        return exact_child(self.root, name, must_exist=must_exist)

    def rel(self, path: Path) -> str:
        try:
            rel = Path(path).relative_to(self.root).as_posix()
        except ValueError as exc:
            raise PathOutsideProject("Путь вне проекта.") from exc
        self.resolve(rel)
        return rel

    def stat(self, rel):
        info = checked_stat(self.resolve(rel, must_exist=True))
        directory = stat.S_ISDIR(info.st_mode)
        return {"exists": True, "dir": directory, "size": 0 if directory else info.st_size}

    def walk(self, max_entries=20_000, errors=None):
        def report(exc):
            if errors is not None and len(errors) < 30:
                errors.append(str(exc))

        pending = ["."]
        count = 0
        while pending:
            base = pending.pop()
            try:
                folder = self.resolve(base, must_exist=True)
                names = sorted(os.listdir(folder), key=str.casefold)
            except OSError as exc:
                report(exc)
                continue
            children = []
            for name in names:
                if name.casefold() in IGNORED_DIRS or self.is_secret(name):
                    continue
                rel = name if base == "." else f"{base}/{name}"
                try:
                    if relative_name(rel) != rel:
                        continue
                    info = checked_stat(folder / name)
                except (OSError, ValueError) as exc:
                    report(exc)
                    continue
                if count >= min(max_entries, 20_000):
                    report("Достигнут лимит записей дерева.")
                    return
                count += 1
                directory = stat.S_ISDIR(info.st_mode)
                if directory:
                    children.append(rel)
                yield rel, 0 if directory else info.st_size, directory
            pending.extend(reversed(children))

    def tree(self, max_entries=4000, errors=None):
        rows = [{"path": rel, "name": rel.rsplit("/", 1)[-1], "dir": directory,
                 "size": size, "depth": rel.count("/"), "secret": False}
                for rel, size, directory in self.walk(max_entries, errors)]
        # Keep each folder next to its descendants in the flat, indented tree.
        return sorted(rows, key=lambda row: row["path"].casefold().split("/"))

    def read_text(self, rel, start_line=None, end_line=None, max_bytes=MAX_AGENT_READ):
        name = relative_name(rel)
        path = self.resolve(name, must_exist=True)
        raw = checked_bytes(path, MAX_VIEW_BYTES)
        text = decode_text(raw)
        lines = text.splitlines(keepends=True)
        total = len(lines)
        for value in (start_line, end_line):
            if value is not None and (type(value) is not int or value < 1):
                raise ValueError("Номера строк должны быть положительными целыми числами.")
        start, end = start_line or 1, min(total, end_line or total)
        if start > max(total, 1) or (end_line is not None and end_line < start):
            raise ValueError("Некорректный диапазон строк.")
        selection = "".join(lines[start - 1:end]).encode("utf-8")
        limit = min(MAX_VIEW_BYTES, max_bytes)
        truncated = len(selection) > limit
        content = selection[:limit].decode("utf-8", errors="ignore")
        last = start - 1 + len(content.splitlines())
        note = f" (строки {start}–{last} из {total})" if total else " (пусто)"
        if truncated:
            note += " [показана только часть текста]"
        return {"ok": True, "path": name, "text": content, "truncated": truncated,
                "complete": not truncated and start == 1 and end == total,
                "size": len(raw), "lines": total, "note": note,
                "sha256": hashlib.sha256(raw).hexdigest()}

    def read_for_viewer(self, rel):
        return self.read_text(rel, max_bytes=MAX_VIEW_BYTES)

    def search(self, query, include=None, max_results=100):
        if not isinstance(query, str) or not 1 <= len(query) <= 1024:
            raise ValueError("Нужна непустая строка поиска до 1024 символов.")
        if include is not None and (not isinstance(include, str) or len(include) > 256):
            raise ValueError("Некорректная маска поиска.")
        needle, results, errors, scanned = query.casefold(), [], [], 0
        for rel, size, directory in self.walk(errors=errors):
            if directory or size > MAX_SEARCH_FILE:
                continue
            if include and not fnmatch.fnmatch(rel.rsplit("/", 1)[-1], include):
                continue
            try:
                text = self.read_text(rel, max_bytes=MAX_SEARCH_FILE)["text"]
            except (OSError, ValueError, RuntimeError):
                continue
            scanned += 1
            for number, line in enumerate(text.splitlines(), 1):
                if needle in line.casefold():
                    results.append({"path": rel, "line": number, "text": line.strip()[:300]})
                    if len(results) >= min(max_results, 100):
                        return {"ok": True, "results": results, "truncated": True, "scanned": scanned}
        return {"ok": True, "results": results, "truncated": bool(errors), "scanned": scanned}

    def summary(self):
        languages, configs, entries, errors = {}, [], [], []
        files = directories = size = 0
        readme = None
        for rel, length, directory in self.walk(errors=errors):
            if directory:
                directories += 1
                continue
            files += 1
            size += length
            name = rel.rsplit("/", 1)[-1]
            language = LANGUAGE_BY_EXT.get(os.path.splitext(name)[1].lower())
            if language:
                languages[language] = languages.get(language, 0) + 1
            if name in CONFIG_FILES and rel.count("/") <= 2:
                configs.append(rel)
            if rel in ENTRY_CANDIDATES:
                entries.append(rel)
            if not readme and rel.casefold() in ("readme.md", "readme.rst") and length <= MAX_AGENT_READ:
                try:
                    readme = self.read_text(rel)["text"][:800]
                except (OSError, ValueError, RuntimeError):
                    pass
        return {"root": self.root.name, "files": files, "directories": directories, "size": size,
                "languages": dict(sorted(languages.items(), key=lambda item: -item[1])[:6]),
                "configs": configs[:12], "entry_points": entries[:8], "readme": readme,
                "incomplete": bool(errors)}

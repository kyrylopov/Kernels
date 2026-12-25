"""Import selected source files with backup and rebuild the developer UI."""
from scripts.build import build
import os
import re
import shutil
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DOWNLOADS = Path(os.environ.get("KERNEL_DOWNLOADS") or Path.home() / "Downloads")
MAX_AGE_HOURS = 12  # старые файлы из «Загрузок» (например, от других проектов) не трогаем
BUILD_BASE = "KernelAI-Developer"
TARGETS = {p.name: p for p in (ROOT / "frontend/src").iterdir()
           if p.suffix in {".ts", ".tsx", ".css"}}
TARGETS.update({p.name:p for p in (ROOT / "backend").rglob("*.py") if p.name != "__init__.py"})
TARGETS.update({"main.py": ROOT / "main.py", "index.html": ROOT / "frontend/index.html"})

def latest_build_dir():
    dist = ROOT / "dist"
    if not dist.is_dir():
        return None
    pattern = re.compile(rf"^{re.escape(BUILD_BASE)}(?: version 1\.(\d+))?$", re.I)
    candidates = []
    for path in dist.glob(f"{BUILD_BASE}*"):
        match = pattern.fullmatch(path.name)
        if path.is_dir() and match:
            candidates.append((int(match.group(1) or 0), path))
    return max(candidates, key=lambda item: item[0], default=(0, None))[1]


def newest(name):
    stem, ext = os.path.splitext(name)
    pattern = re.compile(rf"^{re.escape(stem)}(?: \(\d+\))?{re.escape(ext)}$", re.I)
    found = [p for p in DOWNLOADS.glob(f"{stem}*{ext}") if p.is_file() and pattern.match(p.name)]
    found = [p for p in found if time.time() - p.stat().st_mtime < MAX_AGE_HOURS * 3600]
    return max(found, key=lambda p: p.stat().st_mtime, default=None)


def main():
    plan = [(name, src) for name in TARGETS if (src := newest(name))]
    if not plan:
        print(f"В папке {DOWNLOADS} нет свежих файлов (за последние {MAX_AGE_HOURS} ч).")
        return
    print("Нашёл в «Загрузках»:")
    for name, src in plan:
        print(f"  {name:12} <- {src.name}")
    if input("\nПрименить? Enter — да, n — отмена: ").strip().lower() in {"n", "no", "н", "нет"}:
        print("Отменено.")
        return

    for name, src in plan:
        dest = TARGETS[name]
        shutil.copy2(dest, dest.with_name(name + ".bak"))
        shutil.copy2(src, dest)
    build(check=True)
    if any(name.endswith(".py") for name, _ in plan):
        print("Для обновления EXE запустите build_exe.bat.")
    else:
        packaged = latest_build_dir()
        if packaged and (packaged / "frontend/dist").is_dir():
            shutil.copytree(ROOT / "frontend/dist", packaged / "frontend/dist", dirs_exist_ok=True)
        print("Перезапустите приложение.")

if __name__ == "__main__":
    main()

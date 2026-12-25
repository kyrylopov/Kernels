"""Build the developer UI with locked dependencies and check it before launch."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
FRONTEND = ROOT / "frontend"
TOOLS = FRONTEND / ".tools"
DIST = FRONTEND / "dist"
STAMP = DIST / ".build.json"
LOCK = FRONTEND / "package-lock.json"
MODULES = FRONTEND / "node_modules"
DEPS_STAMP = MODULES / ".kernel-dependencies"


def node_command():
    local = TOOLS / "node_modules/node-win-x64/bin/node.exe"
    node = local if os.name == "nt" and local.is_file() else shutil.which("node")
    if not node:
        raise SystemExit("Install Node.js 22.12+ with npm to build Kernel AI.")
    return str(node)


def run(*args, cwd=FRONTEND):
    env = os.environ.copy()
    env["PATH"] = str(Path(node_command()).parent) + os.pathsep + env.get("PATH", "")
    subprocess.run(args, cwd=cwd, env=env, check=True)


def fingerprint(files):
    digest = hashlib.sha256()
    for path in sorted(files):
        if path.is_file():
            digest.update(path.relative_to(FRONTEND).as_posix().encode())
            digest.update(hashlib.sha256(path.read_bytes()).digest())
    return digest.hexdigest()


def source_hash():
    sources = [FRONTEND / name for name in (
        "index.html", "package.json", "package-lock.json", "tsconfig.json", "vite.config.ts"
    )]
    for folder in ("src", "public"):
        sources.extend((FRONTEND / folder).rglob("*"))
    return fingerprint(sources)


def output_hash():
    return fingerprint(p for p in DIST.rglob("*") if p != STAMP)


def current():
    try:
        if not (DIST / "index.html").is_file():
            return False
        return json.loads(STAMP.read_text(encoding="utf-8")) == {
            "source": source_hash(), "output": output_hash()
        }
    except (OSError, ValueError):
        return False


def install():
    local = TOOLS / "npm/bin/npm-cli.js"
    if local.is_file():
        cmd = [node_command(), str(local)]
    else:
        npm = shutil.which("npm.cmd") or shutil.which("npm")
        if not npm:
            raise SystemExit("Install npm to restore frontend dependencies.")
        cmd = [npm]
    run(*cmd, "ci", "--include=dev", "--no-audit", "--no-fund")
    DEPS_STAMP.write_text(fingerprint([LOCK, FRONTEND / "package.json"]), encoding="ascii")


def build(check=False, clean=False):
    node = node_command()
    source = source_hash()
    if (clean or not DEPS_STAMP.exists()
            or DEPS_STAMP.read_text(encoding="ascii") != fingerprint([LOCK, FRONTEND / "package.json"])
            or not (MODULES / "typescript/bin/tsc").exists()
            or not (MODULES / "vite/bin/vite.js").exists()):
        install()
    run(node, "node_modules/typescript/bin/tsc", "--noEmit")
    run(node, "node_modules/vite/bin/vite.js", "build")
    if check:
        run(node, "--test", *(str(path) for path in sorted((FRONTEND / "tests").glob("*.test.mjs"))))
        run(sys.executable, "-m", "unittest", "discover", "-s", "tests", cwd=ROOT)
    if source != source_hash():
        raise SystemExit("Frontend changed during build. Run again.")
    STAMP.write_text(json.dumps({"source": source, "output": output_hash()}), encoding="utf-8")


def ensure_current():
    if not current():
        build()


if __name__ == "__main__":
    build("--check" in sys.argv, "--ci" in sys.argv)

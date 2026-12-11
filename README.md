# Kernel AI

Kernel AI is a Windows desktop client for local language models managed by Ollama. The interface is built with HTML, CSS, and JavaScript and runs in `pywebview`; Python handles Ollama, local files, voice features, settings, and updates.

## Run from source

1. Install 64-bit Python 3.10 or newer.
2. Run `run.bat`. It installs the packages from `requirements.txt` when needed and starts `main.py`.
3. Install or start Ollama, then choose a model in the app.

## Build the standalone EXE

Run `build_exe.bat`. It uses Python 3.11, 3.12, or 3.13 (64-bit), creates a fresh `.buildenv`, installs the build dependencies, and writes the completed executable to `dist\KernelAI.exe`.

Python virtual environments cannot be moved between folders or Windows user profiles. The project can be moved, but `.buildenv` must be recreated; the build script does this automatically once it finds a working Python interpreter. It checks the Python launcher, PATH, standard install folders, and the Windows Python registry. If none works and `winget` is available, the script offers to install Python 3.12 for the current Windows user.

The build is staged under `build\stage-dist`. A failed PyInstaller run leaves the previous `dist\KernelAI.exe` in place. A successful build replaces it. The script also recreates `.buildenv` and `build`, so keep source files and personal data outside those generated folders.

## Project map

- `main.py` — desktop window, WebView2 setup, and permission handling.
- `backend.py` — Python API exposed to the UI; chat, model, voice, and update tasks.
- `core.py` — Ollama integration, settings/history persistence, attachment parsing, downloads, voice engines, and system metrics.
- `web/` — app screens and frontend behavior.
- `models.json` — curated model catalogue.
- `build_exe.bat` — supported one-file Windows build.

## Attachment limits

Current attachment limits are intentionally generous: an individual attachment and the combined attachments in one request are each capped at 512 MiB. Stored chat images also have 512 MiB per-chat and total caps. Extracted text is capped separately at 200,000 characters per file. These limits are enforced in both `web/app.js` and `backend.py`/`core.py`; change them together only when reviewing memory use and chat-history storage behavior.

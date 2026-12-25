@echo off
cd /d "%~dp0"
rem Запуск из исходников без VS Code и без чёрного окна консоли.
if exist ".venv\Scripts\pythonw.exe" (
  start "" ".venv\Scripts\pythonw.exe" main.py
) else (
  start "" pythonw main.py
)

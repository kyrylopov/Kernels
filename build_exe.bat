@echo off
cd /d "%~dp0"
title Kernel AI build

set "PY="
if exist ".venv\Scripts\python.exe" set "PY=.venv\Scripts\python.exe"
if not defined PY (
  where py >nul 2>nul
  if not errorlevel 1 (
    py -3 -c "import sys" >nul 2>nul
    if not errorlevel 1 set "PY=py -3"
  )
)
if not defined PY (
  where python >nul 2>nul
  if not errorlevel 1 set "PY=python"
)
if not defined PY (
  echo [ERROR] Python not found. Install Python 3.10+ and enable Add to PATH.
  pause
  exit /b 1
)

echo Using: %PY%
%PY% --version
if errorlevel 1 (
  echo [ERROR] Cannot run Python.
  pause
  exit /b 1
)

echo [1/4] Installing PyInstaller...
%PY% -m pip install --upgrade pyinstaller
if errorlevel 1 goto :fail

echo [2/4] Building (1-3 min)...
if exist assets\icon.ico (
  %PY% -m PyInstaller --noconfirm --clean --windowed --name KernelAI --icon assets\icon.ico main.py
) else (
  %PY% -m PyInstaller --noconfirm --clean --windowed --name KernelAI main.py
)
if errorlevel 1 goto :fail

echo [3/4] Copying web UI and models.json...
if exist "dist\KernelAI\web" rmdir /s /q "dist\KernelAI\web"
xcopy /E /I /Y /Q web "dist\KernelAI\web" >nul
if errorlevel 1 goto :fail
if exist models.json copy /Y models.json "dist\KernelAI\" >nul

echo [4/4] Done.
echo.
echo Run: dist\KernelAI\KernelAI.exe
echo Copy the whole dist\KernelAI folder if you move the app.
pause
exit /b 0

:fail
echo.
echo Build failed. Copy the error text above and send it.
pause
exit /b 1

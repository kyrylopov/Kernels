@echo off
setlocal
cd /d "%~dp0"

set "PYTHON="
where py >nul 2>nul
if not errorlevel 1 (
    py -3 --version >nul 2>nul
    if not errorlevel 1 set "PYTHON=py -3"
)
if not defined PYTHON (
    where python >nul 2>nul
    if not errorlevel 1 set "PYTHON=python"
)
if not defined PYTHON (
    echo [ERROR] Python 3 not found.
    pause
    exit /b 1
)

echo Installing build deps...
%PYTHON% -m pip install -r requirements.txt pyinstaller
if errorlevel 1 goto :error

if not exist "web\index.html" (
    echo [ERROR] web\index.html missing
    pause
    exit /b 1
)
if not exist "web\styles.css" (
    echo [ERROR] web\styles.css missing
    pause
    exit /b 1
)
if not exist "web\app.js" (
    echo [ERROR] web\app.js missing
    pause
    exit /b 1
)

echo.
echo Building SINGLE-FILE Kernel_AI.exe ...
echo.

%PYTHON% -m PyInstaller --noconfirm --clean --windowed --onefile --name Kernel_AI ^
  --add-data "web;web" ^
  --add-data "models.json;." ^
  --hidden-import=bottle ^
  --hidden-import=clr ^
  --hidden-import=psutil ^
  --hidden-import=pypdf ^
  --hidden-import=certifi ^
  --collect-all=webview ^
  main.py

if errorlevel 1 goto :error
if not exist "dist\Kernel_AI.exe" goto :error

echo.
echo ============================================
echo  OK: dist\Kernel_AI.exe  (version in core.py)
echo  Upload only this file to GitHub Releases.
echo ============================================
pause
exit /b 0

:error
echo Build failed.
pause
exit /b 1

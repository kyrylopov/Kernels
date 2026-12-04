@echo off
setlocal
cd /d "%~dp0"

rem Find a working Python 3 launcher. Prefer the Windows py launcher.
set "PYTHON="
where py >nul 2>nul
if not errorlevel 1 (
    py -3 --version >nul 2>nul
    if not errorlevel 1 set "PYTHON=py -3"
)
if not defined PYTHON (
    where python >nul 2>nul
    if not errorlevel 1 (
        python --version >nul 2>nul
        if not errorlevel 1 set "PYTHON=python"
    )
)

if not defined PYTHON (
    echo [ERROR] Python 3 was not found.
    echo Install Python 3.10 or newer from:
    echo https://www.python.org/downloads/windows/
    echo IMPORTANT: enable "Add Python to PATH" during installation.
    echo Then close this window and run run.bat again.
    start "" "https://www.python.org/downloads/windows/"
    pause
    exit /b 1
)

echo Using Python:
%PYTHON% --version

rem Install dependencies only when one or more imports are missing.
%PYTHON% -c "import webview, psutil, pypdf, certifi" >nul 2>nul
if errorlevel 1 (
    echo Installing required packages. This may take a few minutes...
    %PYTHON% -m pip install --upgrade pip
    if errorlevel 1 goto :error
    %PYTHON% -m pip install -r requirements.txt
    if errorlevel 1 goto :error
)

%PYTHON% main.py
if errorlevel 1 goto :error
exit /b 0

:error
echo.
echo Kernel AI could not start. Check the error message above.
pause
exit /b 1

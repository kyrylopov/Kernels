@echo off
setlocal
cd /d "%~dp0" || goto :fail
title Kernel AI - EXE build

set "PY_CMD="
if exist "%~dp0.venv\Scripts\python.exe" set "PY_CMD="%~dp0.venv\Scripts\python.exe""
if defined PY_CMD call %PY_CMD% --version
if defined PY_CMD if errorlevel 1 set "PY_CMD="
if defined PY_CMD goto :python_ready
where py >nul 2>nul
if errorlevel 1 goto :check_python
set "PY_CMD=py -3"
call %PY_CMD% --version
if not errorlevel 1 goto :python_ready
set "PY_CMD="
:check_python
where python >nul 2>nul
if errorlevel 1 goto :no_python
set "PY_CMD=python"
call %PY_CMD% --version || goto :python_failed
:python_ready

set "BUILD_BASE=KernelAI-Developer"
set "EXE_NAME=Kernel AI"
set "BUILD_NAME=%BUILD_BASE%"
if not exist "dist\%BUILD_NAME%" goto :build_name_ready
set "VERSION_MINOR=1"
:find_next_build_name
set "BUILD_NAME=%BUILD_BASE% version 1.%VERSION_MINOR%"
if exist "dist\%BUILD_NAME%" (
    set /a VERSION_MINOR+=1
    goto :find_next_build_name
)
:build_name_ready

echo [1/4] Testing and building the interface...
call %PY_CMD% scripts\build.py --check || goto :fail
echo [2/4] Installing or updating PyInstaller...
call %PY_CMD% -m pip install --upgrade pyinstaller || goto :fail

echo [3/4] Building the application (this may take a few minutes)...
call %PY_CMD% -m PyInstaller --noconfirm --clean --onefile --windowed --name "%EXE_NAME%" --icon assets\icon.ico --version-file assets\version_info.txt --add-data "frontend\dist;frontend\dist" --add-data "models.json;." --add-data "assets\icon.ico;assets" --add-data "assets\MicrosoftEdgeWebview2Setup.exe;." main.py || goto :fail

echo [4/4] Placing the single-file executable...
if exist "dist\%BUILD_NAME%" rmdir /S /Q "dist\%BUILD_NAME%" || goto :fail
mkdir "dist\%BUILD_NAME%" || goto :fail
move "dist\%EXE_NAME%.exe" "dist\%BUILD_NAME%\%EXE_NAME%.exe" >nul || goto :fail

set "EXE_PATH=dist\%BUILD_NAME%\%EXE_NAME%.exe"
set "HASH="
for /f "skip=1 tokens=* delims=" %%H in ('certutil -hashfile "%EXE_PATH%" SHA256') do if not defined HASH set "HASH=%%H"
> "dist\%BUILD_NAME%\%EXE_NAME%.exe.sha256" echo %HASH%  %EXE_NAME%.exe

echo.
echo Build complete: %EXE_PATH%
if defined HASH echo SHA-256: %HASH%
echo Send only this one .exe file; it runs without Python or other libraries.
pause
exit /b 0

:no_python
echo Python 3 was not found. Install Python 3 or create .venv\Scripts\python.exe.
goto :fail

:python_failed
echo Python could not start. Check your Python installation and PATH.
goto :fail

:fail
echo.
echo Build failed. Review the error above.
pause
exit /b 1

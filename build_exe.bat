@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Kernel AI - build ONE standalone EXE
set "ROOT=%CD%"

rem ---- 1. Find a usable Python 3.11 / 3.12 / 3.13 (64-bit). ----
rem Python virtual environments are not portable: moving this folder makes .buildenv stale.
call :FindPython
if not defined PY (
    where winget >nul 2>nul
    if not errorlevel 1 (
        echo No usable Python 3.11-3.13 was found. The Microsoft Store alias may be present but unusable.
        choice /C YN /M "Install Python 3.12 for this Windows user with winget"
        if errorlevel 2 goto :python_missing
        winget install --id Python.Python.3.12 --exact --scope user --accept-package-agreements --accept-source-agreements
        if errorlevel 1 (
            echo [ERROR] winget could not install Python.
            goto :python_missing
        )
        call :FindPython
    )
)
if not defined PY goto :python_missing
echo Using: %PY%
%PY% -c "import struct,sys; assert sys.version_info[:2] in ((3,11),(3,12),(3,13)); assert struct.calcsize('P')==8, 'Use 64-bit Python'; print(sys.version)"
if errorlevel 1 goto :fail

for %%F in (main.py backend.py core.py models.json requirements.txt) do (
    if not exist "%ROOT%\%%F" ( echo [ERROR] Missing file: %%F & goto :fail )
)
for %%F in (index.html styles.css app.js) do (
    if not exist "%ROOT%\web\%%F" ( echo [ERROR] Missing web\%%F & goto :fail )
)

rem ---- 2. Clean virtual environment: the build never depends on what is installed on this PC. ----
echo.
echo [1/4] Creating clean build environment...
if exist "%ROOT%\.buildenv" rmdir /s /q "%ROOT%\.buildenv"
%PY% -m venv "%ROOT%\.buildenv"
if errorlevel 1 goto :fail
set "BPY=%ROOT%\.buildenv\Scripts\python.exe"
"%BPY%" -m pip install --upgrade pip
if errorlevel 1 goto :fail
echo.
echo [2/4] Installing dependencies...
"%BPY%" -m pip install -r "%ROOT%\requirements.txt" pyinstaller
if errorlevel 1 goto :fail

rem ---- 3. Build to a staging folder; keep the last working EXE until the new one succeeds. ----
echo.
echo [3/4] Preparing a clean staging area...
if exist "%ROOT%\build" rmdir /s /q "%ROOT%\build"

echo.
echo [4/4] Building ONE-FILE KernelAI.exe ...
set "ICON="
if exist "%ROOT%\assets\icon.ico" set "ICON=--icon "%ROOT%\assets\icon.ico""
"%BPY%" -m PyInstaller --noconfirm --clean --onefile --windowed --name KernelAI %ICON% ^
  --distpath "%ROOT%\build\stage-dist" --workpath "%ROOT%\build\pyinstaller" --specpath "%ROOT%\build\spec" ^
  --add-data "%ROOT%\web;web" --add-data "%ROOT%\models.json;." ^
  --collect-all webview --collect-all pythonnet --collect-all clr_loader ^
  --hidden-import clr --hidden-import psutil --hidden-import pypdf --hidden-import certifi ^
  "%ROOT%\main.py"
if errorlevel 1 goto :fail

rem ---- 4. Checks ----
if not exist "%ROOT%\build\stage-dist\KernelAI.exe" ( echo [ERROR] The staged dist\KernelAI.exe was not created. & goto :fail )
for %%F in ("%ROOT%\build\stage-dist\KernelAI.exe") do set "SZ=%%~zF"
if %SZ% LSS 10000000 ( echo [ERROR] EXE is only %SZ% bytes - too small to be a one-file build. & goto :fail )
if not exist "%ROOT%\dist" mkdir "%ROOT%\dist"
if exist "%ROOT%\dist\KernelAI" rmdir /s /q "%ROOT%\dist\KernelAI"
move /Y "%ROOT%\build\stage-dist\KernelAI.exe" "%ROOT%\dist\KernelAI.exe" >nul
if errorlevel 1 ( echo [ERROR] Could not replace dist\KernelAI.exe. Close it if it is running and try again. & goto :fail )

echo.
echo ============================================================
echo  OK: dist\KernelAI.exe   ^(%SZ% bytes^)
echo  This is ONE file. Give people ONLY this file.
echo  SHA256 for latest.json:
certutil -hashfile "%ROOT%\dist\KernelAI.exe" SHA256 | findstr /v /i "hash certutil"
echo ============================================================
echo.
pause
exit /b 0

:fail
echo.
echo [ERROR] Build failed. Copy the full text above and send it.
pause
exit /b 1

:python_missing
echo [ERROR] A usable 64-bit Python 3.11, 3.12, or 3.13 was not found.
echo Install Python 3.12 from https://www.python.org/downloads/windows/ and enable the Python launcher,
echo or rerun this script and accept the winget installation prompt.
echo The Microsoft Store command alias alone is not enough if it cannot start the interpreter.
goto :fail

:FindPython
set "PY="
for %%V in (3.13 3.12 3.11) do call :TryPythonCommand py -%%V
call :TryPythonCommand python
call :TryPythonCommand python3
for %%V in (313 312 311) do call :TryPythonPath "%LOCALAPPDATA%\Programs\Python\Python%%V\python.exe"
for %%V in (313 312 311) do call :TryPythonPath "%ProgramFiles%\Python%%V\python.exe"
for %%V in (3.13 3.12 3.11) do call :TryPythonRegistry HKCU %%V
for %%V in (3.13 3.12 3.11) do call :TryPythonRegistry HKLM %%V
exit /b 0

:TryPythonCommand
if defined PY exit /b 0
set "PY_CANDIDATE=%~1"
if not "%~2"=="" set "PY_CANDIDATE=%PY_CANDIDATE% %~2"
%PY_CANDIDATE% -c "import struct,sys; raise SystemExit(0 if sys.version_info[:2] in ((3,11),(3,12),(3,13)) and struct.calcsize('P')==8 else 1)" >nul 2>nul
if errorlevel 1 exit /b 1
set "PY=%PY_CANDIDATE%"
exit /b 0

:TryPythonPath
if defined PY exit /b 0
if not exist "%~1" exit /b 1
"%~1" -c "import struct,sys; raise SystemExit(0 if sys.version_info[:2] in ((3,11),(3,12),(3,13)) and struct.calcsize('P')==8 else 1)" >nul 2>nul
if errorlevel 1 exit /b 1
set "PY="%~1""
exit /b 0

:TryPythonRegistry
if defined PY exit /b 0
set "PY_KEY=%~1\Software\Python\PythonCore\%~2\InstallPath"
for /f "tokens=2,*" %%A in ('reg query "%PY_KEY%" /v ExecutablePath 2^>nul ^| findstr /i /c:"ExecutablePath"') do call :TryPythonPath "%%B"
if defined PY exit /b 0
for /f "tokens=2,*" %%A in ('reg query "%PY_KEY%" /ve 2^>nul ^| findstr /i /c:"(Default)"') do call :TryPythonPath "%%B\python.exe"
exit /b 0

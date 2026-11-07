@echo off
rem Launch the OpenBots desktop application from this script's own checkout. `bun run` resolves the
rem workspace from the caller's directory, so without this a launcher copied or invoked from another
rem checkout starts that checkout's application instead of this one.
rem
rem `bun run start` is the same command an editor or agent uses, so every local launch opens the
rem Electron desktop app instead of the browser surface in packages/app.
setlocal
cd /d "%~dp0"

where bun >nul 2>nul
if errorlevel 1 (
  echo Failed to start OpenBots: bun is not on PATH. Install Bun from https://bun.sh and try again.
  pause
  exit /b 1
)

rem Name the source this launch uses: a window opened by another checkout looks identical otherwise.
for /f "delims=" %%c in ('git rev-parse --short HEAD 2^>nul') do set "commit=%%c"
if not defined commit set "commit=unknown"
echo Starting the OpenBots desktop app from %CD% at commit %commit%

echo.
bun run start
set "code=%ERRORLEVEL%"

if not "%code%"=="0" (
  echo.
  echo OpenBots exited with code %code%. See the output above for the reason.
  pause
)

exit /b %code%

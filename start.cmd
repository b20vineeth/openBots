@echo off
rem Launch OpenBots from this script's own checkout. `bun run` resolves the workspace from the
rem caller's directory, so without this a launcher copied or invoked from another checkout starts
rem that checkout's application instead of this one.
setlocal
cd /d "%~dp0"

where bun >nul 2>nul
if errorlevel 1 (
  echo Failed to start OpenBots: bun is not on PATH. Install Bun from https://bun.sh and try again.
  pause
  exit /b 1
)

bun run dev:desktop
set "code=%ERRORLEVEL%"

if not "%code%"=="0" (
  echo.
  echo OpenBots exited with code %code%. See the output above for the reason.
  pause
)

exit /b %code%

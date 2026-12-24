@echo off
setlocal
cd /d "%~dp0"
echo Tablay - Firefox temporary preview
echo Press Ctrl+T in the test window to open Tablay. Close Firefox to finish.
node build.cjs
if errorlevel 1 goto failed
call npm exec --offline --yes --package=web-ext@10.10.0 -- web-ext run --source-dir dist/firefox --no-reload --start-url about:newtab
if not errorlevel 1 exit /b 0
:failed
echo Preview could not start. Load dist/firefox/manifest.json via about:debugging instead.
pause
exit /b 1

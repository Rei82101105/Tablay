@echo off
setlocal
powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File "%~dp0tools\wallpaper-engine\setup.ps1" %*
set "status=%errorlevel%"
if "%~1"=="" pause
exit /b %status%

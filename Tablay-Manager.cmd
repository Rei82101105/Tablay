@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
set "TABLAY_JSON=%~1"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -STA -File "%~dp0tools\plugin-ui.ps1"
if errorlevel 1 goto fallback
exit /b 0
:fallback
echo 无法打开图形界面，正在切换到文字菜单。
"%~dp0Tablay-Plugins.cmd" "%~1"

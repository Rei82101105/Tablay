@echo off
setlocal DisableDelayedExpansion
chcp 65001 >nul
where.exe node.exe >nul 2>nul
if errorlevel 1 goto missing
set "TABLAY_JSON=%~1"
node.exe "%~dp0tools\plugin-manager.cjs" --menu
if errorlevel 1 goto failed
if not defined TABLAY_JSON exit /b 0
echo 按任意键关闭窗口。
pause >nul
exit /b 0
:missing
echo 请先安装 Node.js 长期支持版，然后重新打开 Tablay-Plugins.cmd。
:failed
echo 按任意键关闭窗口。
pause >nul
exit /b 1

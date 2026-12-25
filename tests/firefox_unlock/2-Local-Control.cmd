@echo off
setlocal
chcp 65001 >nul
python -B -X utf8 "%~dp0start.py" --web
pause

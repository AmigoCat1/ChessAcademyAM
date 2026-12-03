@echo off
setlocal
cd /d "%~dp0"
set "PATH=%~dp0runtime\node;%PATH%"
"runtime\python\python.exe" -X utf8 launch.py
if errorlevel 1 pause

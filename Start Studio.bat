@echo off
title BandLab Backup
cd /d "%~dp0studio"
py -3 --version >nul 2>nul && (py -3 server.py & goto end)
python --version >nul 2>nul && (python server.py & goto end)
echo The studio needs Python, which is free.
echo Get it at https://www.python.org/downloads/ then open this file again.
pause
exit /b
:end
if errorlevel 1 pause

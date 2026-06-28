@echo off
REM Altnautica Command - one-click DEMO launcher (double-click this file)
cd /d "%~dp0"
powershell -ExecutionPolicy Bypass -File "%~dp0start-demo.ps1"
pause

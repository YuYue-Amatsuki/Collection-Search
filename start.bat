@echo off
chcp 65001 >nul
cd /d "%~dp0site"
node server.mjs --open
if errorlevel 1 pause

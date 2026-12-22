@echo off
cd /d "%~dp0"
title Campus Volunteer Hours System

if not exist "node_modules\mysql2" (
  echo.
  echo [X] Dependencies not installed. Run setup.bat first.
  echo.
  pause
  exit /b 1
)

REM ---------- DB parameters: start.bat USER PASSWORD [HOST] [PORT] ----------
set "DB_HOST=127.0.0.1"
set "DB_PORT=3306"
set "DB_USER=root"
set "DB_PASSWORD=123456"
if not "%~1"=="" set "DB_USER=%~1"
if not "%~2"=="" set "DB_PASSWORD=%~2"
if not "%~3"=="" set "DB_HOST=%~3"
if not "%~4"=="" set "DB_PORT=%~4"

echo ============================================================
echo   Campus Volunteer Hours System starting...
echo ============================================================
echo.

REM open the browser after 3 seconds
start "" /b cmd /c "timeout /t 3 >nul && start http://localhost:3000"

node server.js

echo.
echo Server stopped.
pause

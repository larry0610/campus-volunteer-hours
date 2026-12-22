@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"
title Campus Volunteer Hours - Setup

echo ============================================================
echo   Campus Volunteer Hours System - Setup
echo   Windows 10/11 + Node.js 18+ + MySQL 8.0
echo ============================================================
echo.

REM ---------- DB parameters (can be overridden by arguments) ----------
set "DB_HOST=127.0.0.1"
set "DB_PORT=3306"
set "DB_USER=root"
set "DB_PASSWORD=123456"
if not "%~1"=="" set "DB_USER=%~1"
if not "%~2"=="" set "DB_PASSWORD=%~2"
if not "%~3"=="" set "DB_HOST=%~3"
if not "%~4"=="" set "DB_PORT=%~4"

REM ---------- 1. Node.js ----------
where node >nul 2>nul
if errorlevel 1 goto :no_node
for /f "delims=" %%v in ('node -v 2^>nul') do set "NODE_VER=%%v"
echo [1/3] Node.js !NODE_VER!
where npm >nul 2>nul
if errorlevel 1 goto :no_npm

REM ---------- 2. npm install ----------
if exist "node_modules\mysql2" (
  echo [2/3] Dependencies already installed, skipped
) else (
  echo [2/3] Installing dependencies, please wait 1-3 minutes ...
  call npm install --no-audit --no-fund
  if errorlevel 1 goto :npm_fail
)

REM ---------- 3. Locate mysql client ----------
set "MYSQL_EXE="
where mysql >nul 2>nul && set "MYSQL_EXE=mysql"
if not defined MYSQL_EXE (
  for %%p in (
    "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe"
    "C:\Program Files\MySQL\MySQL Server 8.4\bin\mysql.exe"
    "C:\Program Files\MySQL\MySQL Server 8.1\bin\mysql.exe"
    "C:\xampp\mysql\bin\mysql.exe"
    "D:\xampp\mysql\bin\mysql.exe"
    "C:\wamp64\bin\mysql\mysql8.0.31\bin\mysql.exe"
  ) do if exist %%p set "MYSQL_EXE=%%~p"
)
if not defined MYSQL_EXE goto :no_mysql

echo [3/3] Connecting to %DB_USER%@%DB_HOST%:%DB_PORT% ...
"%MYSQL_EXE%" -h%DB_HOST% -P%DB_PORT% -u%DB_USER% -p%DB_PASSWORD% -e "SELECT 1;" >nul 2>nul
if errorlevel 1 goto :db_fail

set "DB_EXISTS="
"%MYSQL_EXE%" -h%DB_HOST% -P%DB_PORT% -u%DB_USER% -p%DB_PASSWORD% -N -e "SHOW DATABASES LIKE 'campus_volunteer';" > "%TEMP%\cv_dbs.txt" 2>nul
for /f "usebackq delims=" %%r in ("%TEMP%\cv_dbs.txt") do set "DB_EXISTS=%%r"
del "%TEMP%\cv_dbs.txt" >nul 2>nul

if defined DB_EXISTS (
  echo.
  echo [WARN] Database campus_volunteer already exists.
  echo     Initializing will DROP and rebuild its 16 tables.
  set /p "OVERWRITE=    Rebuild with demo data? (y/N): "
  if /i not "!OVERWRITE!"=="y" (
    echo     Skipped, existing data kept.
    goto :done
  )
)

echo     Creating schema and demo data ...
call npm run reset
if errorlevel 1 goto :import_fail
echo     Done: 16 tables + demo data.

:done
echo.
echo ============================================================
echo   Setup completed
echo.
echo   Database : %DB_USER%@%DB_HOST%:%DB_PORT%  /  campus_volunteer
echo   Start    : double-click start.bat
echo   Accounts : 90000001 admin / 202600042 organizer / 202600041 student
echo              password is 123456 for all
echo ============================================================
pause
exit /b 0

REM ================= error branches =================
:no_node
echo.
echo [X] Node.js not found.
echo     Install Node.js 18+ from https://nodejs.org/en/download
echo     Keep default options so npm is added to PATH.
pause
exit /b 1

:no_npm
echo.
echo [X] npm not found. Reinstall Node.js with default options.
pause
exit /b 1

:npm_fail
echo.
echo [X] npm install failed. Check your network.
echo     In China you may run: npm config set registry https://registry.npmmirror.com
pause
exit /b 1

:no_mysql
echo.
echo [X] mysql.exe not found.
echo     1) Install MySQL 8.0 or XAMPP (bundled MySQL)
echo     2) Add MySQL bin folder to PATH, e.g.
echo        C:\Program Files\MySQL\MySQL Server 8.0\bin
echo     3) Then run: npm run reset   (creates tables + demo data)
pause
exit /b 1

:db_fail
echo.
echo [X] Cannot connect to MySQL.
echo     1) Make sure the MySQL service is running (usually MySQL80)
echo     2) Check credentials: setup.bat USER PASSWORD [HOST] [PORT]
echo     3) Default is root / 123456 / 127.0.0.1:3306
pause
exit /b 1

:import_fail
echo.
echo [X] Database initialization failed.
echo     Make sure the account can create tables, then run:
echo         npm run reset
pause
exit /b 1

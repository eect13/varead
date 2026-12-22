@echo off
setlocal EnableExtensions
title Varead - 1-Click Web Preview
cd /d "%~dp0"

echo ========================================================
echo   Varead - Calm, Fast Document Reader (Web Preview)
echo ========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  if exist "%ProgramFiles%\nodejs\node.exe" (
    set "PATH=%ProgramFiles%\nodejs;%PATH%"
  )
)

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js was not found on PATH.
  echo Please install Node.js LTS from https://nodejs.org/ and try again.
  pause
  exit /b 1
)

where npm.cmd >nul 2>nul
if errorlevel 1 (
  echo [ERROR] npm.cmd was not found on PATH.
  echo Please reinstall Node.js LTS from https://nodejs.org/ and try again.
  pause
  exit /b 1
)

node -e "fetch('http://localhost:5173').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >nul 2>nul
if not errorlevel 1 (
  echo Varead Web Preview is already running at http://localhost:5173
  echo Opening in your default browser...
  start "" "http://localhost:5173/"
  timeout /t 2 /nobreak >nul
  exit /b 0
)

if not exist "node_modules" (
  echo Installing dependencies for first-time preview...
  call npm.cmd install
  if errorlevel 1 (
    echo [ERROR] npm install failed.
    pause
    exit /b 1
  )
)

echo Starting Varead Web Preview at http://localhost:5173 ...
echo Press Ctrl+C in this window to stop the preview server.
echo.
call npm.cmd run preview:web
if errorlevel 1 (
  echo.
  echo [ERROR] Varead Web Preview failed to start or stopped with an error.
  pause
  exit /b 1
)

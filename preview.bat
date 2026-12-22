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
  echo [ERROR] Node.js was not found on PATH.
  echo Please install Node.js LTS from https://nodejs.org/ and try again.
  pause
  exit /b 1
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

@echo off
chcp 65001 >nul
title HuangYe XiaoBiaoKe - LAN Poker Server
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js not found. Please install Node.js 20+ first.
  pause
  exit /b 1
)
if not exist "node_modules\ws" (
  echo Installing dependencies...
  call npm install
)
node server/index.js --open
echo.
pause

@echo off
cd /d "%~dp0"
if not exist "out\main\index.js" (
  echo Run scripts\setup.ps1 first.
  pause
  exit /b 1
)
node scripts/runtime.cjs
if errorlevel 1 pause

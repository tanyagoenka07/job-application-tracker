@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Install Node.js 22 or newer from https://nodejs.org and run this again. & pause & exit /b 1)
if not exist node_modules call npm install || (pause & exit /b 1)
start "" cmd /c "timeout /t 12 >nul & start http://localhost:4000"
call npm start
pause

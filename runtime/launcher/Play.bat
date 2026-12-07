@echo off
cd /d "%~dp0"
rem Dengan Node.js: game + relay multiplayer di satu port, jadi satu tunnel cukup untuk main online.
rem Tanpa Node.js: server PowerShell bawaan (main sendiri; "Main Online" butuh relay terpisah).
where node >nul 2>nul
if %errorlevel%==0 (
    node "%~dp0deploy\multiplayer-server.js" --static "%~dp0." --open
) else (
    echo Node.js tidak ditemukan: game berjalan tanpa relay multiplayer.
    echo Pasang Node.js dari https://nodejs.org agar bisa main online lewat satu tunnel.
    echo.
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0play-server.ps1"
)
if errorlevel 1 pause

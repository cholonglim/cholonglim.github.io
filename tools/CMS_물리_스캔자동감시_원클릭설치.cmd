@echo off
chcp 65001 >nul
title CMS Physics Scan Auto-Watcher Installer
echo.
echo Starting automatic setup...
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol=3072;$w=New-Object Net.WebClient;$w.Encoding=[Text.Encoding]::UTF8;$u='https://cholonglim.github.io/tools/install-win.ps1?t='+[DateTimeOffset]::UtcNow.ToUnixTimeSeconds();iex $w.DownloadString($u)"
if errorlevel 1 (
  echo.
  echo [ERROR] Setup failed. Please check internet connection and try again.
  pause
  exit /b 1
)
exit /b 0

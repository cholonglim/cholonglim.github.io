@echo off
chcp 65001 >nul
title CMS Physics Scan Auto-Watcher Uninstaller
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$sd=Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Startup'; if(Test-Path $sd){ Get-ChildItem -Path $sd -Filter '*.vbs' -ErrorAction SilentlyContinue | Where-Object { (Get-Content $_.FullName -Raw -ErrorAction SilentlyContinue) -like '*sci-scan-watcher.mjs*' } | Remove-Item -Force -ErrorAction SilentlyContinue }; Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*sci-scan-watcher.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; Write-Host 'Scan auto-watcher stopped and removed.' -ForegroundColor Green"
pause

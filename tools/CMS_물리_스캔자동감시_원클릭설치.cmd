@echo off
chcp 65001 >nul
title CMS Physics Scan Auto-Watcher Installer
echo.
echo Starting automatic setup...
set "PS_EXE=%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe"
set "PS_FILE=%TEMP%\cms-sci-install-%RANDOM%.ps1"
if not exist "%SystemRoot%\System32\curl.exe" goto :fallback
"%SystemRoot%\System32\curl.exe" -fsSL "https://cholonglim.github.io/tools/install-win.ps1?t=%RANDOM%" -o "%PS_FILE%"
if not exist "%PS_FILE%" goto :fallback
"%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -File "%PS_FILE%"
set "RC=%ERRORLEVEL%"
del /f /q "%PS_FILE%" >nul 2>&1
goto :check_rc
:fallback
"%PS_EXE%" -NoProfile -ExecutionPolicy Bypass -Command "[Net.ServicePointManager]::SecurityProtocol=3072;$w=New-Object Net.WebClient;$w.Encoding=[Text.Encoding]::UTF8;$u='https://cholonglim.github.io/tools/install-win.ps1?t='+[DateTimeOffset]::UtcNow.ToUnixTimeSeconds();iex $w.DownloadString($u)"
set "RC=%ERRORLEVEL%"
:check_rc
if "%RC%"=="0" exit /b 0
echo.
echo [ERROR] Setup failed (code %RC%).
echo If 'Access is denied' appears, press Win+R and paste the 1-line PowerShell command from the web guide.
pause
exit /b 1

@echo off
setlocal
net session >nul 2>&1
if errorlevel 1 (
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
set "HOSTS=%SystemRoot%\System32\drivers\etc\hosts"
powershell -NoProfile -Command "$p=$env:HOSTS; (Get-Content $p) | Where-Object { $_ -notmatch '^\s*127\.0\.0\.1\s+mdrricemillsales\s*$' } | Set-Content $p"
netsh interface portproxy delete v4tov4 listenaddress=127.0.0.1 listenport=80 >nul 2>&1
echo The short address is removed. Use the address shown in the start window instead.
pause

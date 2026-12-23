@echo off
setlocal
rem One-time setup: lets you open the app by typing  http://mdrricemillsales/  (no port number).
rem It needs Administrator permission once, so it asks Windows for it.
net session >nul 2>&1
if errorlevel 1 (
  echo Asking Windows for permission to set up the short address...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)
set "HOSTS=%SystemRoot%\System32\drivers\etc\hosts"
findstr /i /c:"mdrricemillsales" "%HOSTS%" | findstr /v /i "mdrricemillsales\.com mdrricemillsales\.localhost" >nul
if errorlevel 1 (
  >>"%HOSTS%" echo 127.0.0.1 mdrricemillsales
)
netsh interface portproxy delete v4tov4 listenaddress=127.0.0.1 listenport=80 >nul 2>&1
netsh interface portproxy add v4tov4 listenaddress=127.0.0.1 listenport=80 connectaddress=127.0.0.1 connectport=5081
sc config iphlpsvc start= auto >nul 2>&1
net start iphlpsvc >nul 2>&1
echo.
echo Done. Start MDR - RICE STORE, then type this in Chrome or Edge:
echo.
echo     http://mdrricemillsales/
echo.
echo Tip: bookmark it so you never have to type it.
pause

@echo off
setlocal
cd /d "%~dp0"
if not exist "runtime\python.exe" goto missing
if "%MDR_HELPER%"=="1" goto openwhenready

rem Work out the port and address from the options (default port 5081).
set "PORT=5081"
set "HOSTNAME=127.0.0.1"
set "NEXT="
for %%A in (%*) do call :readarg "%%~A"

rem Already running? Then just open it in the browser.
call :pickurl
"%SystemRoot%\System32\curl.exe" -s -o nul --max-time 1 "http://127.0.0.1:%PORT%/" >nul 2>&1
if not errorlevel 1 (
  start "" "%URL%"
  exit /b 0
)

rem Re-open this script in a minimized window, then close this one.
if not "%MDR_MINIMIZED%"=="1" (
  set "MDR_MINIMIZED=1"
  start "MDR - RICE STORE" /min cmd /c ""%~f0" %*"
  exit /b 0
)

if exist "%~dp0.stop-requested" del "%~dp0.stop-requested"
rem A hidden helper opens the browser as soon as the server answers.
set "MDR_HELPER=1"
start "" /b cmd /c ""%~f0""
set "MDR_HELPER="

echo MDR - RICE STORE is running. Keep this window open (it can stay minimized).
echo To stop it, run stop.bat or close this window.
"%~dp0runtime\python.exe" -B "%~dp0app.py" %*
if exist "%~dp0.stop-requested" (
  del "%~dp0.stop-requested"
  exit /b 0
)
if errorlevel 1 goto failed
exit /b 0

:openwhenready
rem Check once a second for up to about 60 seconds, then open the browser.
"%SystemRoot%\System32\curl.exe" -s -o nul --max-time 2 --retry 60 --retry-delay 1 --retry-connrefused "http://127.0.0.1:%PORT%/" >nul 2>&1
if errorlevel 1 exit /b 1
start "" "%URL%"
exit /b 0

:readarg
if "%NEXT%"=="port" (set "PORT=%~1" & set "NEXT=" & goto :eof)
if /i "%~1"=="--port" (set "NEXT=port" & goto :eof)
if /i "%~1"=="--local-com" set "HOSTNAME=mdrricemillsales.com"
goto :eof

:pickurl
set "URL=http://%HOSTNAME%:%PORT%/"
if not "%HOSTNAME%"=="127.0.0.1" goto :eof
if not "%PORT%"=="5081" goto :eof
findstr /i /r /c:"127.0.0.1 *mdrricemillsales *$" "%SystemRoot%\System32\drivers\etc\hosts" >nul 2>&1
if not errorlevel 1 set "URL=http://mdrricemillsales/"
goto :eof

:missing
echo Extract the entire ZIP to a writable folder, then run start.bat again.
pause
exit /b 1

:failed
powershell -NoProfile -Command "Add-Type -AssemblyName PresentationFramework; [void][System.Windows.MessageBox]::Show('MDR - RICE STORE could not start. Open the minimized window on the taskbar to see the error.','MDR - RICE STORE','OK','Error')"
echo MDR - RICE STORE could not start. Check the error above and see README.md.
pause
exit /b 1

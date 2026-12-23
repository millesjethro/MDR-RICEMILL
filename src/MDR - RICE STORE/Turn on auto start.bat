@echo off
rem Makes MDR - RICE STORE start by itself when you sign in to Windows.
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "ENTRY=%STARTUP%\MDR - RICE STORE.vbs"
if exist "%STARTUP%\MDR - RICE STORE.lnk" del "%STARTUP%\MDR - RICE STORE.lnk"
rem A tiny launcher file in the Startup folder. It starts run-at-startup.bat minimized.
>"%ENTRY%" echo CreateObject("WScript.Shell").Run """%~dp0run-at-startup.bat""", 7, False
if not exist "%ENTRY%" goto failed
echo.
echo Done. MDR - RICE STORE will now open by itself each time you sign in to Windows.
echo To turn this off, run "Turn off auto start.bat".
echo.
pause
exit /b 0
:failed
echo.
echo Could not set this up. Please send a photo of this window.
echo.
pause
exit /b 1

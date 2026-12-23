@echo off
set "STARTUP=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
if exist "%STARTUP%\MDR - RICE STORE.vbs" del "%STARTUP%\MDR - RICE STORE.vbs"
if exist "%STARTUP%\MDR - RICE STORE.lnk" del "%STARTUP%\MDR - RICE STORE.lnk"
echo.
echo Auto start is off. MDR - RICE STORE will no longer open by itself.
echo.
pause
exit /b 0

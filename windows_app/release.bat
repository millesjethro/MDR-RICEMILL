@echo off
setlocal
rem Builds the Windows program and puts it, ready to use, in the "release" folder next to this file.
cd /d "%~dp0"
call flutter pub get || goto failed
call flutter build windows --release || goto failed
set "OUT=%~dp0release\MDR - RICE STORE"
if exist "%OUT%" rmdir /s /q "%OUT%"
mkdir "%OUT%"
xcopy /e /i /y "%~dp0build\windows\x64\runner\Release\*" "%OUT%\" >nul || goto failed
copy /y "%~dp0release-files\*" "%OUT%\" >nul
mkdir "%OUT%\data" 2>nul
echo.
echo Done. The program is here:
echo   %OUT%
echo Copy your records (rice-ledger.sqlite3) into its "data" folder, then run
echo "Turn on auto start.bat" from that folder once.
pause
exit /b 0
:failed
echo.
echo The build did not finish. Read the message above.
pause
exit /b 1

@echo off
setlocal
rem Puts the newest cloud copy back as your records. Use this only if the records here were lost.
cd /d "%~dp0"
if not exist "%~dp0data\backup-folder.txt" goto nocopy
set /p FOLDER=<"%~dp0data\backup-folder.txt"
if not exist "%FOLDER%\rice-ledger-latest.sqlite3" goto nocopy
echo.
echo This replaces the records on this PC with the cloud copy:
type "%FOLDER%\last-backup.txt"
echo Your current records are kept in the data folder as rice-ledger-before-restore.sqlite3.
echo.
set /p OK=Type YES and press Enter to continue: 
if /i not "%OK%"=="YES" exit /b 0
call "%~dp0stop.bat"
if exist "%~dp0data\rice-ledger.sqlite3" copy /y "%~dp0data\rice-ledger.sqlite3" "%~dp0data\rice-ledger-before-restore.sqlite3" >nul
del "%~dp0data\rice-ledger.sqlite3-wal" "%~dp0data\rice-ledger.sqlite3-shm" >nul 2>&1
copy /y "%FOLDER%\rice-ledger-latest.sqlite3" "%~dp0data\rice-ledger.sqlite3" >nul
echo.
echo Done. Start MDR - RICE STORE again.
pause
exit /b 0
:nocopy
echo.
echo No cloud copy was found. Run "Set up cloud backup.bat" first, or check that Google Drive is running.
pause
exit /b 1

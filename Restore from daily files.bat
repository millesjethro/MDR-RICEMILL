@echo off
setlocal
rem Rebuilds your records from the daily files in the cloud backup (one file per day).
rem A damaged day is skipped and listed; every other day is restored.
cd /d "%~dp0"
if not exist "%~dp0data\backup-folder.txt" goto nocopy
set /p FOLDER=<"%~dp0data\backup-folder.txt"
if not exist "%FOLDER%\daily files\index.json" goto nocopy
echo.
echo This rebuilds the records on this PC from the cloud's daily files.
echo Your current records are kept in the data folder as rice-ledger-before-restore.sqlite3.
echo.
set /p OK=Type YES and press Enter to continue: 
if /i not "%OK%"=="YES" exit /b 0
call "%~dp0stop.bat"
"%~dp0runtime\python.exe" -B "%~dp0app.py" --restore-days "%FOLDER%\daily files"
echo.
echo Done. Start MDR - RICE STORE again.
pause
exit /b 0
:nocopy
echo.
echo No daily files were found. Run "Set up cloud backup.bat" first and let the app run for a minute.
pause
exit /b 1

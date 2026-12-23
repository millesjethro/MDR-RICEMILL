@echo off
setlocal
rem Saves a safe copy of your records to Google Drive every few minutes.
cd /d "%~dp0"
set "DRIVE="
for %%P in ("%USERPROFILE%\My Drive" "%USERPROFILE%\Google Drive\My Drive" "%USERPROFILE%\Google Drive") do if not defined DRIVE if exist "%%~P\" set "DRIVE=%%~P"
if not defined DRIVE for %%L in (G H I J K L M N O P Q R S T U V W X Y Z) do if not defined DRIVE if exist "%%L:\My Drive\" set "DRIVE=%%L:\My Drive"
if not defined DRIVE goto nodrive
set "TARGET=%DRIVE%\MDR - RICE STORE backup"
if not exist "%TARGET%" mkdir "%TARGET%"
if not exist "%~dp0data" mkdir "%~dp0data"
>"%~dp0data\backup-folder.txt" echo %TARGET%
echo.
echo Done. Your records will be copied to:
echo   %TARGET%
echo The first copy appears within a minute while MDR - RICE STORE is running,
echo then again every few minutes after you add or change something.
echo Google Drive uploads it to the cloud by itself.
echo.
pause
exit /b 0
:nodrive
echo.
echo Google Drive was not found on this PC.
echo Install "Google Drive for desktop", sign in, wait until it shows a My Drive folder,
echo then run this file again.
echo.
pause
exit /b 1

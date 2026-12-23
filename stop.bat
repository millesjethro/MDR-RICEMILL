@echo off
setlocal
rem Stops MDR - RICE STORE (the copy in this folder) and closes its minimized window.
set "MDR_PY=%~dp0runtime\python.exe"
echo.>"%~dp0.stop-requested"
powershell -NoProfile -Command "$p = Get-CimInstance Win32_Process -Filter \"Name='python.exe'\" | Where-Object { $_.ExecutablePath -eq $env:MDR_PY }; if ($p) { $p | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }; exit 0 } else { exit 1 }"
if errorlevel 1 (
  del "%~dp0.stop-requested" >nul 2>&1
  echo MDR - RICE STORE was not running.
) else (
  echo MDR - RICE STORE has been stopped.
)
ping -n 3 127.0.0.1 >nul
exit /b 0

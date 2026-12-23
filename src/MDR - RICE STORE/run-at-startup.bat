@echo off
rem Used by the Windows Startup entry (already started minimized).
rem start.bat runs the server and opens the browser as soon as it is ready.
set "MDR_MINIMIZED=1"
call "%~dp0start.bat" %*

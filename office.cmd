@echo off
rem Starts Claude's office viewer.
rem   Double-click:              Claude works in the folder you pick on the page
rem   Drag a project folder here: Claude works in that folder
rem   office.cmd C:\path\to\project [--port 8766 ...]
setlocal
set "VIEWER=%~dp0scripts\viewer.py"
if "%~1"=="" goto plain
if not exist "%~1\" goto plain
set "PROJECT=%~1"
shift
python "%VIEWER%" --cwd "%PROJECT%" %1 %2 %3 %4 %5 %6
goto done
:plain
python "%VIEWER%" %*
:done
rem keep the window open if Python is missing or the viewer failed, so the error can be read
if errorlevel 1 pause

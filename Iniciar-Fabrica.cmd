@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 goto :missing
where npm >nul 2>&1
if errorlevel 1 goto :missing
call npm run iniciar
set "FABRICA_EXIT=%errorlevel%"
if not "%FABRICA_EXIT%"=="0" pause
exit /b %FABRICA_EXIT%
:missing
echo Instale Node.js 24 LTS com npm e abra este arquivo novamente.
pause
exit /b 1

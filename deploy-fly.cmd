@echo off
setlocal DisableDelayedExpansion
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File "%~dp0scripts\deploy-fly.ps1"
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" (
    echo.
    echo If Windows blocked a downloaded script, first review scripts\deploy-fly.ps1.
    echo Only if you trust it, right-click that file and select Properties, Unblock, Apply.
    echo Microsoft guide  https://learn.microsoft.com/powershell/module/microsoft.powershell.utility/unblock-file
    echo If your organization manages script execution, follow its policy.
)
echo.
echo You can close this window. It will close automatically in 90 seconds.
"%SystemRoot%\System32\timeout.exe" /t 90 >nul 2>&1
exit /b %RESULT%

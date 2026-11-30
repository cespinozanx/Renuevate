@echo off
REM subir-version.bat -- un doble clic: sube a GitHub los commits locales y Vercel publica solo en 1-2 min.
cd /d "%~dp0"
echo ============================================
echo  Subiendo version a GitHub (Vercel publica solo)
echo ============================================
git status -sb
git push origin main
if errorlevel 1 goto :fail
echo.
echo Listo. Revisa en 2 minutos: https://renuevatehoy.vercel.app  (Ctrl+Shift+R)
pause
exit /b 0
:fail
echo.
echo No se pudo subir. Si pide iniciar sesion de GitHub, acepta la ventana y vuelve a dar doble clic.
pause
exit /b 1

@echo off
REM publicar-todo.bat (Fix 252) -- UN doble clic:
REM   1) actualiza el esquema de la base (Atlas) -- idempotente, no borra nada
REM   2) sube a GitHub los cambios pendientes; Vercel despliega solo y toma las variables nuevas
cd /d "%~dp0"
echo ============================================
echo  1/2  Actualizando esquema de la base (Atlas)
echo ============================================
call node db\collections.js
if errorlevel 1 goto :faildb
REM Fix 271: producto de prueba (solo visible con CLIP_ENV=test); idempotente, no toca otros productos
call node db\seed-products.js --only=TEST-01
if errorlevel 1 goto :faildb
echo.
echo ============================================
echo  2/2  Subiendo a GitHub (Vercel publica en 1-2 min)
echo ============================================
git push origin main
if errorlevel 1 goto :failpush
echo.
echo LISTO. En 2 minutos: https://renuevatehoy.vercel.app  (Ctrl+Shift+R)
echo Avisale a Claude para validar Julieta y la compra de prueba con Clip.
pause
exit /b 0
:faildb
echo.
echo Fallo el paso de base de datos (revisa .env / MONGODB_URI / internet). No se subio nada.
pause
exit /b 1
:failpush
echo.
echo La base quedo lista pero no se pudo subir a GitHub. Si pide iniciar sesion, acepta y vuelve a dar doble clic.
pause
exit /b 1

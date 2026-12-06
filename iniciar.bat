@echo off
title Economato - Pedidos
cd /d "%~dp0"

echo.
echo  ECONOMATO - Pedidos internos
echo  ----------------------------
echo  Arrancando en http://localhost:3000
echo  Para detener el servidor pulsa Ctrl+C.
echo.

start "" http://localhost:3000
node server.js

echo.
echo El servidor se ha detenido.
pause

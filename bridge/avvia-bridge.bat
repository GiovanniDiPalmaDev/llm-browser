@echo off
title LLM Browser - Bridge
cd /d "%~dp0"
if not exist node_modules (
  echo Installo le dipendenze...
  call npm install
)
echo.
echo Bridge in avvio. Lascia questa finestra aperta.
echo WebSocket estensione: ws://127.0.0.1:8787   API HTTP: http://127.0.0.1:8799
echo.
node bridge.js
pause

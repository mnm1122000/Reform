@echo off
title Reform (keep this window open)
cd /d "%~dp0"
start "" http://localhost:5177
node serve.mjs
pause

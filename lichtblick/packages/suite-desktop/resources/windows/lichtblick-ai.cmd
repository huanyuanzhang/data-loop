@echo off
setlocal

where node >nul 2>&1
if errorlevel 1 (
  echo lichtblick-ai requires Node.js 20 or newer on PATH. 1>&2
  exit /b 1
)

node "%~dp0lichtblick-ai.js" %*
exit /b %errorlevel%

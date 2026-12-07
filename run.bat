@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Starting GoLearn Studio on http://127.0.0.1:8080  (Ctrl+C to stop)
go run .
if errorlevel 1 (
    echo Failed to start GoLearn Studio. Make sure Go is installed.
    pause
)

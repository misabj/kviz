@echo off
rem Starts the quiz server in the background (used by the Windows logon task).
rem Output is appended to logs\server.log in the project folder.
cd /d "%~dp0.."
if not exist logs mkdir logs
echo ==== %date% %time% start ==== >> logs\server.log
call npm start >> logs\server.log 2>&1

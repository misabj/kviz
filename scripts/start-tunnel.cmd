@echo off
rem Starts the permanent Cloudflare tunnel (used by the Windows logon task).
rem The tunnel token is read from a file outside the project so it never ends up in git.
cd /d "%~dp0.."
if not exist logs mkdir logs
echo ==== %date% %time% start ==== >> logs\tunnel.log
"C:\Users\Milos\cloudflared\cloudflared.exe" tunnel --no-autoupdate run --token-file "C:\Users\Milos\cloudflared\token.txt" >> logs\tunnel.log 2>&1

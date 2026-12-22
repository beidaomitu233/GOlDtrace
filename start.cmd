@echo off
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Please install Node.js 22.13 or newer.
  pause
  exit /b 1
)
set PORT=4321
node -e "fetch('http://127.0.0.1:4321/').then(r=>r.text()).then(t=>process.exit(t.includes('GoldTrace')?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
  start "" http://127.0.0.1:4321
  exit /b
)
start "" /b node -e "let tries=0;async function openPage(){try{const r=await fetch('http://127.0.0.1:4321/'); if((await r.text()).includes('GoldTrace')) require('node:child_process').execFile('explorer.exe',['http://127.0.0.1:4321'])}catch{if(++tries<20)setTimeout(openPage,250)}}openPage()" 
node server.mjs
pause

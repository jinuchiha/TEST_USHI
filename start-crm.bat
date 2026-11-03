@echo off
title RecoVantage CRM - Starting...
cd /d "C:\Users\Uchiha\Desktop\CRM"

echo [1/4] Killing old processes...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000 " ^| findstr "LISTENING"') do taskkill /F /PID %%a 2>nul
taskkill /F /IM ngrok.exe 2>nul
timeout /t 1 /nobreak >nul

echo [2/4] Starting backend server...
start "" /min cmd /c "cd server && node dist/main"
timeout /t 4 /nobreak >nul

echo [3/4] Starting ngrok tunnel...
start "" /min cmd /c "ngrok http 3000 --log=stdout > ngrok.log 2>&1"
timeout /t 6 /nobreak >nul

echo [4/4] Reading tunnel URL and updating Vercel...
for /f "delims=" %%u in ('node -e "const h=require('http');h.get('http://localhost:4040/api/tunnels',r=>{let d='';r.on('data',c=>d+=c);r.on('end',()=>{const m=d.match(/\"public_url\":\"(https:[^\"]+ngrok[^\"]+)\"/);if(m)process.stdout.write(m[1]);})});"') do set TUNNEL_URL=%%u

if "%TUNNEL_URL%"=="" (
  echo ERROR: Could not get tunnel URL. Check ngrok is running.
  pause
  exit /b 1
)

echo Tunnel URL: %TUNNEL_URL%

:: Update Vercel env
call npx vercel env rm VITE_API_URL production --yes 2>nul
echo %TUNNEL_URL%| call npx vercel env add VITE_API_URL production --force

:: Update server .env CORS
node -e "const fs=require('fs');const f='server/.env';let c=fs.readFileSync(f,'utf8');c=c.replace(/CORS_ORIGIN=.*/,'CORS_ORIGIN=http://localhost:5173,%TUNNEL_URL%,https://recovantage-crm.vercel.app,https://recovantage-n3rnf4y6e-jinuchihas-projects.vercel.app');fs.writeFileSync(f,c);console.log('CORS updated');"

:: Restart server with new CORS
for /f "tokens=5" %%a in ('netstat -ano ^| findstr ":3000 " ^| findstr "LISTENING"') do taskkill /F /PID %%a 2>nul
timeout /t 1 /nobreak >nul
start "" /min cmd /c "cd server && node dist/main"
timeout /t 3 /nobreak >nul

:: Redeploy Vercel
echo Redeploying frontend...
call npx vercel --prod

echo.
echo ============================================
echo  RecoVantage CRM is LIVE
echo  Backend : http://localhost:3000
echo  Tunnel  : %TUNNEL_URL%
echo  Frontend: https://recovantage-crm.vercel.app
echo ============================================
pause

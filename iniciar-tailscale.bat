@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==================================================
echo   CatHub - Servidor com Integracao Tailscale
echo ==================================================
echo.

if not exist "server\dist\index.js" (
  echo Compilando aplicacao pela primeira vez...
  call npm run build
  if errorlevel 1 (
    echo Falha ao compilar o projeto. Verifique se o Node.js 22+ esta instalado.
    pause
    exit /b 1
  )
)

echo Iniciando CatHub no modo AUTHENTICATED (0.0.0.0:8787)...
echo Para configurar seu IP Tailscale, edite TAILSCALE_IP= no .env
echo ou informe em Configuracoes ^> Sincronizacao.
echo.

node scripts\start-tailscale.mjs
pause

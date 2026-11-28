@echo off
chcp 65001 >nul
cd /d "%~dp0"

echo ==================================================
echo   LM Study Hub - Execucao 100%% Local (SQLite)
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

echo Iniciando servidor local em http://127.0.0.1:8787 ...
echo Seus dados ficam salvos em: %~dp0data
echo Feche esta janela ou pressione Ctrl+C para encerrar.
echo.

start "" "http://127.0.0.1:8787"
node scripts\start-personal-local.mjs
pause

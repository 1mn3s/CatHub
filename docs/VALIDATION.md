# Validação no PowerShell

Currículo alpha.2: [manual, API e migração 002](CURRICULUM.md). O JSON de backup agora inclui currículo e vínculos, mantendo a importação de V1.

Na raiz do projeto, com Node.js 22.12+:

```powershell
node --version
npm --version
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm run typecheck
npm test
npm run build
npm audit
```

Antes de abrir o banco real com a nova versão, encerre `npm run dev` com Ctrl+C e outros processos do aplicativo. Copie o diretório de dados. O exemplo usa o `DATA_DIR=./data` padrão; ajuste se você configurou outro caminho:

```powershell
$hubDataPath = (Resolve-Path -LiteralPath .\data).Path
$hubBackupPath = Join-Path (Split-Path $hubDataPath -Parent) ('data-backup-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))
Copy-Item -LiteralPath $hubDataPath -Destination $hubBackupPath -Recurse -ErrorAction Stop
npm run db:migrate
```

Esse backup é uma cópia local com o aplicativo parado. Mantenha outra cópia em dispositivo seguro. Nunca envie dados e backups ao GitHub. Não execute `npm ci` enquanto o servidor estiver usando os binários nativos.

Para desenvolvimento, mantenha `PUBLIC_ORIGIN=http://localhost:5173` no `.env`:

```powershell
npm run dev
```

Em outro terminal:

```powershell
Invoke-RestMethod http://localhost:5173/api/health
Invoke-RestMethod http://localhost:5173/api/auth/status
```

Abra http://localhost:5173. Com sua conta, confira criar/editar/reabrir nota, subpágina, etiquetas, busca, imagem colada/enviada, tema e Markdown. Para ensaiar importação pelo navegador sem duplicar notas pessoais, use uma instância com `DATA_DIR` temporário e portas próprias ou uma cópia do projeto. O comando `npm test` já testa importação em diretório temporário.

Para produção local, pare o modo desenvolvimento, ajuste `PUBLIC_ORIGIN=http://localhost:8787`, execute `npm run build` e `npm start`. Acesse http://localhost:8787. Restaure a origem 5173 ao voltar ao Vite.

Para Docker futuro, configure a origem correspondente e execute `docker compose config` e `docker compose build`. A imagem não foi testada nesta entrega. Nenhuma implantação externa foi feita.

## Teste de navegador isolado

```powershell
npx playwright install chromium
npm run test:browser
```

O comando compila e inicia sua própria instância em porta livre, com conta fictícia e dados temporários. Não inicie outro servidor para esse teste. As capturas desktop/celular ficam em `artifacts/`. É possível usar um Chrome instalado conforme [CURRICULUM.md](CURRICULUM.md).

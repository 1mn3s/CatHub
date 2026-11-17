# Ambiente local — V2 alpha.2

No desenvolvimento (`NODE_ENV` diferente de `production`), uma origem configurada em loopback também aceita `localhost`, `127.0.0.1` e `[::1]`, no mesmo protocolo e na porta configurada ou na porta da API. Assim, o login funciona pelo Vite em `localhost:5173` ou `127.0.0.1:5173`, e pelo build servido na porta 8787. Outras portas e hosts continuam bloqueados. Em produção, `PUBLIC_ORIGIN` precisa corresponder exatamente ao endereço público de acesso.

Requisitos: Node.js 22.12 ou superior e npm. Validado neste computador com Node.js 24.18.1.

Na pasta do projeto, pelo PowerShell:

```powershell
npm ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
npm run dev
```

Abra http://localhost:5173 e crie sua conta. A senha precisa ter pelo menos 12 caracteres. Use esse endereço para corresponder ao `PUBLIC_ORIGIN` do `.env`.

A API usa http://127.0.0.1:8787. As portas 5173 e 8787 precisam estar livres. Encerre os dois serviços com Ctrl+C no terminal.

O arquivo `.env` já foi preparado neste computador. As notas e imagens ficam em `data/`; preserve essa pasta e faça backups. Nenhuma conta de teste foi criada.

## Verificações

```powershell
npm run typecheck
npm test
npm run build
npm audit
```

TypeScript, os 22 testes de conteúdo/API/migrações e o build passaram após os ajustes. A interface respondeu HTTP 200 e o proxy `/api` respondeu às consultas de saúde e de primeiro acesso com SQLite. O currículo foi validado em navegador desktop e celular com uma conta temporária; os testes de API incluem upload e restauração.

## Build local

Para executar sem Vite, altere `PUBLIC_ORIGIN` no `.env` para `http://localhost:8787`, execute `npm run build` e depois `npm start`. Abra http://localhost:8787. Para voltar ao desenvolvimento, restaure `PUBLIC_ORIGIN=http://localhost:5173`.

## Ajustes realizados

- Corrigida tipagem da validação de hierarquia na importação de backups.
- Atualizado o adaptador Hono para corrigir a vulnerabilidade apontada pelo npm.
- Gerado `package-lock.json` para instalações reproduzíveis.
- Substituído `tsx watch` pelo modo watch do Node para iniciar a API corretamente neste ambiente Windows.
- Fixada a porta do Vite para evitar divergência com a origem autorizada.
- Adicionado `.dockerignore` e alterado o Dockerfile para usar `npm ci`. A imagem Docker não foi testada neste computador.

## Base V2

Veja [arquitetura e plano](docs/ARCHITECTURE-V2.md), [backup antes da migração e comandos PowerShell](docs/VALIDATION.md) e [relatório de arquivos](docs/CHANGELOG-V2.md). `npm run db:migrate` aplica a baseline SQLite aditiva; a inicialização do servidor também executa migrações pendentes. Currículo e plano de ensino já estão implementados; veja [manual e API](docs/CURRICULUM.md). Exercícios avaliativos, correções e agenda de revisões ainda são futuros.

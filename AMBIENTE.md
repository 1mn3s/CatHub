# Ambiente local — 2.0.0-alpha.6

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

TypeScript, build, 41 testes de servidor e quatro testes de fila/contexto do frontend
foram aprovados nas revisões recentes. A verificação de navegador usa conta, banco
e servidor temporários, em 1440×1000 e 390×844, incluindo os módulos existentes e
a IA com um servidor Ollama simulado. Uma inferência real depende do ambiente
escolhido pelo operador e não foi validada nesta máquina.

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

`npm run db:migrate` e a inicialização do servidor aplicam as migrações pendentes
até a 007, preservando os dados existentes. Currículo, exercícios, avaliações,
revisões, dashboard, importador CSV e Fase 1 de IA estão implementados.
Consulte [backup antes da migração](docs/VALIDATION.md), [currículo](docs/CURRICULUM.md),
[IA opcional](docs/CATSTUDY-AI.md) e [correções recentes](docs/ESTABILIZACAO.md).

# Inicialização com banco das branches Chat/Knowledge

Correção de 25/11/2026 na branch `feat/study-planner-phase-1`.

O erro de inicialização no Node 24.18.1 era `Histórico de migrações incompatível com esta versão do aplicativo`. O workspace real já tinha migrações 1–15; o registro desta branch terminava em 7. O comando `npm start run dev` também estava incorreto: ele executava o script de produção com os argumentos literais `run dev`.

Foram recuperadas as definições originais das migrações 008–015 de `feature/knowledge-chat-sources-v1` (`99e6481`) e incluídas no registro da aplicação. As definições 001–007 foram comparadas entre as branches e são idênticas. As extensões preservadas são chat, perfis de modelos, revisões/lixeira de páginas, documentos de conhecimento, acesso, busca FTS, configurações MCP e fontes de mensagens. Recuperar o esquema não incorpora as interfaces ou serviços dessas branches.

O validador permanece estrito: versões, sequência e nomes divergentes ou desconhecidos continuam bloqueados. Nenhuma linha do histórico foi apagada, renomeada ou marcada como aplicada artificialmente. No workspace V15 existente não há migração pendente; instalações anteriores recebem as definições originais pelo executor transacional existente.

Antes da correção foi executado `npm run backup:local`, com resultado verificado em `data-backup-2026-11-25T03-21-20-000Z`. O diretório inclui SQLite, uploads e `.cathub`, com manifest e hashes. A verificação inicial do banco retornou `quick_check = ok`.

Validação: build do servidor, typecheck, 62 testes de servidor e cinco de frontend aprovados. Os roteiros `verify-personal-local.mjs` e `verify-planner.mjs` também passaram. O servidor foi iniciado com o banco real e Node 24.18.1; `/api/health` retornou HTTP 200. Um hash do conteúdo de todas as tabelas, incluindo o histórico de migrações, permaneceu idêntico antes/depois da inicialização. O processo de verificação foi encerrado após o teste para liberar a porta.

Para desenvolvimento, na raiz do projeto:

```powershell
npm run dev
```

Para executar o aplicativo compilado:

```powershell
npm run build
npm start
```

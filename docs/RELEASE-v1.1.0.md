# CatHub 1.1.0

Versão de 30 de novembro de 2026. A atualização usa SemVer minor porque consolida módulos novos compatíveis com os recursos anteriores.

## Recursos preservados e integrados

- Biblioteca, editor, salvamento automático, histórico, importações, exercícios, avaliações, flashcards, sessões e chat permanecem disponíveis.
- Central de plugins e módulo Estudos com abas para painel, planejamento e flashcards.
- Agenda somente leitura com feeds iCal, cache SQLite e filtros.
- Finanças pessoais com contas, cartões, lançamentos, transferências, parcelas, orçamentos e metas.
- Cofre com AES-256-GCM, exportação/restauração local e integração opcional ao Google Drive.
- Bloqueio local por senha opcional, pesquisa aprofundada no chat e preparação Android para distribuição direta/Google Play.

## Correções desta revisão

- Edições financeiras validam a propriedade da conta/categoria antes de gravar e impedem transferências para a própria conta.
- Datas inexistentes, meses inválidos, valores fora da precisão segura e parcelas de zero centavo são rejeitados sem alterar registros válidos.
- A agenda encerra a sincronização automática mesmo quando filtros mudam durante a requisição; respostas antigas não substituem resultados recentes.
- Testes de navegador acompanham os nomes atuais, a navegação de Estudos e a hierarquia de abas, mantendo verificações de persistência, isolamento e acessibilidade.

## Dados e atualização

As migrações 020 e 021 são aditivas. Não redefinem usuários, biblioteca nem conteúdo existente. Faça backup integral antes de atualizar; a restauração JSON/cofre adiciona registros e não substitui uma cópia completa da pasta de dados. O modo padrão local dispensa senha e restringe o acesso ao computador; a trava opcional e o modo explícito PERSONAL_PASSWORD continuam disponíveis.

Versão sincronizada em npm e seu lockfile, servidor, Tauri/Cargo e Android. O workflow do GitHub valida e gera os instaladores Windows, Linux e Android antes de publicar a release. OAuth real do Google Drive e publicação no Google Play dependem de credenciais configuradas e não são cobertos por testes locais com serviços simulados.

## Validação local

- `npm run typecheck`: aprovado.
- `npm test`: 132 testes aprovados (106 backend, 17 frontend e 9 de releases).
- `npm run test:browser`: build de produção e 12 verificações completas de navegador aprovadas, incluindo a regressão de sincronização e busca na agenda.
- `git diff --check`: sem erros de whitespace.

Os testes usam bancos temporários e provedores de IA simulados. Não alteram os dados pessoais da instalação.

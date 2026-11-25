# Study Planner: entrega da Fase 1

24/11/2026 · branch `feat/study-planner-phase-1`, a partir da biblioteca e do Hybrid aprovados. O [diagnóstico inicial](STUDY-PLANNER-AUDIT.md) documenta arquitetura, dependências, riscos e a proposta das cinco fases.

## O que mudou

O menu compartilhado passou a usar **Planejamento de estudos**. A home **Meu planejamento** oferece Kanban e lista sobre os mesmos registros, cabeçalho com busca, novo planejamento, filtros de status/prioridade, ordenação, seletor de visualização e configurações. Os indicadores são compactos e usam dados reais: planejamentos estudando/em revisão, concluídos, tarefas pendentes do acompanhamento e a meta semanal salva no Hybrid. Tarefas e meta ainda têm escopo geral do acompanhamento; não são atribuídas ficticiamente a um planejamento.

As raízes existentes aparecem como planejamentos, incluindo áreas criadas anteriormente. Nenhuma categoria foi criada por esta entrega. **Novo planejamento** exige apenas título e usa uma raiz compatível com a API atual (`area`). O diálogo recolhe a ordem opcional; mover continua mostrando os controles de destino/posição. A estrutura interna de seis níveis permanece nesta fase.

O Kanban começa em Planejado, Estudando, Em revisão, Em pausa e Concluído. É possível mover cartões entre colunas, ordenar antes de outro cartão, usar setas por teclado e alterar status pelo select. As setas e o arraste de ordenação ficam disponíveis na ordem manual. Busca e filtros não modificam os cartões. Configurações permitem renomear, reordenar e ocultar colunas; todas as colunas continuam acessíveis na lista e nos selects. Não são criados novos tipos de status acadêmico.

A lista permite ordenar por nome/atualização/ordem manual, filtrar e editar status/prioridade rapidamente. Mostra o tipo atual, domínio, estimativa e tempo realizado. O campo Prazo permanece sem valor porque agendamento será entregue na Fase 4. Não há datas fictícias ou prazo editável nesta etapa.

Os cartões abrem o editor e os conteúdos existentes. Objetivo, prioridade, dificuldade e estimativa ficam em opções recolhidas; em tópicos, as opções de domínio permanecem abertas para preservar o fluxo existente. Aulas mantêm o Tiptap e os vínculos às notas. Guardas de salvamento, edição durante gravação e aviso de fechamento continuam funcionando.

A área principal não tem mais o limite de 1200px/centralização do conteúdo curricular. O CSS novo é restrito a `.curr-shell` e aos componentes do planner. Lista e Kanban possuem rolagem horizontal própria quando necessária; a interface principal permanece sem overflow. Foram preservados os temas, verde e mascote Unicode original. Não há nova dependência, CDN, recurso de IA ou alteração da biblioteca/Hybrid.

As ferramentas antigas de exercícios, avaliações/revisões e importação continuam acessíveis pelas abas existentes, agora montadas sob demanda. Sua transferência principal ao Hybrid pertence à Fase 3, sem duplicar módulos nesta fase.

## Status, domínio e horas

O status do Kanban é organização pessoal e **não atribui domínio** aos tópicos. Um planejamento pode estar concluído e conter tópicos não dominados. O domínio exibido conserva o cálculo da API: tópicos dominados dividido pelo total de tópicos descendentes. A execução detalhada de tarefas por planejamento será uma métrica separada na Fase 3; não foi inferida a partir do domínio.

A estimativa agrega os valores mais específicos por ramo: quando um ramo tem estimativas nos filhos, usa a soma delas; caso contrário usa a estimativa do pai. Pais e descendentes não são somados novamente. O tempo realizado soma uma vez cada ID de sessão arquivada do serviço local cuja disciplina pertença à subárvore do planejamento. Sessões sem disciplina ou vinculadas a outra raiz não entram. Registros antigos de horas no SQLite e sessões ainda abertas não são misturados a esse total; continuam disponíveis no acompanhamento. Estudar mais horas não altera conhecimento automaticamente.

## Persistência, integridade e backup

A API autenticada nova é `GET/PATCH /api/workspace/planner`. Ela utiliza o `WorkspaceStore`/`FileWorkspace` existente e grava:

```text
DATA_DIR/.cathub/users/<sha256-do-usuário>/planning/presentation.json
```

Contrato de apresentação versão 1:

```json
{
  "version": 1,
  "revision": 1,
  "columns": [
    { "id": "planned", "title": "Planejado", "visible": true },
    { "id": "studying", "title": "Estudando", "visible": true },
    { "id": "review", "title": "Em revisão", "visible": true },
    { "id": "paused", "title": "Em pausa", "visible": true },
    { "id": "completed", "title": "Concluído", "visible": true }
  ],
  "cards": { "uuid-existente": { "status": "studying", "order": 0 } }
}
```

`PATCH` aceita `{revision, action:"move", id, status, beforeId?}` ou `{revision, action:"columns", columns}`. O servidor verifica propriedade e existência das raízes, valores/limites de esquema, destino do cartão e revisão. Pelo menos uma coluna deve ficar visível. Conflitos retornam 409 e o cliente recarrega a apresentação antes de nova tentativa. IDs excluídos são retirados da apresentação na próxima gravação; nunca fazem reaparecer o item.

O arquivo guarda somente apresentação, sem cópia de aulas ou notas. Escritas usam o lock compartilhado, temporário, fsync, backup `.bak` e substituição atômica existentes. Arquivo inválido é preservado e gera erro explícito. A preferência lista/Kanban usa `cathub.planner.view.v1` no localStorage do navegador. Títulos, prioridade e hierarquia continuam na persistência curricular atual.

A exportação `/api/workspace/backup` passou a incluir `planning/presentation.json`; `npm run backup:local` já copia toda a pasta `.cathub` com hashes. O backup JSON legado `/api/backup` preserva documentos/currículo e tags antigas, mas não é backup da apresentação nova. Para restauração integral, use o backup local com aplicativo parado, conforme [o manual do armazenamento local](LIBRARY-LEARNING-2.md).

Não houve migração, nova tabela, alteração de esquema, cópia destrutiva ou remoção de dados. Desfazer esta interface e seu arquivo de apresentação não exige reverter dados curriculares. A migração reversível/idempotente com relatório por registro pertence à Fase 2.

## Validação

- `npm run typecheck` e `npm run build` aprovados; o aviso de chunks grandes das extensões de diagramas continua existente.
- `npm test`: 61 testes de servidor e cinco do frontend aprovados. O teste novo de apresentação cobre status, ordem, colunas, esquema, isolamento por usuário, backup, arquivo corrompido e revisão concorrente. O teste de métricas cobre estimativas sem duplicação, sessões com ID repetido e independência do domínio.
- `node scripts/verify-planner.mjs`: aprovado em dados temporários; cria planejamento por título, arrasta entre colunas, reordena com Enter, edita prioridade, filtra conteúdo descendente, renomeia/reordena colunas e verifica persistência após recarga, vínculos/notas/Tiptap/tags/backups e ausência de contagem ao abrir.
- `node scripts/verify-curriculum.mjs`: regressões de biblioteca, salvamento de aula, tratamento de falha, duplicação/movimentação, importação CSV, exercícios, avaliações, revisão, temas e navegação aprovadas. Somente os nomes dos controles da interface foram atualizados no roteiro.
- `npm run test:browser` inclui os oito roteiros, com a regressão dos módulos anteriores e o novo planner.
- Os sete testes de armazenamento local/calendário/apresentação também passaram no Ubuntu via WSL com Node Linux 24.11.1: `node --test server/dist/local-workspace.test.js server/dist/planning.test.js`. A UI foi executada no Chromium do Windows; não se afirma teste de interface nativa Linux.
- O roteiro novo bloqueia requisições externas e verifica IA OFF, sem sessão de estudo aberta automaticamente. O modo offline aqui mantém o backend local funcionando; não é PWA independente de servidor.
- Capturas revisadas em claro/escuro, 390×844, 1366×768, 1920×1080, 2560×1440 e 3840×2160; overflow principal verificado automaticamente. Os controles nativos de select, botões de ordem, diálogos e links fornecem alternativas ao arraste.

Evidências em `artifacts/` (ignoradas no Git): `planner-typecheck.log`, `planner-tests.log`, `planner-build.log`, `planner-regression.log`, `planner-browser.log`, `planner-full-browser.log`, `planner-linux-tests.log`, `planner-list-1920-light.png` e `planner-board-*.png`.

## Próxima fase e limites

Esta entrega conclui a Fase 1 de interface. Níveis opcionais, onze tipos, templates, conversão dos dados com relatório, vínculos em todos os níveis, execução de tarefas por planejamento, início integrado de estudo, roadmap, calendário, timeline, metas avançadas e flashcards não foram implementados simultaneamente. O plano e os riscos dessas etapas estão no diagnóstico.

As cinco colunas têm identidades estáveis; personalização muda nomes, visibilidade e ordem, sem permitir novos estados arbitrários nesta fase. As raízes atuais continuam sendo áreas no contrato legado. Alterações de prioridade usam a API curricular existente e seu contrato atual; a revisão otimista nova protege a apresentação, não substitui o contrato de concorrência do currículo. Não há sincronização entre máquinas nem migração automática do SQLite.

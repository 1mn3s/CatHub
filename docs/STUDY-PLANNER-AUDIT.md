# Planejamento de estudos: diagnóstico e plano incremental

Auditoria de 24/11/2026. Branch específica: `feat/study-planner-phase-1`, baseada em `448a968` de `feat/local-first-workspace`. Foi executado `git fetch origin --prune` antes da escolha da base. A branch local contém o Editor Full Workspace, Knowledge Workspace e CatHub Hybrid aprovados, ainda ausentes da main (`a8311f8`). A branch remota `feat/native-desktop` é uma linha independente; não foi incorporada automaticamente. Nenhum merge ou push foi realizado.

## 1. Arquitetura existente

`CurriculumWorkspace.tsx` coordena navegação, árvore, filtros, formulários, editor e as telas de exercícios, avaliações e importação. `CurriculumEditor.tsx` mantém rascunho, revisão de edição, guarda de navegação e Tiptap das aulas. `ItemDialog.tsx` cria/move itens conforme o próximo nível. `types.ts` define seis tipos e o status de domínio exclusivo dos tópicos. `curriculum.css` divide estilos com regras globais em styles/clean/tokens.

A API Hono separa rotas, serviço, validação, repositório e backup em `server/src/modules/curriculum/`. A migração 002 criou itens, extensões de aulas/tópicos, vínculos e tags. CHECKs e triggers do SQLite exigem a hierarquia Área → Disciplina → Curso/trilha → Módulo → Aula → Tópico/atividade. Alterar somente o select do frontend não flexibiliza esse contrato.

O serviço `allItems` agrega domínio contando tópicos descendentes uma vez por ancestral. `CurriculumEditor` salva antes de navegar e protege alterações recebidas durante uma gravação. Documentos continuam no módulo library. Novos dados do acompanhamento usam `WorkspaceStore`/`FileWorkspace`, JSON/JSONL por usuário dentro de DATA_DIR, escrita atômica, revisões e lock entre processos.

## 2. Problemas identificados

- Home orientada a áreas fixas, com duas grades repetindo áreas e disciplinas; ausência de lista e Kanban.
- Fluxo de criação expõe nível/posição e força atravessar todos os níveis para chegar a tópicos.
- Metadados secundários ocupam a mesma prioridade visual do título; editor/formulários e largura seguem estilos antigos com limitação de conteúdo.
- “Dominado” é um status de conhecimento, não conclusão de planejamento. Usá-lo como “Concluído” no Kanban alteraria o significado de exercícios/revisões.
- Avaliações/exercícios são montados na home curricular mesmo quando suas abas não estão abertas. A mudança de responsabilidade exige navegação explícita e carregamento sob demanda.
- Tags já foram retiradas do formulário curricular na evolução anterior, mas continuam nos contratos, importações e backups. Essa preservação é necessária.

## 3. Dependências entre módulos

| Origem | Dependência preservada |
| --- | --- |
| Biblioteca | `curriculum_lesson_notes` relaciona aula a páginas por ID e verifica proprietário; renomear/mover nota não quebra vínculo; excluir currículo não exclui a nota |
| Editor | Conteúdo Tiptap próprio da aula em `curriculum_lessons`, distinto da nota vinculada; sanitização e upload existentes |
| Exercícios | Contextos disciplina/curso/aula e tópicos associados; revisões, tentativas, respostas e correções preservadas |
| Avaliações | Contextos disciplina/curso/módulo e escopo descendente; snapshots de questões, tentativas e resultados independentes do título |
| Domínio/revisões | Evidências e overrides por ID de tópico; reagendamento e intervalos D+1/7/30/90; horas não comprovam domínio |
| Importação CSV | IDs externos mapeiam para UUIDs internos; constrói a hierarquia atual, protege alterações locais e mantém proveniência |
| Hybrid | Consulta currículo/avaliações e lê tempo real em arquivos; disciplina da sessão referencia ID existente |
| Backups | Backup JSON legado preserva SQLite/tags; backup local integral inclui SQLite, uploads e `.cathub` |

Foram inspecionados os diretórios curriculum, assessment, exercises, dashboard, curriculum-import e os manuais CURRICULUM, ASSESSMENTS, EXERCISES, DASHBOARD e CURRICULUM-IMPORT. As restrições foram confrontadas com serviço/repositório, validação e migrações.

## 4. Funcionalidades preservadas

Árvore e IDs, seis tipos atuais, conteúdo das aulas, notas vinculadas, criação/movimentação/duplicação/exclusão, busca e filtros, prioridade/dificuldade/estimativas, domínio automático/manual, exercícios e avaliações com histórico/snapshots, revisão espaçada, importação/exportação CSV e backups. Biblioteca e Hybrid mantêm seus layouts e o mascote original. IA permanece opcional/OFF, sem painel permanente. Nenhum dado existente é migrado ou apagado na Fase 1.

## 5. Arquivos previstos para a Fase 1

- `web/src/components/AppSidebar.tsx`, `App.tsx` e referências de navegação: nomenclatura.
- `CurriculumWorkspace.tsx`: nova home, navegação e carregamento das ferramentas existentes sob demanda.
- `CurriculumEditor.tsx`, `ItemDialog.tsx`, `curriculum.css`: campos opcionais recolhidos e largura/legibilidade.
- Novos `StudyPlanner.tsx`, `planner.ts`, `planner.css`: lista/Kanban derivados dos mesmos itens e metadados visuais.
- Serviço/contratos de apresentação em `server/src/modules/local-workspace/`, rota autenticada e backup do arquivo novo.
- Testes de apresentação, roteiro de navegador, documentação e scripts de validação.

## 6. Proposta de modelo de dados

**Fase 1:** itens curriculares existentes são a fonte de títulos, hierarquia, estimativas e domínio. As raízes aparecem como planejamentos. Um arquivo versionado `planning/presentation.json` guarda ordem/status de cartões e configuração das cinco colunas, com revisão otimista, separado do domínio acadêmico. “Concluído” nesse arquivo não muda `curriculum_topics.status`. Criar um planejamento exige só título e cria uma raiz compatível (`area`) na API atual. A interface informa esse limite; não anuncia níveis opcionais antes da migração.

**Fase 2 proposta, ainda não implementada:** `PlanningNode {schemaVersion,id,revision,parentId,type,title,description?,priority?,estimateMinutes?,source?}`, com tipos objetivo/área/disciplina/curso/trilha/módulo/aula/tópico/tarefa/projeto/certificação. Referências de documentos/exercícios/avaliações ficam em relações por IDs, não caminhos. Status de execução, evidências de domínio e sessões são entidades distintas. Regras de compatibilidade versionadas permitem pular níveis; rejeitam ciclos, pais inexistentes e propriedade cruzada. Relações de pré-requisito são outro grafo, validado separadamente da árvore.

Tarefas atômicas compõem execução; pais são agregadores e não entram novamente no denominador. Estimativas mais específicas substituem a estimativa do pai no mesmo ramo; tempo realizado soma cada sessão uma vez. Domínio continua derivado das evidências/overrides de tópicos. Esses contratos deverão ter testes antes de a hierarquia ser alterada.

## 7. Riscos e estratégia de migração

CHECKs/triggers e FKs atuais impedem trocar tipos sem uma estratégia explícita. Contextos de exercícios/avaliações, extensão Tiptap, vínculos de notas, aliases de importação e evidências de domínio precisam atravessar a migração mantendo UUIDs. Reexecutar um import não pode criar duplicatas. Relações removidas por cascata são risco de perda de histórico.

A Fase 2 deve começar com exportação/snapshot verificável, conversor em dry-run, validação de referências e relatório por registro original/convertido/pendente/erro. A troca de leitura só ocorre após comparação de conteúdo, contagens e relacionamentos; rollback restaura o snapshot e os adapters, sem excluir o SQLite. Essa migração não é executada nesta entrega.

## 8. Plano incremental

1. **Fase 1, esta entrega:** nomenclatura, home Study Planner, criação com título, lista/Kanban, filtros, ordenação, status de execução independente, preferências/colunas, campos avançados recolhidos, navegação e layout responsivo. Validar domínio e autosave existentes, arquivos e regressões.
2. **Fase 2:** modelo flexível, regras documentadas/testadas, templates editáveis e migração reversível/idempotente com relatório. Não liberar tipos incompatíveis antes disso.
3. **Fase 3:** vínculos em todos os conteúdos, criação de nota na biblioteca, “Começar a estudar” reutilizando o serviço único de tempo; experiência principal de exercícios/avaliações no Hybrid; separar execução/domínio/horas.
4. **Fase 4:** roadmap com pré-requisitos, calendário/reagendamento, timeline e metas temporais a partir de dados reais.
5. **Fase 5:** conversão validada dos dados legados para arquivos, recuperação/exportação/importação e validação completa Windows/Linux.

React/TypeScript, CSS Grid/Flex, Lucide e Tiptap existentes bastam para a Fase 1, sem nova biblioteca de UI. Drag and drop nativo tem alternativas por select/setas e teclado. dnd-kit, React Flow, FullCalendar e ECharts só serão avaliados na fase de seu uso, com licença/tamanho/acessibilidade/offline medidos na versão escolhida; não são dependências desta fase. Tauri/Rust é um projeto desktop separado, não requisito da home web.

Cada etapa deve passar por typecheck, build, testes de domínio/integração e navegador antes dos commits de entrega. O escopo atual termina na Fase 1; não há implementação simultânea das cinco fases.

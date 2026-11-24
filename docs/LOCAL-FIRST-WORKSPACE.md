# CatHub — auditoria e evolução local-first

Atualização posterior da interface: [Editor Full Workspace](EDITOR-FULL-WORKSPACE.md) registra a entrega de abas, modos de visualização e expansão inicial do Tiptap. O diagnóstico e o checklist abaixo preservam o estado da primeira etapa; persistência nativa e migração continuam pendentes.

Auditoria de 24/11/2026, antes das alterações de código. Escopo desta entrega: iniciar a Fase 1, sem antecipar a migração ou remover SQLite. Branch: `feat/local-first-workspace`. Não fazer merge automático.

## Estado inspecionado

- `main`: `a8311f8cfcd1c1aec2682a028cc4b1ccff0e33b3`, árvore de trabalho limpa.
- `origin/feat/native-desktop`: `58220c7169734fecad1ddf075aa3c48c378e9579`, referências atualizadas por fetch. Acrescenta somente cinco arquivos (157 linhas): Cargo, build, main Rust, configuração Tauri e documentação desktop. Não há implementação de armazenamento nativo.
- React 19, TypeScript, Vite 7, lucide; editor Tiptap 3/ProseMirror com StarterKit, imagem, link e placeholder. Backend Hono/Node 22, better-sqlite3 e dotenv. Sem SDK de IA obrigatório: integração Ollama implementada por HTTP.
- `web/src/App.tsx` coordena biblioteca, sessão, busca, autosave, detalhes, exportação e importação. `PageTree` fornece hierarquia expansível; `CurriculumWorkspace` mantém plano, exercícios e avaliações. `Dashboard` fornece agregados. `AsyncFeature` e `EditorPane` já permitem carregamento sob demanda.
- `server/src/app.ts` compõe rotas; `modules/` contém auth, library, uploads, backup, curriculum, curriculum-import, exercises, assessment, dashboard e ai. Repositórios e vários serviços especializados usam SQL diretamente. `persistence/connection.ts` abre uma conexão global e executa migrações 001–007.
- Autenticação local existente: modo `PERSONAL_LOCAL` dispensa login, restringe loopback e mantém proprietário. O modo autenticado continua disponível; não exige serviço externo.
- `data/` contém SQLite e uploads; não foi necessário ler documentos privados ou exibir credenciais. Logs e backups históricos não são fonte de verdade para a validação atual.

## Dependências do banco

Inventário do esquema nas migrações, incluindo tabelas auxiliares:

| Domínio | Tabelas |
| --- | --- |
| Controle e conta | schema_migrations, users, sessions |
| Biblioteca | pages (conteúdo JSON, texto derivado, parent_id, tags_json, datas), uploads |
| Plano | curriculum_items, curriculum_lessons, curriculum_topics, curriculum_tags, curriculum_item_tags, curriculum_lesson_notes, curriculum_initialization |
| Exercícios | exercises, exercise_revisions, exercise_attempts, exercise_corrections |
| Avaliações e revisão | assessments, assessment_runs, assessment_items, assessment_grades, review_settings, review_plans, review_events, topic_overrides |
| Produtividade | study_sessions, monthly_goals, learning_records |
| Importação | curriculum_import_sources, curriculum_import_nodes |
| IA | ai_settings, ai_history |

CRUD, pesquisa, hierarquia, progresso, estatísticas, tentativas, avaliações, importação e backups dependem desse esquema. Retirar o driver agora quebraria a aplicação. Backup JSON atual remapeia IDs e adiciona registros; não serve como migração idempotente nem rollback integral.

## Etiquetas e IA

Etiquetas visíveis em `App.tsx` (filtro, estatística, chips, edição), `CurriculumWorkspace.tsx` (filtro), `CurriculumEditor.tsx` (edição), `curriculum-import/Importer.tsx` (prévia), `exercises/Exercises.tsx` (edição) e `assessment/Learning.tsx` (filtro). Contratos legados em `types.ts`, conversores e validações/repositórios/backup no servidor devem preservar os valores históricos durante a Fase 1. Retirar os controles não deve enviar arrays vazios nem apagar tags existentes. Estilos de etiquetas podem ser removidos quando não houver consumidores. O sufixo `nome:tag` de modelos Ollama identifica versões do modelo e não é etiqueta de documentos.

IA em `features/ai/{AIContext,AIPanel,ModelManager,ModelManagerLauncher,contextBudget}`; exposição permanente em `SidebarTools` e `EditorPaneImpl`. Backend em `modules/ai/`, migração 007 e rotas de configurações, catálogo, runtime, download, chat e cancelamento. O padrão já é OFF; configuração local e consentimento são verificados no servidor. O provider não consulta runtime na montagem. Manter isso e remover convites permanentes; configurar pela janela de configurações, ações de seleção somente após ativação e consentimento. Preferências existentes não devem ser apagadas.

## Editor e CSS

`EditorPane.tsx` carrega `EditorPaneImpl.tsx` sob demanda. Documento Tiptap JSON sanitizado por `server/src/content.ts`; Markdown é exportação, não persistência canônica. Toolbar, texto, ajuda e ações de IA compartilham `.editor-wrap`.

Há borda superior no wrapper, inferior na toolbar e nas ações de IA; os metadados de aulas ficam em contêiner com borda e fundo. O título força outline zero com `!important` em styles.css, mas clean.css o sobrescreve e também adiciona `.tiptap-body:focus-visible` com outline no corpo inteiro. Esse último seletor explica o retângulo ao editar. A correção retira a borda superior e substitui o outline do corpo por indicador lateral de foco; preserva a separação discreta da toolbar e o foco acessível do título. Validar estilos computados e screenshots em notas e aulas, claro/escuro e mobile.

Limitações: H1/H2 na toolbar, código básico, imagens via upload HTTP, sem tabelas/matemática/diagramas/blocos avançados. O sanitizador aceita somente esquema conhecido: adicionar extensões apenas no cliente pode descartar conteúdo. Conversão atual para Markdown não garante round-trip de formatos futuros.

## Desktop

O Rust da branch desktop inicia `node server/dist/index.js`, escolhe porta loopback, aguarda healthcheck e abre WebviewUrl::External. Usa caminho de checkout embutido em compilação e Node do PATH. `bundle.active=false`; nenhuma capability declarada, nenhum comando de arquivos, watcher ou empacotamento autônomo. É prova de janela desktop, não instalador independente. Não incorporar esse protótipo à branch como se satisfizesse o produto final.

## Arquitetura recomendada (a implementar nas fases seguintes)

React → serviços de workspace → contrato de armazenamento → adaptador Tauri IPC → Rust → diretório autorizado. Adaptador HTTP legado durante a transição; adaptador web separado, com permissões explícitas do navegador. Os componentes não devem construir caminhos nativos ou chamar comandos genéricos de shell.

Contrato deverá cobrir abrir workspace, listar árvore, ler/gravar com revisão esperada, criar/mover, lixeira/restauração, versões, anexos, busca e eventos externos. Erros tipados: conflito, permissão, documento ausente, formato desconhecido, workspace ocupado. IDs estáveis separados do caminho; nomes legíveis, caminhos relativos normalizados, verificação canônica e recusa de escapes por symlinks/junctions. Bloqueio por workspace e revisão/hash previnem escritores concorrentes.

Estrutura proposta: `.cathub/{settings,workspace,index,session}.json`, `Documents/**/*.md`, `Assets/`, `Templates/`, `Exercises/`, `Flashcards/`, `Backups/`, `Trash/`. Markdown legível é fonte documental; metadados e estruturas complexas em JSON versionado. Índices derivados reconstruíveis. Escrita em temporário no mesmo volume, flush, substituição atômica específica da plataforma e recuperação após interrupção; validar Windows e Linux separadamente.

Formato avançado proposto para POC: fenced block `cathub-block` contendo JSON `{formatVersion,id,type,props,content,state}`. Preservar integralmente blocos desconhecidos e texto original; renderização alternativa legível e exportação dos anexos. Nenhum script executável. Aprovar o formato somente após testes Markdown → editor → Markdown com corpus legado e edições externas. O Markdown atual não deve substituir silenciosamente JSON rico existente.

Migração separada e somente leitura: snapshot SQLite consistente + uploads + manifesto SHA-256; inventário por tabela/ID e relacionamentos; converter para diretório novo de staging; mapear todas as entidades/datas/anexos; arquivar etiquetas legadas; relatório de contagens, hashes e referências; só publicar workspace validado. Reexecução reconhece fonte/ID/hash; conflitos explícitos, sem duplicação ou sobrescrita. Rollback reabre o original intacto. Manter ferramenta SQLite legada isolada até validar todos os domínios.

## Comparação inicial de editores

| Opção | Serialização/extensão e offline | Licença e custo de integração | Decisão |
| --- | --- | --- | --- |
| Tiptap/ProseMirror | JSON com schema e extensões; assets locais | Núcleo MIT, conferir licença de cada extensão; já integrado | Preservar; POC incremental antes de trocar serialização |
| Lexical | Estado JSON e plugins; empacotável localmente | MIT; exige adaptação de toolbar/schema e migração | Alternativa se a POC mostrar impedimento real |
| CKEditor 5 | Modelo próprio e conversores, builds locais | GPL/comercial; revisar compatibilidade e recursos premium | Maior custo de troca e revisão de licença |
| BlockNote | Modelo de blocos sobre Tiptap; import/export | Conferir núcleo MPL-2.0 e módulos comerciais por versão | Boa referência de UX; migração desnecessária agora |
| CodeMirror 6 | Texto, linguagens e extensões modulares | MIT; integrar sob demanda e empacotar linguagens | Candidato para edição de código e Markdown, não substituto do rich text |
| Monaco | Texto, workers e serviços de linguagem | MIT; maior integração de workers/assets | Reservar para demanda de IDE que justifique o custo |

Desempenho comparativo ainda não medido; validar documentos longos e milhares de itens na POC. Nenhuma nova biblioteca nesta Fase 1.

Fontes oficiais consultadas: [Tiptap persistência](https://tiptap.dev/docs/editor/core-concepts/persistence), [Tauri segurança](https://v2.tauri.app/security/), [Lexical](https://lexical.dev/), [CKEditor licenciamento](https://ckeditor.com/legal/ckeditor-licensing-options/), [BlockNote](https://www.blocknotejs.org/docs/getting-started), [Monaco](https://github.com/microsoft/monaco-editor). O acesso a codemirror.net retornou 403; confirmar documentação/licença da versão escolhida na POC.

## Riscos e plano incremental

1. Fase 1: remover controles de etiquetas sem alterar dados; IA discreta; editor integrado; navegação e painéis redimensionáveis/ocultáveis. Testar cada conjunto e registrar commits pequenos.
2. Fase 2: definir contratos e fixtures, adaptadores e persistência nativa; implementar migração com reconciliação, backup e rollback. Não remover SQL antes da validação completa.
3. Fase 3: POC de round-trip Tiptap/Markdown, código, tabelas, KaTeX/Mermaid e anexos; atualizar sanitizador, formato e testes junto com UI.
4. Fase 4: registro de blocos versionados, calculadoras e demais recursos isolados; proibir acesso irrestrito ao sistema.
5. Fase 5: substituir bootstrap Node por assets locais/IPC restrito, instaladores e validação em máquinas Windows/Linux sem Node/Ollama/internet.

Riscos principais: perda de marks/blocos na conversão; IDs remapeados pelo importador atual; referências de imagens por URL HTTP; inconsistência entre snapshot e uploads; junctions/path traversal; rename atômico diferente entre plataformas; conflitos externos; exposição de IPC a conteúdo remoto; desempenho da busca em memória; atalhos reservados e regressões mobile. Ainda não há evidência de funcionamento desktop independente, recuperação após falha de escrita nem migração para arquivos.

## Baseline e backup

- `npm run typecheck`: passou antes das alterações.
- `npm test`: 52 testes servidor + 4 testes web, todos passaram.
- Backup validado por `npm run backup:local`: `data-backup-2026-11-24T21-56-18-965Z`, um upload, manifesto com SHA-256 e integridade SQLite/foreign keys. Banco original preservado. Snapshot SQLite consistente; a ferramenta também verifica estabilidade dos uploads durante cópia. Pausar escrita é necessário para snapshot conjunto rigoroso de banco/anexos.
- Build e testes de navegador serão registrados durante a Fase 1. Não reutilizar logs antigos como prova.

## Arquivos previstos

Fase 1: `App.tsx`, `components/{AppSidebar,SidebarTools}.tsx`, `features/curriculum/{CurriculumWorkspace,CurriculumEditor}.tsx`, `features/curriculum-import/Importer.tsx`, `EditorPaneImpl.tsx`, CSS e verificações de navegador. Criar componente compartilhado de redimensionamento se necessário. Fases futuras: `api.ts`/tipos, serviços de workspace e adaptadores; `src-tauri/`; migrador separado; `content.ts`, sanitizadores e serialização dos blocos. Não remover repositórios nem migrações históricos nesta entrega.

## Progresso — Fase 1 iniciada

- [x] Auditoria das duas branches, baseline, branch exclusiva e backup verificado antes de editar código.
- [x] Controles de etiquetas removidos de biblioteca, currículo, exercícios, avaliações e prévia de importação; propriedades históricas permanecem no banco/backup. Edição de notas e aulas verificada sem apagar etiquetas antigas.
- [x] Launcher permanente de IA removido do menu e convite removido do editor. Configurações → Abrir assistente opcional; configuração fecha antes de abrir assistente. Ações de seleção só aparecem com modo local e consentimento, após selecionar texto. OFF continua padrão do servidor e não depende de Ollama instalado.
- [x] Borda superior do editor retirada; outline retangular substituído por marcador lateral de foco. Título e toolbar continuam com foco acessível.
- [x] Filtro de favoritos substitui etiquetas; mostra também descendentes fixados. Recentes, pesquisa e hierarquia preservados.
- [x] `PanelResize.tsx` compartilhado: explorador 220–420 px e detalhes 240–400 px, arraste com pointer capture, setas/Home/End, valores ARIA e preferência de largura local. Recolhimento do explorador mantém ícones de navegação com nomes acessíveis e tooltips. Ctrl+P/Ctrl+K revela o explorador e foca busca. Mobile mantém drawers existentes e oculta separadores.
- [x] Painel direito fechado por padrão, aberto explicitamente pelo usuário.
- [ ] Barra de atividades completa com acesso direto a todas as áreas, abas, splits e paleta de comandos. Esta entrega melhora incrementalmente a navegação existente; não conclui toda a experiência proposta.
- [ ] Persistência nativa, migração, versões, lixeira e watchers (Fase 2).

Nenhuma dependência adicionada/removida. Tiptap, fila de salvamento e módulos existentes reutilizados. Não houve merge nem push automático. O banco original e anexos permanecem intactos.

### Evidências executadas nesta entrega

| Comando | Resultado |
| --- | --- |
| `npm run typecheck` | Passou para web e servidor |
| `npm test` | 52 testes servidor + 4 web passaram; contratos, migrações, isolamento, origem, conteúdo, backup e consentimento |
| `npm run test:browser` | Passou; inclui build e os quatro scripts abaixo |
| `verify-curriculum.mjs` | Biblioteca/autosave com erro e recuperação, exportação, currículo, aulas, exercícios, avaliações, IA com fixture local, mobile e temas; atualizado para acesso via configurações e ausência de etiquetas; etiquetas antigas de aula preservadas |
| `verify-personal-local.mjs` | Perfil V6 preservado, sem login/cookie, layout desktop/mobile e IA OFF |
| `verify-model-manager.mjs` | Consentimento, zero chamadas em OFF, detecção, download simulado, cancelamento, retry, exclusão e foco de dialogs |
| `verify-local-workspace.mjs` | Nota com etiquetas legadas salva/reaberta, zero requisições IA na utilização comum, foco sem retângulo, resize por mouse/teclado e persistência da largura, recolher/reabrir com Ctrl+P, favoritos, detalhes; 1440/390 px e claro/escuro |

Verificação de workspace bloqueia requisições fora da origem loopback e confirma que nenhuma foi tentada. Isso comprova esses fluxos web sem serviços externos, não um instalador offline. Screenshots em `artifacts/local-workspace-{1440,390}-{light,dark}.png`, além das capturas existentes de currículo/editor, gerados sobre dados temporários. Inspeção visual de nota desktop/mobile e tema escuro realizada.

Ambiente testado: Windows, Node e Chromium/Playwright, backend temporário separado dos dados pessoais. Linux, instaladores Tauri, falha física durante escrita, milhares de documentos e round-trip de blocos avançados não foram validados. As falhas intermediárias de seletores antigos (launcher de IA, etiquetas e detalhes abertos) foram corrigidas nos scripts; a execução final completa passou. As fases seguintes permanecem pendentes.

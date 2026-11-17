# CatStudy V3 — entrega da refatoração

Data: 17/11/2026. Branch: `refactor/catstudy-lean-dashboard-v3`.
[PR #1](https://github.com/1mn3s/Catstudy/pull/1), mesma linha de trabalho,
sem PR duplicado e sem merge automático. V3 identifica esta etapa;
a versão dos pacotes permanece `2.0.0-alpha.6`.

## Escopo entregue

O usuário navega pela Biblioteca, Plano e Painel no mesmo shell, com laterais
independentes, preservando editor, dados e fluxos educacionais. Esta etapa não
adiciona funcionalidades de IA. A evolução está no
[roadmap do segundo cérebro](ROADMAP-SEGUNDO-CEREBRO.md).

- `WorkspaceLayout.tsx` centraliza AppShell, Workspace, controles e separadores.
  PrimarySidebar reutiliza AppSidebar; AssistantPanel é um alias de AIPanel.
  Esses aliases não representam um novo chat já implementado.
- Biblioteca permanece como início. Biblioteca, Plano e Painel usam o shell
  compartilhado e permitem abrir Configurações sem voltar à Biblioteca.
- Desktop: esquerda recolhível e redimensionável (220–420 px, padrão 274);
  direita opcional redimensionável (300–540 px, padrão 380). Duplo clique ou
  Home restaura a largura; setas ajustam 16 px, Shift+seta 32 px. Separadores
  participam da ordem de Tab. Arrastar a esquerda abaixo de 140 px recolhe o
  painel. Recolhido, ele fica inerte e fora da navegação assistiva.
- Larguras e recolhimento esquerdo usam `sessionStorage`: sobrevivem à navegação
  e recarga na mesma sessão, sem sincronização entre dispositivos.
- Alt+Shift+B/I alternam esquerda/IA; 1/2/3 navegam pelos módulos. Ctrl+K abre
  busca. No celular, menu mantém foco, Escape e fundo inerte. Os handlers da
  Biblioteca fecham detalhes ao abrir menu e fecham menu ao abrir detalhes;
  atalhos globais permanecem bloqueados enquanto os detalhes são modais.
- Dashboard: seis indicadores principais e dez em “Ver todos os indicadores”,
  sem chamadas HTTP adicionais ou remoção dos dados.
- Tempo por disciplina usa rosca SVG, seis maiores fatias e “Outros”, com tabela
  integral acessível. Os cinco demais gráficos continuam em `Chart.tsx`.
- `presentation.ts` separa métricas/formatação, distingue zero de ausência e
  protege contra negativos, NaN, Infinity, estouros e perda de precisão em horas
  pequenas. Títulos longos e tabelas quebram sem overflow.
- `test:web` usa tsx com tsconfig web para JSX. Testes de navegador incluem
  dashboard dedicado e regressão de shell, foco e redimensionamento.

## Inventário da branch em relação à main

| Responsabilidade | Arquivos |
| --- | --- |
| Shell | `web/src/App.tsx`, `web/src/components/{AppSidebar,SidebarTools,WorkspaceLayout}.tsx`, `web/src/components/useMobileDrawer.ts` |
| Aplicação do shell | `web/src/features/curriculum/CurriculumWorkspace.tsx`, `web/src/features/ai/AIPanel.tsx` |
| Dashboard | `web/src/features/dashboard/{Dashboard,Chart,DonutChart}.tsx`, `presentation.ts`, `presentation.test.ts`, `dashboard.css` |
| Estilos | `web/src/clean.css`, `web/src/tokens.css`, `web/src/features/ai/ai.css` |
| Verificação | `package.json`, `scripts/verify-curriculum.mjs`, `scripts/verify-dashboard.mjs` |
| Documentação | `README.md`, este relatório, `docs/ROADMAP-SEGUNDO-CEREBRO.md` |

**Arquivos excluídos: nenhum.** Retirou-se duplicação de composição/apresentação
sem excluir arquivos por suposição de desuso. Não foi feita uma limpeza completa
de todos os órfãos do projeto.

Preservados: servidor/API, rotas, autenticação, PERSONAL_LOCAL restrito ao
loopback; migrações 001–007, SQLite e uploads pessoais; IDs, notas, Tiptap,
imagens, tags, currículo, exercícios, tentativas, avaliações, snapshots e revisão
espaçada; importação/exportação V1–V6; IA e gerenciador de modelos existentes.
Nenhuma dependência ou lockfile alterado. Nenhuma biblioteca de gráficos,
código externo de chat ou código AGPL incorporado nesta branch.

## Bundle: comparação reproduzida

Builds Vite 7.3.8, mesmas dependências instaladas, Windows/Node 24.18.1.
Base: `origin/main` em `a8311f8`, build web isolado em worktree temporária.
Final: esta branch. kB decimais; gzip por arquivo.

| Artefato | main bruto / gzip | V3 bruto / gzip |
| --- | ---: | ---: |
| Entrada principal JS | 281,19 / 88,88 | 286,97 / 90,58 |
| Editor compartilhado JS (outro index) | 420,43 / 133,64 | 420,43 / 133,64 |
| Dashboard JS | 12,64 / 4,07 | 16,08 / 5,16 |
| CurriculumWorkspace JS | 55,15 / 15,91 | 55,44 / 15,96 |
| AIPanel JS | 11,03 / 4,03 | 11,13 / 4,06 |
| CSS principal | 31,22 / 7,28 | 32,23 / 7,52 |
| CSS Dashboard | 4,23 / 1,20 | 5,53 / 1,50 |

O bundle **cresceu**: entrada +5,78 kB brutos / +1,70 kB gzip; dashboard
+3,44 / +1,09 kB. A entrega reduz densidade visual e duplicação estrutural,
não bytes totais. Editor e módulos continuam sob demanda. O registro anterior
de ~15,78 kB para Dashboard pertencia à auditoria anterior ao shell.

## Testes e evidências

Executados em Windows, Node 24.18.1 e Chrome instalado:

- `npm run typecheck`: web e servidor aprovados.
- `npm test`: 52 testes de servidor + oito de frontend, **60 aprovados**.
- `npm run build`: web e servidor aprovados, também via `test:browser`.
- `npm run test:browser`: quatro suítes aprovadas — currículo/regressão,
  PERSONAL_LOCAL, gerenciador de modelos e dashboard. A regressão foi repetida
  após tornar os separadores acessíveis por Tab, incluindo setas/Home.
- Fluxo dashboard: UI → API Hono → SQLite temporário → resposta → UI; 36,5 h,
  oito disciplinas mais tempo sem disciplina, seis indicadores + dez secundários,
  agrupamento da rosca e todas as nove linhas conferidas com a resposta real.
- Estado vazio, valores inválidos/extremos, temas claro/escuro, 1440×1000 e
  390×844, teclado, ausência de overflow e erros de página são cobertos.
- PERSONAL_LOCAL preserva proprietário/conteúdo V6 na fixture. Ollama é simulado;
  OFF não contacta runtime. Não houve download ou execução de modelo real.

Os scripts foram inspecionados: usam DATA_DIR temporário e verificam o caminho
antes da limpeza. Esta finalização não abriu nem alterou dados pessoais.
Capturas locais geradas em `artifacts/`, fora do Git: biblioteca/editor,
`workspace-left-collapsed-ai-open.png`, currículo, modelos e dashboard.

Para reproduzir, após `npm ci`:

```powershell
npm run typecheck
npm test
# Opcional, se o Chromium do Playwright não estiver instalado:
$env:PLAYWRIGHT_CHROMIUM_EXECUTABLE = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
npm run test:browser
```

## Limitações e continuidade

- Payload geral do dashboard ainda usa `any`; tipagem completa e extração de
  formulários pendentes. Shell ainda depende do contexto de IA; Core e AI não
  foram separados em pacotes independentes.
- Sem auditoria completa com leitor de tela/contraste instrumental, Safari/iOS,
  Linux, Node 22, Docker ou servidor doméstico real.
- Sem inferência Ollama real. Histórico opt-in atual não equivale a threads
  pesquisáveis com modelo independente por conversa.
- Não implementados: chat central, anexos genéricos no chat, FTS5, busca semântica,
  RAG, web, runtime no navegador, Locally Uncensored ou sincronização.
- Nenhuma migração nova. Evolução de esquema exige migrações aditivas e testes
  de backup/restauração; nunca editar migrações já aplicadas.
- Shell inicialmente proposto foi entregue; demais itens seguem no roadmap.
  PR permanece para revisão humana, sem merge automático.

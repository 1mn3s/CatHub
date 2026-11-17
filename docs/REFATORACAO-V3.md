# CatStudy V3: refatoração incremental e leve

## Objetivo

Reduzir telas repetitivas e complexidade visual, sem retirar editor, notas, imagens, currículo, provas, correções, revisão espaçada nem dados persistidos. Trabalhar em alterações pequenas, reversíveis e testáveis.

## Primeira entrega nesta branch

- O painel mostra **seis indicadores principais**. Os outros dez continuam disponíveis em _Ver todos os indicadores_, sem novas chamadas HTTP nem exclusão de dados.
- O gráfico **Tempo registrado por disciplina** passa a usar uma **rosca SVG acessível**, agrupando os itens menores em _Outros_ na legenda, mas mantendo a tabela detalhada integral.
- Os outros cinco gráficos continuam no componente `Chart.tsx`, adequado a períodos temporais ou listas de valores.
- **Nenhuma dependência de produção** foi adicionada, nenhuma migração foi alterada, nenhuma tabela ou rota foi excluída.
- A remoção das dez caixas redundantes da visão inicial ocorreu no JSX, não por CSS ocultando elementos.

## Refatoração estrutural proposta para próximas mudanças

1. **App Shell:** extrair de `web/src/App.tsx` uma composição única para sidebar esquerda, conteúdo central e assistente direito; esquerda e direita recolhíveis e redimensionáveis. Biblioteca continua como início.
2. **IA:** separar `AIPanel.tsx` em `ChatSidebar`, `ChatWorkspace` e `AISettings`; o gerenciador de modelos é a fonte única para configuração, sem repetir controles na conversa.
3. **Dados de conversa:** migração posterior a `007-ai` para threads/mensagens; opção de não persistir, streaming, cancelamento, exportação e histórico por instalação/perfil.
4. **Pesquisa:** FTS5 em notas e aulas com citações verificáveis, indexação opt-in, seleção de fontes e nenhuma escrita automática pela IA.
5. **Editor:** preservar Tiptap completo e todas as funções de texto/imagem; comandos slash, histórico e backlinks somente após estabilizar o shell.
6. **Limpeza real:** identificar componentes, exports, arquivos CSS, rotas e testes sem consumidores por busca estática **e** execução. Excluir arquivos comprovadamente órfãos com seus imports e testes. Não manter features inúteis apenas comentadas.

## Proibições de exclusão

- Não apagar `data/`, anexos, IDs, snapshots, histórico educacional ou tabelas em uso.
- Não alterar `001` a `007`; novas mudanças de esquema exigem migração nova.
- Não remover o modo AUTHENTICATED enquanto existir opção de instalação remota, nem expor PERSONAL_LOCAL fora do loopback.
- Não remover UI de login apenas porque o modo pessoal local a ignora: ela é necessária na modalidade autenticada atual.
- Não excluir CSS compartilhado sem verificar referências dinâmicas, e não eliminar fallbacks de acessibilidade.

## Referências externas e licenças (17/11/2026)

- [LibreChat](https://github.com/LibreChat-AI/LibreChat): MIT; código pode ser reutilizado se preservar copyright e aviso de licença. Preferir **componentes específicos**, não importar a aplicação, banco, auth e RAG completos.
- [Locally Uncensored](https://github.com/PurpleDoubleD/locally-uncensored): AGPL-3.0-only; evitar copiar código diretamente em um projeto MIT sem análise das obrigações de copyleft e disponibilização de fonte. Preferir API local compatível OpenAI, com token, allowlist, modo OFF e sem expor serviços à rede.
- [assistant-ui](https://github.com/assistant-ui/assistant-ui): verificar versão/licença e escolher primitives/runtimes mínimos. Preservar design do CatStudy.
- Os pesos de modelos têm termos de licença separados dos aplicativos e bibliotecas.

## Como conferir a primeira entrega

No Windows e após instalar dependências, na raiz:

```powershell
npm ci
npm run typecheck
npm test
npm run build
npm run test:browser
```

Validar desktop 1440×1000, mobile 390×844, temas claro/escuro, tabelas acessíveis, meses sem dados e disciplinas sem horas. Verificar que a soma exibida no gráfico corresponde à soma dos dados registrados, inclusive agrupados em Outros.

## Auditoria e validação no Windows — 17/11/2026

Branch `refactor/catstudy-lean-dashboard-v3`, PR #1. A árvore estava limpa antes
da troca de branch. A inspeção confirmou quatro arquivos na proposta inicial,
nenhuma alteração de dependências e nenhuma migração nova. Esta revisão mantém
o escopo do dashboard; não implementa chat, LU, LibreChat, FTS5 ou novo shell.

### Problemas encontrados e correções

- **Valores inválidos:** a rosca filtrava NaN/Infinity/negativos, mas sua tabela
  ainda os formatava diretamente; undefined podia provocar exceção. A apresentação
  agora distingue zero de ausência/valor inválido e mantém todas as linhas.
- **Estouro numérico:** somar números finitos pode resultar em Infinity; multiplicar
  por 100 antes de dividir também pode estourar. O total da rosca é validado,
  percentuais dividem primeiro e a geometria SVG tem comprimentos limitados.
- **Precisão:** horas pequenas eram arredondadas a zero. A rosca/tabela usam duas
  casas e indicam valores positivos abaixo de 0,01; fatias abaixo de 0,1% são
  identificadas. Percentuais arredondados podem somar aproximadamente 100%.
- **Indicadores:** tuplas heterogêneas e casts ocultavam o contrato dos 6+10 itens.
  Definições e seleção foram extraídas para `presentation.ts`, com testes de cada
  valor e dos registros declarados de projetos/certificações. Ausência de acurácia
  permanece “—”; zero avaliado permanece zero. Percentuais inválidos não viram progresso.
- **Gráficos existentes:** `Chart.tsx` recebeu a mesma formatação segura e proteção
  de largura; a tabela preserva cabeçalhos de coluna explícitos.
- **Layout:** seis cartões em três colunas no desktop e duas no mobile; títulos
  extensos e tabelas quebram texto sem causar overflow. O disclosure mantém seu
  marcador nativo e funciona por teclado.
- **Regressão de navegador:** o cenário antigo buscava “Projetos cadastrados” sem
  expandir “Ver todos”. Agora abre o disclosure antes de verificar o valor.
- **Infraestrutura de testes:** o novo teste de renderização encontrou `React is
not defined` no runner Node, que não usava a configuração JSX do Vite. `test:web`
  agora usa o CLI tsx com `web/tsconfig.json`; não foram adicionadas dependências.

### Banco e dependências

Antes da inspeção do SQLite foi criado o backup verificado
`data-backup-2026-11-17T18-19-20-510Z` (banco e um upload, manifesto SHA-256).
Inspeção pessoal somente leitura: integrity_check `ok`, nenhuma violação de FK,
31 tabelas e histórico 001–007. Não foram consultadas notas pessoais, executadas
migrações, gravados registros de teste ou substituídos banco/uploads pessoais.

`npm ls --depth=0` passou; React/React DOM 19.3.1, Vite 7.3.8, TypeScript 5.9.3,
Hono 4.13.19 e better-sqlite3 12.11.1 instalados. Nenhum pacote ou lockfile alterado.
As suítes usam DATA_DIR temporário; scripts foram inspecionados antes da execução.

### Resultados executados

- `npm run typecheck`: aprovado em web e servidor.
- `npm test`: **52 testes de servidor e oito de frontend, 60 aprovados**.
- `npm run build`: aprovado. Chunk Dashboard ~15,78 kB, ~5,08 kB gzip;
  nenhuma biblioteca de gráficos adicionada.
- `npm run test:browser`: regressão completa mais suíte dedicada ao dashboard,
  com Chrome instalado no Windows (`PLAYWRIGHT_CHROMIUM_EXECUTABLE`).
- Teste novo atravessa UI → API Hono → SQLite temporário. Oito disciplinas mais
  tempo sem disciplina somam 36,5 h; centro, legenda agrupada e tabela são
  conferidos contra a resposta real da API, sem métricas inseridas no frontend.
- Confere seis indicadores visíveis e dez secundários, todos os valores, expansão
  via Enter sem requisição adicional, tabela integral de nove linhas, estado vazio,
  acurácia nula, temas claro/escuro, 1440×1000 e 390×844, sidebar única de 274 px
  no desktop e ausência de overflow. Testes de renderização cobrem inválidos,
  frações, uma fatia, muitas fatias e totais extremos.
- Capturas locais: `artifacts/dashboard-v3-empty.png`,
  `dashboard-v3-1440-light.png`, `dashboard-v3-1440-dark.png`,
  `dashboard-v3-390-light.png` e `dashboard-v3-390-dark.png`.

### Arquivos modificados nesta auditoria

`Dashboard.tsx`, `DonutChart.tsx`, `Chart.tsx`, `dashboard.css`, novos
`presentation.ts` e `presentation.test.ts` em `web/src/features/dashboard/`;
`scripts/verify-curriculum.mjs`, novo `scripts/verify-dashboard.mjs`,
`package.json` e este documento.

### Pendências e limites

- O payload geral de Dashboard.tsx ainda usa `any`; tipagem completa/validação de
  contrato e isolamento de formulários ficam para outra alteração incremental.
- Não foi realizada auditoria completa com leitor de tela, contraste instrumental,
  Safari/iOS, Linux ou Docker. Teclado, estrutura de tabela, temas e layout foram
  conferidos no Chrome Windows.
- Não há migração nova, integração externa ou inferência de modelo real nesta revisão.
- A refatoração estrutural acima continua proposta; nenhum arquivo foi removido
  por suposição de desuso. PR permanece em revisão, **sem merge automático**.

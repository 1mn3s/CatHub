# CatHub — Editor Full Workspace

## Auditoria dos estilos

Os nove arquivos prioritários foram localizados e inspecionados antes da edição. Ordem global: `tokens.css` → `styles.css` → `clean.css`, em `main.tsx`; o currículo também carrega `curriculum.css` sob demanda. `EditorPane.tsx` continua sendo a entrada lazy do editor.

Problemas encontrados:

- `styles.css` limitava `.note-inner` a 1110px e a centralizava, com padding de até 90px; suas media queries introduziam outros paddings e limite de 780px.
- `clean.css` sobrescrevia esse limite para 940px e limitava parágrafos/listas/títulos a 72ch, inclusive fora de um modo de leitura.
- A borda verde era `box-shadow: -2px 0 0 var(--accent)` aplicado a `.tiptap-body:focus-visible`.
- Cabeçalho de metadados, título muito grande, dicas e rodapé dentro do documento consumiam altura. A toolbar já tinha `position: sticky`, mas o layout não expandia o corpo até o restante do viewport.
- O painel direito já começava fechado e a barra esquerda já era redimensionável; esses comportamentos foram reutilizados. `DetailsPanel.tsx` foi inspecionado e preservado.

## Comportamento entregue

- **Largura total**, padrão: largura livre entre painéis, sem limite fixo nos blocos; gutter de 24px no desktop e 14px no celular. Altura flexível até a barra inferior, com rolagem no documento.
- **Leitura**: centraliza o documento em uma largura de aproximadamente 76ch, ajustada à tipografia escolhida. Continua permitindo edição.
- **Foco**: oculta explorador, separador, abas, detalhes e painel de IA; mantém os controles de visualização, formatação e saída do foco.
- Preferências versionadas em `cathub.editor.v1`: modo e fonte, padrão 18px, opções de 14 a 28px. Controles A−/A+ e percentual em relação a 18px; clicar no percentual restaura 18px. O zoom é tipográfico e não altera o tamanho dos controles da aplicação.
- Largura dos painéis e estado recolhido do explorador são lembrados localmente. Falha de acesso ao armazenamento de preferências não impede a edição.
- Abas permitem alternar e fechar documentos; mudanças pendentes passam pela mesma `SaveQueue`. Falha de gravação impede a navegação/fechamento. As abas desta versão são da sessão; não são reabertas automaticamente ao iniciar.
- Barra superior compacta, toolbar fixa na rolagem, status inferior com estado de gravação, tentativa de recuperação de erro e contagem de caracteres. Cabeçalho redundante e rodapé do documento removidos; ajuda do editor permanece como descrição acessível.
- Foco do corpo indicado por “Editando” junto à toolbar, sem contorno nem sombra lateral. Controles e título conservam indicadores de foco. A seleção normal de texto e a toolbar contextual permanecem visíveis.
- Marca **CatHub** no logo, página e assistente. Mascote textual fornecido renderizado sem imagem nem fonte remota; versão ASCII compacta ao recolher o explorador. Paletas escura/clara e verde existentes preservadas.

## Expansão progressiva do Tiptap

O manifesto anterior aceitava `^3.11.0`, mas a versão efetivamente instalada era **3.34.0**. As novas extensões usam essa mesma versão 3.x; não houve troca de editor.

| Recurso | Primeira implementação |
| --- | --- |
| Tabelas | Inserção 3×3, células editáveis, adicionar linhas/colunas, excluir tabela e redimensionar colunas; rolagem própria |
| Checklists | Itens aninháveis e estado marcado persistido |
| Código | JavaScript, TypeScript, Python, JSON, CSS, XML e Bash com destaque local; seleção de linguagem e copiar; nunca executado |
| LaTeX | Bloco com linguagem `latex`, fonte editável e prévia KaTeX sob demanda |
| Mermaid | Bloco com linguagem `mermaid`, fonte editável e prévia SVG sob demanda |
| Gráfico | Linguagem `chart`: array JSON com 2–500 números finitos, gráfico de linhas SVG local |
| Calculadora | Linguagem `calculator`: quatro operações, resultado finito verificado e estado serializado no texto JSON do bloco |
| Expansíveis | Resumo e conteúdo editáveis, botão com nome/estado acessíveis; estado aberto/fechado persistido |
| Colunas | Duas colunas editáveis; empilhadas no celular |
| Comandos | `/` no início do parágrafo, filtro, setas, Enter e Escape; também seletor “+ Inserir bloco” na toolbar |
| Barra contextual | Negrito, itálico e link sobre seleção de texto |
| Links internos | Seleção de documento, referência por ID estável `#document=ID` e abertura em aba |
| Imagens | Resize com proporção preservada e dimensões validadas/persistidas |

Limites deliberados da primeira versão: LaTeX em bloco (sem matemática inline), gráfico de linhas básico, calculadora aritmética simples, duas colunas e ferramentas iniciais de tabela. Não há execução de widgets personalizados, scripts ou HTML. A janela de prévia é uma preferência temporária; a fonte, os dados e o estado relevante do bloco permanecem no documento.

## Persistência e segurança

**Sem mudança do mecanismo de armazenamento, caminhos de dados ou esquema SQLite. Nenhuma migração criada ou executada sobre dados pessoais.** Conteúdo permanece no JSON das APIs atuais, na fila de autosave existente e nos backups existentes.

`server/src/content.ts` amplia apenas o vocabulário de documento aceito pelo sanitizador: tabelas/células, expansíveis, colunas, dimensões e links internos. Dimensões e spans possuem limites numéricos; estilos arbitrários, event handlers e protocolos inseguros continuam descartados. Isso é necessário para não perder os novos blocos ao salvar.

Exportação Markdown conserva fontes de código/LaTeX/Mermaid/gráficos/calculadora em fenced blocks. Tabelas simples usam GFM; layouts/expansíveis e tabelas com células mescladas usam blocos JSON `cathub-layout`/`cathub-table`, conservando sua estrutura. Esses blocos são recuperáveis como texto/JSON; ainda não existe importador Markdown de round-trip para eles. Backups JSON continuam sendo a recuperação completa com o esquema atual.

KaTeX usa `trust:false`, limites de expansão/tamanho e erros explícitos. Mermaid usa modo estrito, limites de tamanho/arestas, recusa diretivas, HTML e fontes externas, e sanitiza SVG com DOMPurify antes de exibir. As bibliotecas e fontes são empacotadas localmente e carregadas por demanda de prévia. A calculadora usa operações numéricas explícitas, sem `eval` ou `Function`. Código exibido é texto. Nenhum desses componentes possui API de sistema operacional.

Referências oficiais: [Tiptap Table](https://tiptap.dev/docs/editor/extensions/nodes/table), [CodeBlockLowlight](https://tiptap.dev/docs/editor/extensions/nodes/code-block-lowlight), [TaskList](https://tiptap.dev/docs/editor/extensions/nodes/task-list), [Details](https://tiptap.dev/docs/editor/extensions/nodes/details), [BubbleMenu](https://tiptap.dev/docs/editor/extensions/functionality/bubble-menu), [opções KaTeX](https://katex.org/docs/options.html), [configuração Mermaid](https://mermaid.js.org/config/schema-docs/config.html).

## Validação

- `npm run typecheck`: web e servidor passaram.
- `npm test`: **54 testes do servidor + 4 web**, todos passaram. Novos casos verificam preservação dos blocos, exportação, atributos limitados e links internos seguros.
- `npm run test:browser`: build e **seis scripts de navegador** passaram: currículo/IA/biblioteca/exercícios/avaliações, modo pessoal, modelos opcionais, workspace local, full workspace e blocos avançados.
- `verify-full-workspace.mjs`: 1366×768, 1920×1080, 2560×1440, 3840×2160 e 390×844; largura/altura úteis, fonte 14/18/28px, modos, preferências após reload, abas com autosave, toolbar durante scroll e ausência de overflow horizontal.
- `verify-editor-blocks.mjs`: edição e ferramentas de tabela via `/`, checklist salvo/reaberto, colunas/expansíveis, código destacado, prévias LaTeX/Mermaid/gráfico/calculadora, imagem redimensionada e recuperada, exportação e link interno. Também recusa diagrama com URL externa. No celular, tabela com colunas de 480px e linha de código extensa têm rolagem própria; o documento principal permanece sem rolagem horizontal. Estado dos expansíveis e valores da calculadora são verificados depois de reabrir.
- Testes bloqueiam requisições fora da origem local e confirmam ausência de tentativas externas, incluindo as prévias e fontes. IA permanece OFF sem Ollama real.

Capturas em `artifacts/full-workspace-{1366,1920,2560,3840,390}-{light,dark}.png` e `artifacts/editor-blocks-{desktop,mobile}.png`; inspeção visual de layout desktop/escuro e blocos desktop/mobile. Logs em `artifacts/full-workspace-{tests,browser,build}.log`.

Ambiente: Windows e Chromium/Playwright com dados temporários isolados. Não representa validação de um instalador nativo, de outras engines de navegador ou da futura arquitetura local-first. Builds avisam sobre chunks grandes do Mermaid, carregados somente ao solicitar prévia; não são carregados na abertura normal da biblioteca.

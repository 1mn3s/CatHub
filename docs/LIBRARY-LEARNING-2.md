# CatHub: Biblioteca e Painel de Aprendizagem 2.0

Implementação de 24/11/2026 na branch `feat/local-first-workspace`, sem merge na main.

## Diagnóstico e escopo

A home misturava documentos com estatísticas e categorias fixas. O painel acadêmico existente consultava SQLite e oferecia registros manuais sem intervalos de atividade. A nova home usa a árvore real de páginas. O painel CatHub Hybrid acrescenta acompanhamento em arquivos e continua consultando o currículo, exercícios e revisões já existentes. Não houve migração, criação de banco ou alteração do esquema SQLite.

O editor Full Workspace, a fila de salvamento, os documentos existentes e o mascote Unicode de `Logo.tsx` foram preservados. Os estilos novos são específicos da biblioteca e do painel, com correção de especificidade do cabeçalho para evitar os estilos antigos de `.welcome-row`. IA permanece opcional e OFF por padrão; nenhum widget novo depende dela.

## Biblioteca

- Pastas reais com breadcrumbs, ícones personalizáveis, grade/lista, ordenação por nome/criação/atualização, favoritos e documentos recentes por atualização.
- Pesquisa global de nomes e conteúdo usa a busca existente. Favoritos incluem documentos dentro de outras pastas.
- Menu de opções e menu de contexto permitem abrir, renomear, trocar ícone e mover. Há alternativas por botão/select para o drag and drop. O servidor existente continua impedindo ciclos na árvore.
- Importação por seletor ou drop: TXT/Markdown como texto literal editável, imagens pelo upload existente, demais formatos como anexos para download. Markdown não passa por conversão para rich text. Anexos têm limite de 20 MB; notas continuam sujeitas ao limite de conteúdo existente.
- `POST /pages` agora valida e preserva o conteúdo inicial enviado. Antes, essa rota o descartava, impedindo a importação correta.

Pastas são páginas da hierarquia existente com metadados adicionais em `library.json`. O conteúdo de páginas antigas não é convertido. Não há novas categorias fixas nem etiquetas na interface.

## Painel e uso

Doze widgets agrupam resumo de tempo/sequência/disciplinas ativas, sessão e Pomodoro, metas, heatmap, planejamento diário, calendário, distribuição por disciplina, gráficos, exercícios, revisões, documentos recentes e progresso acadêmico. A personalização permite ocultar, mover por arraste ou setas e escolher largura pequena/ampla/total e altura automática/alta. A organização persiste no workspace. A grade responde à largura disponível; o heatmap tem rolagem própria em telas pequenas.

Inicie uma sessão explicitamente, escolhendo disciplina e documento opcionais. Pause, retome ou finalize pelo painel; o indicador compacto também acompanha a sessão na biblioteca/editor. Abertura do aplicativo ou do documento não inicia contagem. Edição ativa só inicia ao editar o Tiptap após habilitar a preferência. Interações fora do editor não prolongam sessões originadas pela edição. Ocultar a aba pausa a sessão; retorno exige retomada.

Pomodoro oferece 25/50/90 minutos e duração personalizada de 1–240 minutos. Pausas curtas e longas são contadores locais separados, não somam estudo nem iniciam foco automaticamente. Notificações exigem preferência habilitada e permissão explícita do navegador. O limite de foco é aplicado no servidor.

Registros manuais permitem múltiplos intervalos, referências e nota, com até 24 horas por registro. Correções preservam identificador, origem e revisões anteriores; o formulário conserva segundos e milissegundos. Intervalos sobrepostos são rejeitados, inclusive contra a sessão ativa. Não há arredondamento dos dados para minutos; a apresentação pode arredondar.

Exercícios pendentes, tentativas concluídas, revisão espaçada e progresso vêm dos dados acadêmicos existentes. A consulta aceita o fuso do novo painel sem alterar a configuração legada. Tentativas com avaliação automática ou correção registrada alimentam os gráficos de exercícios; avaliações continuam disponíveis na interface existente. O histórico antigo permanece em **Consultar registros anteriores**. Seus totais não são somados automaticamente aos novos intervalos: os registros legados não permitem reconstruir com segurança horários e pausas, e somá-los poderia duplicar tempo.

## Datas, heatmap e gráficos

Instantes persistem em ISO UTC. A agregação divide intervalos por dias no fuso IANA escolhido, incluindo dias de 23/25 horas e sessões que atravessam meia-noite/ano. A troca de fuso recalcula a apresentação sem reescrever sessões. O padrão inicial é `America/Sao_Paulo`, configurável nas preferências.

Cada ano contém exatamente 365/366 células reais em sete linhas e 53 colunas, com a última parcialmente preenchida. As colunas começam em 1º de janeiro e os rótulos de dias da semana acompanham essa data. Essa organização evita uma 54ª coluna em anos bissextos que começam no sábado; não são inseridos dias fictícios. A legenda explica a organização. Há navegação por setas, tooltip, seletor de dia, histórico, filtro de disciplina e períodos mensal/trimestral/anual. O limite de navegação é 1970–2200.

As faixas padrão são zero, tempo positivo abaixo de 50 minutos, 50–99, 100–149 e 150 ou mais; três limites crescentes são configuráveis. Frações positivas de minuto também geram atividade. A média usa os dias decorridos do período; sequências contam dias com tempo positivo. A sequência atual geral tolera o dia de hoje ainda vazio e considera ontem; o heatmap informa a sequência ao fim do período selecionado.

Gráficos são carregados por importação dinâmica e oferecem tempo diário, semanal, mensal, anual, disciplinas, metas, tentativas de exercícios, sessões e consistência. Barras de tempo por período abrem o histórico correspondente, e barras por disciplina aplicam o filtro. Totais e índices são calculados dos intervalos originais, sem registros fictícios em produção. Metas sugeridas de 60/300 minutos só entram no gráfico de cumprimento após serem salvas.

## Persistência e concorrência

`WorkspaceStore` separa o domínio de `FileWorkspace`. A raiz respeita `DATA_DIR`; o hash do usuário mantém contas isoladas:

```text
DATA_DIR/.cathub/users/<sha256-do-user-id>/
  library.json
  learning/preferences.json
  learning/goals.json
  learning/runtime.json
  learning/sessions/YYYY.jsonl
  learning/tasks/YYYY-MM-DD.json
  layout/dashboard.json
  assets/index.json
  assets/<uuid>.bin
```

Arquivos são criados sob demanda. Cada alteração usa lock de filesystem compartilhado entre processos, temporário no mesmo diretório, fsync, cópia anterior `.bak` e rename. No Linux, o diretório também recebe fsync. Caminhos relativos são restritos e symlinks/junctions são recusados. Dados inválidos geram erro e permanecem preservados; não há recuperação silenciosa que apague um histórico corrompido.

O runtime tem proprietário por token de cliente e lease de 45 segundos, renovado a cada 10 segundos. Só uma sessão fica ativa por usuário. Depois de falha, o primeiro acesso após a expiração arquiva uma sessão interrompida até o último heartbeat, sem contar o período em que o aplicativo esteve fechado. Assim, até aproximadamente 10 segundos posteriores ao último heartbeat podem precisar de correção manual. Pausa por inatividade respeita o corte configurado, inicialmente cinco minutos. Retrocesso de relógio durante uma sessão ativa bloqueia a operação com erro explícito.

JSONL guarda snapshots completos versionados, inclusive correções. Leitura reconcilia a maior revisão por identificador entre todos os anos, evitando duplicação e permitindo corrigir o ano de início. Arquivamento antecede a limpeza do runtime; uma falha entre esses passos é reconhecida na próxima leitura. Layout, metas, preferências e tarefas usam revisão otimista para rejeitar sobrescritas concorrentes. A biblioteca mantém o contrato de concorrência já existente para páginas e serializa seus metadados adicionais.

Os anexos são servidos como `application/octet-stream`, `attachment` e `nosniff`, sob o usuário autenticado. Não há execução de código importado nem acesso de componentes interativos ao sistema operacional.

## Backup e restauração

**Personalizar widgets → Exportar acompanhamento** baixa `/api/workspace/backup`: JSON de formato `cathub-workspace`, versão 1, com arquivos de acompanhamento/biblioteca e anexos em base64. O limite somado dos anexos nessa exportação é 40 MB; acima disso, copie `.cathub` com o aplicativo fechado. Esse arquivo não substitui o backup dos documentos e do currículo. Não há importador automático desse formato nesta etapa.

O comando `npm run backup:local` foi ampliado: inclui SQLite, uploads e `.cathub`, verifica SHA-256 antes/depois da cópia e grava os hashes em `manifest.json`. Pare as escritas/aplicativo antes de executá-lo, pois os três armazenamentos não compartilham transação. Para restauração integral, com o aplicativo fechado, restaure juntos o SQLite, uploads e `.cathub` do mesmo backup. Para um arquivo local corrompido, preserve o original e restaure a respectiva cópia `.bak` após verificar seu conteúdo.

O backup JSON legado de documentos/currículo mantém seu contrato e não inclui `.cathub`. Não houve migração de documentos nem de sessões antigas. Preferências de grade/lista/ordenação da biblioteca ficam no localStorage do navegador; layout e acompanhamento ficam nos arquivos acima.

## Validação e evidências

- `npm run typecheck`: aprovado.
- `npm test`: 60 testes do servidor e quatro do frontend aprovados.
- `npm run build`: aprovado; permanece o aviso de chunks grandes das extensões de diagramas já existentes.
- `npm run test:browser`: sete roteiros aprovados, cobrindo currículo/exercícios/avaliações, biblioteca, modelos e IA OFF, editor Full Workspace, blocos Tiptap e CatHub Hybrid.
- Após os ajustes finais de filtro acadêmico, `npm run build` e `node scripts/verify-hybrid.mjs` foram executados novamente. O roteiro verifica importação e bytes do download, pastas/ícones/movimentação/favoritos, correção com milissegundos, ano bissexto, filtros, widgets/tarefas persistentes, concorrência, edição com opt-in e backup integral.
- Os seis testes de calendário/serviço de arquivos também passaram sob Ubuntu via WSL, executando `node --test server/dist/local-workspace.test.js` com Node Linux 24.11.1. Cobrem filesystem real Linux, lock, atomicidade, symlinks, isolamento, recuperação, DST e datas. A interface foi validada no Chromium no Windows; não se afirma validação de interface nativa Linux.
- As verificações de navegador usam diretórios temporários e fixtures exclusivas dos testes. Bloqueiam requisições externas para demonstrar funcionamento sem internet; o servidor local precisa continuar em execução. Não é um service worker/PWA com API desligada.
- Resoluções do Hybrid: 390×844, 1366×768, 1920×1080, 2560×1440 e 3840×2160, sem overflow horizontal principal; temas claro e escuro. As regressões do editor também verificam suas resoluções e autosave.

Logs e capturas ficam em `artifacts/` (ignorados pelo Git): `hybrid-typecheck.log`, `hybrid-tests.log`, `hybrid-build.log`, `hybrid-browser.log`, `hybrid-final-browser.log`, `hybrid-linux-tests.log`, `knowledge-library-1920-light.png`, `learning-heatmap-leap.png` e `learning-hybrid-*.png`. As capturas foram inspecionadas para confirmar contraste, organização e layout móvel.

## Limites desta etapa

As sessões são carregadas/reconciliadas em memória e o journal anual é substituído atomicamente em cada gravação. Isso favorece simplicidade e recuperação para uso pessoal; históricos muito grandes podem exigir índices reconstruíveis e paginação no futuro. A interface de registros antigos continua acessível, sem conversão automática. O sistema ainda depende do backend local e mantém documentos/currículo no SQLite existente. Aplicativo desktop, sincronização entre máquinas e migração integral do armazenamento permanecem fora desta entrega.

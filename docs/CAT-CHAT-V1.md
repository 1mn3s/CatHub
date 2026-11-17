# Cat Chat V1 — contrato de backend

Atualização: a interface foi adicionada pelo Antigravity e a
[refatoração V1.1](CAT-CHAT-V1.1.md) centraliza configurações e permite gerenciar
modelos com autorização própria do Chat, sem ativar CatStudy AI. O contrato de
geração continua exigindo `consent:true`; Enviar/Regenerar são as ações explícitas
que o fornecem depois da autorização salva, sem checkbox repetido no Chat.
As seções de escopo e validação abaixo também registram a entrega original V1.

## Base e escopo

Branch `feature/cat-chat-v1`, baseada na V3 validada `e0bd21d` da branch
`refactor/catstudy-lean-dashboard-v3`. A `main` estava em `a8311f8` ao iniciar.
Este trabalho depende do [PR #1](https://github.com/1mn3s/Catstudy/pull/1).
O PR de Cat Chat usa a branch V3 como base para não repetir o diff de layout;
após integração da V3, retarget para `main` e conferir o diff antes do merge.
A pendência de redimensionamento V3 em 841–1100 px não é alterada nesta tarefa.

Entrega somente backend. Antigravity implementará a interface. Cat Chat é um
módulo próprio em `server/src/modules/chat/`, compartilhando Hono, SQLite,
proprietário interno, autenticação e runtime Ollama com o Hub. Não requer uma
segunda API, banco ou cópia do cliente Ollama. `AIContext`/`AIPanel` e todos os
componentes de layout permanecem inalterados.

`types.ts` define contratos; `validation.ts` valida entradas; `repository.ts`
isola SQLite e memória temporária; `service.ts` coordena geração e política;
`routes.ts` expõe HTTP/NDJSON. O adaptador `modules/ai/ollama.ts` e a validação
de endpoints existentes são reutilizados sem alterações.

## Privacidade e configuração

Cat Chat tem configuração **independente** em `/api/chat/settings`, por
proprietário. `/api/ai/settings` continua pertencendo ao Cat Study; ativar ou
desligar um módulo não modifica o outro. Não existe ainda um interruptor global
do Hub. Ambos começam OFF; o frontend deve distinguir os dois controles.

Padrão:

```json
{"settings":{"mode":"OFF","endpoint":"","model":"","consent":false,"persistenceEnabled":false},"endpoints":["http://127.0.0.1:11434"],"provider":"ollama","supportedModes":["OFF","LOCAL_SERVER"]}
```

`endpoints` vem de `CATSTUDY_AI_ENDPOINTS`, não de descoberta de rede. O backend
interpreta loopback no seu próprio host/container. Nenhuma chamada de provedor
ao ler configurações, listar conversas, pesquisar ou exportar.

Ativação explícita (PUT substitui a configuração inteira):

```json
{"mode":"LOCAL_SERVER","endpoint":"http://127.0.0.1:11434","model":"qwen3:0.6b","consent":true,"persistenceEnabled":true}
```

O modelo é um exemplo; deve estar instalado no runtime aprovado. O `model` da
configuração é o padrão copiado para novas conversas; mudar o padrão não altera
conversas existentes. Use PATCH para selecionar modelo da conversa. Não há
download automático; `GET /chat/models` só lista modelos após ativação explícita.

Para desligar: `{"mode":"OFF","persistenceEnabled":false}`. OFF cancela geração
ativa, apaga endpoint/modelo/consentimento da configuração, preserva histórico
existente. Desativar persistência impede novos registros de mensagens em threads
persistentes, mas mantém leitura, renomeação, arquivamento, exportação e exclusão.
É possível habilitar persistência com IA OFF para guardar mensagens manuais.

Cada geração/regeneração exige ainda `consent:true` no request. Só envia mensagens
da própria conversa. Não lê notas, aulas, imagens, anexos, arquivos nem o antigo
`ai_history`; não executa comandos, não escreve em notas, não pesquisa web e não
faz fallback cloud. Nenhum contexto do Cat Study é aceito por ID nestes contratos.
As proteções existentes de IP privado, allowlist exata, redirects e modelos cloud
continuam válidas. O operador ainda precisa garantir que o Ollama não use cloud.

## Persistência, temporários e esquema

Migração aditiva **008-chat**, sem modificar 001–007:

- `chat_settings`: modo, endpoint, modelo padrão, consentimento, persistência e data.
- `chat_conversations`: proprietário, título, modelo, archived, criação/atualização.
- `chat_messages`: proprietário/conversa, posição, papel, conteúdo, modelo usado,
  criação/atualização. FK composta impede mensagens em conversas de outro dono;
  exclusão física da conversa remove mensagens por cascade.

`storage` na criação é `temporary` por padrão, mesmo com persistência habilitada.
`persistent` exige `persistenceEnabled:true`. Não há conversão silenciosa entre
tipos. Não há soft delete, recuperação de conversa excluída ou migração automática
do antigo histórico de IA. Arquivar é reversível e bloqueia novas mensagens e
gerações até desarquivar; excluir é definitivo.

Temporários ficam somente na memória do processo: máximo 20 por proprietário,
1000 no processo, 1 milhão de caracteres por conversa e 8 milhões no conjunto
temporário. Expiram após uma hora sem acesso direto, com limpeza na próxima
operação de listagem/criação/leitura. Listar não renova o prazo. Reinício perde
temporários, mas preserva threads persistentes. Não use múltiplos workers/réplicas:
estado temporário, cancelamento e locks são locais a um processo.

As configurações e o perfil interno continuam em SQLite mesmo usando temporários;
isso não persiste o conteúdo das conversas temporárias. Exportar uma conversa
temporária é uma ação explícita que entrega seu conteúdo ao cliente.

## Endpoints

Todos abaixo têm prefixo **`/api/chat`**. Autenticação e isolamento são os mesmos
do Hub. Mutações exigem `Origin` válido também em PERSONAL_LOCAL. Neste modo,
o proprietário interno é resolvido automaticamente, sem criar sessão/cookie,
mantendo restrições de socket/Host/Origin e loopback.

| Método / caminho | Request | Response |
| --- | --- | --- |
| GET `/settings` | — | `{settings,endpoints,provider,supportedModes}` |
| PUT `/settings` | configuração inteira acima | mesmo contrato do GET |
| GET `/models` | clique explícito; IA ativa | `{models:[{name,size}]}`; timeout 10 s |
| POST `/conversations` | `{title?,model?,storage?}` | 201 `{conversation}` |
| GET `/conversations` | query abaixo | `{conversations,total,limit,offset}` |
| GET `/conversations/:id` | UUID | `{conversation}` |
| PATCH `/conversations/:id` | `{title?,model?,archived?}`, ao menos um | `{conversation}` |
| DELETE `/conversations/:id` | — | `{ok:true}` |
| POST `/conversations/:id/messages` | `{content}`; mensagem user | 201 `{message}` |
| GET `/conversations/:id/messages` | `limit`, `offset` | `{messages,total,limit,offset}` |
| POST `/conversations/:id/generate` | `{requestId,consent:true,content?}` | streaming NDJSON |
| POST `/conversations/:id/regenerate` | `{requestId,consent:true}` | streaming NDJSON |
| POST `/conversations/:id/cancel` | `{requestId}` | `{ok:true}` |
| GET `/conversations/:id/export` | `format=json` ou `format=markdown` | download JSON/Markdown |
| GET `/export` | — | download independente, threads persistentes |

Conversation:

```json
{"id":"UUID","title":"Título","model":"qwen3:0.6b","archived":false,"storage":"persistent","createdAt":"ISO-8601 UTC","updatedAt":"ISO-8601 UTC"}
```

Message:

```json
{"id":"UUID","conversationId":"UUID","position":1,"role":"user","content":"Olá","model":"","createdAt":"ISO-8601 UTC","updatedAt":"ISO-8601 UTC"}
```

Mensagens assistant são gravadas somente pelo backend após geração completa;
`model` registra o modelo efetivamente usado. Mensagem user tem `model:""`.
Não aceitar papel `system`, assistant arbitrário, proprietário ou fontes externas
em POST messages. Os objetos exportados não contêm identificadores de proprietário.

Paginação por offset: `limit` padrão 30, de 1 a 100; `offset` padrão 0, até 1 milhão.
Conversas ordenadas por `updatedAt DESC,id DESC`; mensagens por `position ASC`.
`total` é o total filtrado antes da paginação. Paginação não é um snapshot: novas
alterações podem deslocar resultados; o cliente deve atualizar após mutações.

Listagem de conversas aceita `archived=false` (padrão), `true` ou `all`, e
`q` de até 200 caracteres, substring literal sem diferenciação de maiúsculas,
inclusive Unicode, em título OU conteúdo das próprias mensagens. `%` e `_`
não são curingas. Acentos não são removidos. Não usa FTS/RAG; pesquisa faz scan
local. Temporários e persistentes entram na mesma listagem. Messages aceita
somente limit/offset; filtros desconhecidos são rejeitados.

Limites: título 1–160 caracteres, modelo até 160 e identificador local válido,
user até 4000, assistant até 16000, 1000 mensagens por conversa, request até
24000 bytes. Entradas vazias, JSON inválido e campos desconhecidos são rejeitados.

## Geração, cancelamento e regeneração

`generate` com `content` salva uma nova mensagem user e a usa como última pergunta.
Sem `content`, usa a última mensagem user já salva (útil para retomar após falha).
Requer modelo da conversa, não arquivada, IA ativa, endpoint aprovado e modelo
local instalado. OFF falha antes de gravar `content` ou consultar o provedor.

Só uma geração Cat Chat por proprietário por vez. PATCH e POST messages na
conversa ativa retornam 409. DELETE cancela a geração e remove a conversa.
Mudança de configuração também cancela; cancelamento exige mesmo dono, conversa
e requestId. Fechar o stream cancela o upstream. O ID identifica operação ativa,
**não é uma chave de idempotência persistente**: não repetir automaticamente um
POST com `content`. Após erro de rede, consultar mensagens antes de tentar novamente.

Contexto limitado às últimas 12 mensagens inteiras e 12000 caracteres. A última
pergunta é preservada; mensagens antigas são omitidas, sem truncar seu texto.
Uma resposta assistant sem a pergunta precedente no recorte é descartada.
`omittedMessages` no evento start informa quantas mensagens ficaram de fora.

Cancelamento/timeout/falha preservam a pergunta, mas não gravam resposta parcial.
Timeout usa `CATSTUDY_AI_TIMEOUT_MS`, padrão 60 s, limitado a 50 ms–120 s.
`regenerate` exige última mensagem assistant precedida de user; só refaz essa
resposta. Mantém resposta antiga até sucesso, quando a substitui atomicamente
por nova mensagem/ID na mesma posição. Não cria ramos ou versões de respostas.

Content-Type `application/x-ndjson; charset=utf-8`, uma linha JSON por evento:

```jsonl
{"type":"start","requestId":"UUID","conversationId":"UUID","model":"qwen3:0.6b","omittedMessages":0}
{"type":"token","text":"Olá"}
{"type":"done","message":{"id":"UUID","conversationId":"UUID","position":2,"role":"assistant","content":"Olá","model":"qwen3:0.6b","createdAt":"ISO","updatedAt":"ISO"}}
```

Em falha após início, o status já é 200 e o evento terminal é `error`, sem done:

```json
{"type":"error","code":"CANCELLED","error":"Generation cancelled"}
```

Outros códigos: TIMEOUT, MODEL, UNAVAILABLE, PROVIDER, PROTOCOL, DISCONNECTED,
LIMIT, EMPTY, STORAGE. Erros internos do provedor/SQLite não vazam ao cliente.
Um token não confirma persistência; done só é emitido depois do commit. A conexão
pode cair após commit e antes de done chegar: recuperar mensagens para reconciliar.
O cliente deve acumular bytes até nova linha (chunks HTTP não equivalem a eventos).

Antes do stream, erros são JSON `{error:string}`: 400 input/modelo/endpoint,
401 sem sessão, 403 Origin/acesso local, 404 conversa/geração ausente ou de outro
dono, 409 OFF/consentimento de configuração ausente/estado/conflito/persistência,
413 request/export excessivo, 429 capacidade temporária. Erro inesperado usa o
handler 500 existente do Hub. Não há mensagem distinta que revele conversa alheia.

## Exportação e backup

Conversa JSON: `{format:"cat-chat-conversation",version:1,exportedAt,conversation,messages}`.
Markdown: título e seções User/Assistant, com modelo de cada resposta. Conteúdo
é texto fornecido pelo usuário/modelo; o frontend deve sanitizar Markdown/HTML
antes de renderizar. Downloads não são HTML executável do servidor.

`GET /export`: `{format:"cat-chat-backup",version:1,exportedAt,conversations:[...conversation,messages]}`.
Somente persistentes, inclusive arquivadas, sem configurações/credenciais ou
temporários. Limites: 1000 conversas, 10000 mensagens, 10 milhões de caracteres
de conteúdo. Acima disso, exportar conversas separadas ou copiar DATA_DIR offline.
Este V1 entrega exportação, **não um importador/restaurador JSON do chat**.

O backup Cat Study continua V6, com contratos V1–V6 preservados, e não inclui
chat. O export antigo de IA também permanece separado. Para recuperação integral
hoje, parar o serviço e copiar SQLite + uploads de DATA_DIR. O comando de backup
local existente copia o banco integral, incluindo tabelas 008. Não restaurar
esse SQLite em binários anteriores à migração 008.

Backup futuro do Hub deverá versionar um manifesto por módulo e definir
restauração, remapeamento de IDs e consentimentos; não foi implementado neste V1.

## Validação e limites da entrega

`npm run typecheck`, `npm test`, `npm run build` e `npm run test:browser`.
Novos testes em `server/src/chat.test.ts`; PERSONAL_LOCAL ampliado no teste
existente. Testes usam SQLite temporário/em memória e fixture Ollama em loopback,
sem migrar dados pessoais nem instalar/executar modelos reais.

Cobertura: CRUD, busca/paginação Unicode, inputs/Origin/autenticação, proprietário,
migração aditiva e integridade dos dados anteriores, fechar/reabrir banco com
reconstrução do repositório, temporários ausentes do SQLite, limites/expiração,
modelos por conversa, IA OFF, consentimento, streaming, erros/timeout, cancelamento,
disconnect, exclusão ativa, regeneração, exportação, V6 e perfil pessoal local.

Limitações: um processo, scans de busca e exportação JSON limitada, sem restauração
JSON, edição/branching de mensagens, anexos, LU, RAG, web, VS Cat, sincronização ou
UI. Não foi feita validação de inferência Ollama real, Linux ou Docker nesta etapa.

Resultados em 17/11/2026, Windows / Node 24.18.1 / Chrome:

- Typecheck web e servidor aprovados.
- `npm test`: **66 testes de servidor + oito de frontend, 74 aprovados**.
  Destes, 14 verificações estão na nova suíte Cat Chat; PERSONAL_LOCAL recebeu
  verificações adicionais na suíte existente.
- Reabertura do SQLite e leitura em um **processo Node novo**, com banco de
  fixture somente leitura, confirmam persistência independente da memória.
- Build web/servidor e quatro suítes de navegador existentes aprovados.
- Nenhuma dependência, lockfile, migração 001–007 ou componente web alterado.
  O bundle web permaneceu com os mesmos hashes/tamanhos da V3 de base.
- O teste histórico 007 foi limitado explicitamente às migrações 001–007;
  o novo teste 008 verifica a atualização completa e preservação de tabelas,
  esquema/índices, linhas anteriores e integridade/FKs.

## Entrega Frontend — Cat Chat V1 (Expandido e Lateral)

### Arquitetura e reutilização do Shell V3

- **Shell único preservado:** reutilizados `WorkspaceLayout.tsx`, `AppSidebar.tsx`,
  `SidebarTools.tsx`, `tokens.css` e `ModelManagerLauncher.tsx`, sem duplicar o
  shell e sem modificar o backend.
- **Estado único compartilhado (`ChatContext.tsx`):** mantém conversas, mensagens,
  configuração (`/api/chat/settings`), modelos (`/api/chat/models`), rascunho e
  streaming NDJSON sincronizados entre o **Cat Chat Lateral** (coluna direita) e o
  **Cat Chat Expandido** (área central). Expandir recolhe a lateral automaticamente;
  alternar para o modo lateral preserva a conversa ativa sem duplicar threads ou
  solicitações.
- **Independência entre Cat Study AI e Cat Chat:** `AIContext.tsx` e `AIPanel.tsx`
  permanecem dedicados às ações sob demanda sobre seleção do editor Tiptap
  (`/api/ai/*`), enquanto o Cat Chat opera exclusivamente sobre `/api/chat/*`.
  O editor Tiptap permanece integralmente preservado e sem sugestões automáticas.
- **Avaliação do `assistant-ui`:** optou-se por primitives próprias leves em
  React 19 (`ChatPrimitives.tsx`, `ChatMarkdown.tsx`, `CatChatLateral.tsx`,
  `CatChatWorkspace.tsx`) carregadas sob demanda via `AsyncFeature`, adicionando
  **zero dependências externas** ao `package.json` e evitando adaptadores pesados
  para o contrato NDJSON com consentimento por requisição.
- **Renderização segura (`ChatMarkdown.tsx`):** blocos de código com cópia,
  código inline, fórmulas matemáticas inline (`$...$`, `\(...\)`) e em bloco
  (`$$...$$`, `\[...\]`), tabelas GFM, listas, citações e links `http(s)/mailto`
  são convertidos diretamente em elementos React, sem `dangerouslySetInnerHTML`,
  tratando HTML bruto como texto literal contra XSS.

### Medição de bundle (Vite 7.3.8)

| Artefato | Bruto (kB) | Gzip (kB) | Carregamento |
| --- | ---: | ---: | --- |
| `CatChatLateral` JS | 3,35 | 1,26 | Sob demanda (`AsyncFeature`) |
| `CatChatWorkspace` JS | 9,88 | 3,21 | Sob demanda (`AsyncFeature`) |
| `chat` (primitives + Markdown/Math) JS | 19,18 | 6,27 | Sob demanda |
| `chat.css` | 12,88 | 2,44 | Sob demanda |
| Entrada principal (`index.js`) | 303,10 | 94,95 | Inicial |
| Editor compartilhado (`Tiptap`) | 420,43 | 133,64 | Sob demanda |

### Validação Frontend + Backend (Windows / Node 24.18.1 / Chrome)

- `npm run typecheck`: web e servidor aprovados (0 erros).
- `npm test`: **66 testes de servidor + 10 testes de frontend (`76 aprovados`)**,
  incluindo `ChatMarkdown.test.ts`.
- `npm run build` e `npm run test:browser`: **5 suítes de navegador aprovadas**
  (`verify-curriculum.mjs`, `verify-personal-local.mjs`, `verify-model-manager.mjs`,
  `verify-dashboard.mjs` e `verify-cat-chat.mjs`).
- Fluxos validados no navegador: IA OFF sem chamadas de rede, mensagens manuais,
  ativação opt-in e persistência SQLite, criação/renomeação/exclusão/arquivamento,
  busca no histórico, seleção de modelo por conversa, streaming NDJSON,
  cancelamento, regeneração, exportação Markdown/JSON, troca entre modo lateral e
  expandido sem duplicação, responsividade mobile (`390×844` em tela própria sem
  overflow horizontal) e temas claro/escuro.

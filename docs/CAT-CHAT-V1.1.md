# Cat Chat V1.1 — configurações e runtime independentes

Base: `feature/cat-chat-v1` em `1f938eb`, incluindo a interface do Antigravity.
Branch complementar: `refactor/cat-chat-v1.1`. Depende do PR #2, que depende da
V3/PR #1. Nenhuma mudança de shell, CSS, editor ou dados educacionais.

## Problemas corrigidos

- O launcher do Chat abria gerenciamento autorizado por `ai_settings`, exigindo
  ativar CatStudy AI. O gerenciador agora recebe o módulo autorizador.
- Preferências de provedor/persistência apareciam misturadas. A seção carregada
  sob demanda foi preservada: provedor em Configurações → Inteligência artificial,
  persistência/exportação em Configurações → Cat Chat.
- O painel CatStudy continha formulário de provedor. Esse mesmo formulário foi
  reaproveitado nas configurações gerais; no painel resta um atalho para elas.
- O gerenciador duplicava os controles de endpoint/consentimento. Agora consulta
  a autorização salva e gerencia modelos, sem outro formulário de provedor.
- O Chat exigia checkbox por mensagem e regeneração. As ações explícitas Enviar,
  Ctrl+Enter, Gerar resposta e Regenerar confirmam o envio ao provedor já autorizado.
  O backend continua exigindo `consent:true` e todas as verificações anteriores.
- Falhas limpavam o rascunho antes da resposta. Ele só é limpo após sucesso; mensagens
  são reconciliadas com o servidor. Retry usa a mensagem já salva, sem duplicá-la.
- Leitura atrasada de preferências poderia sobrescrever estado mais recente.
  Uma revisão local invalida respostas anteriores à gravação.

## Serviço de modelos compartilhado

`server/src/modules/runtime/model-manager.ts` contém a implementação existente,
extraída com políticas injetadas de leitura/escrita de autorização. Não há segundo
cliente Ollama nem outro gerenciador completo. `ai/model-manager.ts` mantém a API
interna anterior como adaptador de compatibilidade; ChatService injeta seu próprio
repositório. `runtime/routes.ts` compartilha handlers HTTP/streaming dos dois módulos.

Cada módulo deve estar LOCAL_SERVER, com consentimento explícito e endpoint na
allowlist. A autorização do Chat não consulta nem ativa CatStudy AI; a do CatStudy
não ativa o Chat. OFF impede novas operações. Alterar/revogar preferências cancela
downloads do mesmo proprietário **e módulo**, sem cancelar downloads autorizados
pelo outro. O lock por endpoint é comum para impedir operações concorrentes no
mesmo runtime, independentemente do módulo solicitante.

Preservados: proteção SSRF, IP privado/origem exata, redirects bloqueados, seleção
somente de modelos instalados/locais, confirmação de origem/licença e espaço para
download, confirmação de exclusão, limites de transporte/camadas, timeout por falta
de progresso, máximo de duas horas e cancelamento/desconexão. Nenhum download,
inferência ou consulta de runtime ao abrir o gerenciador.

Os modelos pertencem ao host do runtime, não ao navegador nem exclusivamente a
um módulo. Excluir um modelo pode afetar outros clientes; a confirmação continua
avisando isso. Apenas o padrão do módulo solicitante é limpo quando coincide com
o modelo removido. Preferências do outro módulo e modelos históricos de mensagens
não são reescritos; uma geração futura valida novamente os modelos instalados.

## Contratos HTTP

Mantidos `/api/ai/models/*`, `/api/ai/settings`, `/api/chat/settings`,
`/api/chat/models` e os contratos de conversas, mensagens, exportação e geração.
Novos aliases autorizados pelo Chat:

| Método e caminho | Entrada/saída |
| --- | --- |
| GET `/api/chat/models/catalog?q=...` | Catálogo estático `{models}`; sem rede |
| GET `/api/chat/models/runtime` | `{endpoint,version,models,running}`; consulta explícita |
| PUT `/api/chat/models/default` | `{model}` → `{settings,endpoints,provider,supportedModes}` do Chat |
| POST `/api/chat/models/pull` | `{model,requestId,confirm:true,spaceConfirmed:true}` → NDJSON |
| POST `/api/chat/models/pull/cancel` | `{requestId}` → `{ok:true}`, mesmo proprietário/módulo |
| DELETE `/api/chat/models` | `{model,confirm:true}` → `{ok:true}` |

Streams de download mantêm eventos progress `{status,total,completed,percent}`,
done e error `{code,error}`. Erros HTTP mantêm `{error}` e status 400, 401, 403,
404, 409 ou 413 conforme os contratos existentes. Mutações continuam exigindo
Origin válido; não há credenciais/endpoints livres no request de download.

Não houve mudança de esquema nem migração nova; 001–008 permanecem intactas.
Configurações anteriores continuam nas mesmas tabelas. PUT settings mantém sua
semântica anterior: OFF limpa endpoint/modelo/consentimento daquele módulo, sem
apagar conversas. Persistência pode continuar habilitada para chat manual OFF.

## Frontend e estados

O mesmo ModelManager/Launcher recebe `scope="chat"` ou `scope="study"`, faz chamadas
somente aos endpoints daquele módulo e atualiza apenas seu contexto. O nome do
gerenciador identifica o autorizador. Mantidos carregamento sob demanda, componentes
de chat lateral/expandido, responsividade e design do Antigravity.

- OFF: chat manual disponível, sem consultas/geração/download de runtime.
- ON sem modelo: aviso discreto, acesso às configurações, envio de IA desabilitado.
- ON com modelo: modelo selecionável na conversa, envio explícito, streaming/cancel.
- Provedor indisponível: erro seguro, mensagens e rascunho preservados, sem fallback.

Só handlers de ações explícitas fornecem `consent:true`; abrir conversa, alternar
tela, salvar preferências ou recarregar não envia mensagens. O consentimento por
requisição do CatStudy AI sobre seleção foi preservado. Provedor externo, documentos
e pesquisa web continuam fora do escopo e precisarão de autorizações específicas.

`ChatContext` continua orquestrando conversas, mensagens e preferências. Somente o
parser/transporte NDJSON foi extraído para `chat/stream.ts`, sem estado React, com
limites e testes de UTF-8/eventos inválidos; não foram criados stores artificiais.

## Preservação e limites

Conversas persistentes/temporárias, IDs, busca, arquivo, renomeação, exclusão,
regeneração, exportação e modelo por mensagem continuam preservados. O backup V6
do Cat Study não inclui chat. A exportação própria do Chat segue JSON/Markdown;
**exportar não equivale a restaurar automaticamente**. Não existe importador de
conversas nesta etapa; recuperação integral continua pela cópia offline do DATA_DIR.

Nenhuma dependência nova. Não foram modificados Tiptap, notas, currículo, exercícios,
avaliações, uploads, backups, PERSONAL_LOCAL, CSS, WorkspaceLayout, AppSidebar,
CatChatWorkspace ou CatChatLateral. O trabalho local inicial estava limpo; foi criada
branch própria sem stash, reset, clean ou force push.

Continuam as limitações V1: um processo para temporários/locks, busca por scan,
exportação limitada, sem sync, LU, RAG, web ou VS Cat. Ollama real, Linux, Docker,
Safari/iOS e auditoria assistiva completa não foram validados nesta máquina.

## Validação executada (17/11/2026)

Windows, Node 24.18.1, Chrome; bancos e runtimes de fixture em diretórios/portas
temporários. Nenhuma migração ou gravação foi executada no banco pessoal.

- `npm run typecheck`: web e servidor aprovados.
- `npm test`: **70 testes de servidor + 12 de frontend, 82 aprovados**.
- `npm run build`: aprovado para web e servidor.
- `npm run test:browser`: cinco suítes aprovadas — currículo/regressão,
  PERSONAL_LOCAL, modelos, dashboard e Cat Chat.
- As quatro combinações de ativação e endpoints distintos foram verificadas,
  incluindo lock compartilhado e cancelamento sem cruzar proprietário/módulo.
- Consentimento salvo foi confirmado em leitura por um processo Node novo.
  A regressão de mensagens/conversas, migrações, exportação, V6 e loopback passou.
- Navegador confirmou modelos autorizados pelo Chat com CatStudy OFF; ausência de
  checkbox de envio; ON sem modelo bloqueado; erro preservando rascunho; retry,
  regeneração, cancelamento, recarga sem envio automático e chat manual após OFF.
- Parser NDJSON testado com bytes UTF-8 divididos, linha final sem newline,
  entradas inválidas e limites. Markdown/XSS, temas e desktop/mobile passaram.

Durante a iteração, testes detectaram seção de preferências recolhida, títulos de
gerenciadores ambíguos e invalidação excessiva do catálogo após salvar persistência.
Esses problemas foram corrigidos antes da execução final aprovada. A suíte também
foi adaptada à nova localização das preferências e às múltiplas respostas do retry.

## Inventário

- Backend: novos `server/src/modules/runtime/{model-manager,routes}.ts`; adaptador
  de compatibilidade `modules/ai/model-manager.ts`; rotas AI/Chat e ChatService.
- Frontend: App (somente composição de configurações), AIContext/AIPanel,
  ModelManager/Launcher, ChatContext/ChatPrimitives e novo `chat/stream.ts`.
- Testes: `server/src/{chat,model-manager}.test.ts`, novo `chat/stream.test.ts`,
  scripts de navegador de currículo/modelos/Chat e comando test:web em package.json.
- Docs: README, contratos V1, este relatório V1.1, CatStudy AI e roadmap.
- Arquivos excluídos: **nenhum**. O arquivo antigo do gerenciador foi preservado
  como adaptador; sua implementação foi movida, não duplicada.

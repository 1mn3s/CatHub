# Diagnóstico de conexão do Ollama no gerenciador

## Base e causa

Branch `fix/ollama-connection-states`, criada do HEAD local limpo `7c88d9b`
de `fix/model-manager-v2.1`, igual ao remoto após fetch. Complementar ao PR #6,
observado aberto e em rascunho. Não houve descarte, stash, force push ou merge.

O indicador verde dependia de modo LOCAL_SERVER e consentimento, não de uma
resposta do Ollama. Além disso, erros nativos de fetch eram transformados em
mensagem genérica, sem indicar se version, tags ou ps havia falhado.

## Estados apresentados

Configuração e conexão agora são informações independentes no mesmo banner,
com as classes existentes do Antigravity. LOCAL_SERVER é configuração neutra.
Somente **Conectado** recebe a classe verde `is-online`.

| Estado | Significado |
| --- | --- |
| Não verificado | Nenhuma verificação concluída para a configuração atual |
| Verificando | Consultas em andamento, sem lista antiga nem status verde |
| Conectado | As três rotas responderam com metadados válidos |
| Indisponível | A verificação falhou; mensagem informa a rota e o motivo seguro |

Abrir ou trocar módulo/configuração invalida o snapshot. Uma falha não cancelada
em download, escolha de padrão ou exclusão também invalida a evidência anterior;
não preserva um verde possivelmente desatualizado. Cancelamento de gerenciamento
não prova que o serviço caiu. Uma nova verificação pode recuperar o estado.
Não existe monitoramento automático: Conectado representa a última verificação,
não uma promessa de disponibilidade permanente.

Nenhuma consulta de runtime acontece ao abrir a tela. O botão de verificação
permanece desabilitado com IA OFF/sem consentimento. Pesquisar metadados HF
continua independente de inferência, exigindo autorização explícita de rede.
Não são instalados/iniciados serviços ou executados modelos como teste.

## Contrato e classificação de falhas

GET `/api/chat/models/runtime` e `/api/ai/models/runtime` preservam o payload
de sucesso, acrescentando `connection: "connected"` e `compatibility`.
Falhas diagnosticadas retornam HTTP 409 com apenas:

```json
{
  "error": "/api/tags: O Ollama respondeu com erro HTTP. Confira o serviço e as permissões do runtime. HTTP 503.",
  "code": "HTTP_ERROR",
  "path": "/api/tags",
  "httpStatus": 503
}
```

`path` é uma das três constantes ou null quando o bloqueio precede a rede.
`httpStatus` só aparece em erro HTTP. Códigos:

| Código | Diagnóstico / orientação |
| --- | --- |
| CONNECTION_REFUSED | ECONNREFUSED identificado na causa conhecida; conferir serviço e porta |
| TIMEOUT | Prazo esgotado; conferir conexão com o dispositivo e firewall |
| HTTP_ERROR | Status HTTP não bem-sucedido, sem repassar o corpo recebido |
| INVALID_RESPONSE | JSON/schema/limites inválidos; conferir se a porta é do Ollama |
| VERSION_INCOMPATIBLE | Versão prerelease não aprovada ou aviso de baseline HF |
| ENDPOINT_UNAUTHORIZED | Origem não aceita pela validação/allowlist; nenhuma chamada feita |
| AI_OFF | Módulo OFF ou sem consentimento; nenhuma chamada feita |
| UNAVAILABLE | Outra falha de transporte, inclusive redirect recusado; sem inventar a causa |
| CANCELLED | Verificação abortada pelo solicitante |

Não são copiados erro bruto, stack, URL de redirect, corpo HTTP ou valores de
ambiente. ECONNREFUSED só é informado quando existe o código correspondente;
uma conexão encerrada inesperadamente não é apresentada como porta recusada.
Mensagens orientam conferir o dispositivo que executa o backend/Ollama. Em uma
instalação remota, `127.0.0.1` refere-se à máquina do backend, não ao navegador.

Primeiro verifica `/api/version`; com versão estável válida, consulta `/api/tags`
e `/api/ps` em paralelo. A primeira falha observada identifica sua rota; não é
um relatório de todas as falhas simultâneas. As demais consultas são abortadas
ao terminar/falhar. Um prazo combinado cobre headers e corpo: até 10 segundos,
respeitando um CATSTUDY_AI_TIMEOUT_MS menor (mínimo 50 ms). JSON limitado a 1 MB,
no máximo 256 itens por lista, sem carregar pesos.

O adapter Ollama existente ganhou modo estrito de validação para a verificação
de tags. Seus consumidores anteriores preservam o modo padrão e a filtragem de
modelos remotos/cloud. `/api/ps` rejeita lista ou registros estruturalmente
inválidos em vez de transformar uma resposta incorreta em lista vazia saudável.

## Conectividade, compatibilidade e instalação

Versão precisa ter forma numérica major.minor.patch; prereleases não são aprovadas
por esta política conservadora. Versões estáveis anteriores a 0.30.0 podem estar
**conectadas** e continuar usando Library. São incompatíveis especificamente
com a política HF, retornando `huggingFaceSupported: false` e um aviso seguro
`compatibility: { code: "VERSION_INCOMPATIBLE", path: "/api/version", message }`.
A interface mostra o aviso e bloqueia seleção HF para instalação. A baseline
HF 0.30.0+ da V2.1 não foi reduzida nem imposta retroativamente à Library.

Instalar exige snapshot conectado e consentimento na UI. Mesmo uma chamada
direta à API de pull repete version/tags/ps no servidor, com autorização e
endpoint revalidados, antes de `/api/pull`. Uma falha impede o download.
Confirmar licença, espaço e origem continua obrigatório; HF mantém revalidação
de revisão/arquivo/digest. Pós-pull ainda verifica instalação em `/api/tags`.
Um serviço pode cair depois do preflight: a própria requisição de pull continua
tratando essa falha, sem fallback externo ou sucesso fictício.

Preservados allowlist exata, proteção contra SSRF/DNS, bloqueio de redirects,
omissão de credenciais upstream, autenticação/proprietário PERSONAL_LOCAL e
middleware de Origin. Não foi criado outro cliente Ollama, banco ou runtime.

## Testes e preservação

- `npm run typecheck`: aprovado para web e servidor.
- `npm test`: **91 servidor + 14 frontend = 105 aprovados**.
- `npm run build`: aprovado para web e servidor.
- `npm run test:browser`: seis suítes aprovadas com Chrome local em Windows,
  bancos temporários e fixtures; currículo/editor, PERSONAL_LOCAL, gerenciador
  legado, dashboard, Chat e gerenciador V2.
- Nova suíte de diagnóstico: serviço indisponível, porta realmente recusada
  em origem sem conexão reaproveitada, timeout, version OK/tags HTTP 503,
  ps inválido, tags inválido, JSON inválido, prerelease incompatível, redirect,
  todos OK, recuperação, baseline antiga, IA OFF, endpoint não autorizado e
  instalação recusada quando o preflight falha. Corpos secretos não vazam.
- Browser V2: Não verificado sem verde e instalação bloqueada, Verificando
  sem verde durante requisição retida, Conectado após sucesso, Indisponível
  após HTTP 500 com `/api/version`, instalação bloqueada e recuperação após
  nova verificação. Continua cobrindo catálogo HF com IA OFF, isolamento
  Chat/Study, consentimento, download/cancelamento, temas e mobile.
- Fixtures antigas com versões artificiais `fixture-1`/`fixture-chat` passaram
  a declarar `0.30.0`; não simulam mais versão de protocolo inválida como sucesso.

Nenhuma migração, dado pessoal, backup, editor, shell, layout geral, CSS ou
dependência foi alterado. Nenhum arquivo excluído. Não houve download real de
pesos, instalação/inicialização de Ollama ou inferência real. A disponibilidade
de um Ollama físico não foi pressuposta: esta entrega valida fixtures.

## Arquivos e bundle

Criados `runtime/connection.ts`, `runtime-connection.test.ts` e este relatório.
Alterados gerenciador/rotas de runtime, tipos/adapter Ollama, ModelManager,
tipo Runtime em InstalledModels, texto de orientação HF e fixtures/scripts de
testes. Não há mudança visual geral nem nova folha de estilos.

Build Vite final em kB bruto/gzip, comparado ao registro da base V2.1:

| Chunk | Base 7c88d9b | Correção |
| --- | --- | --- |
| Entrada principal | 303,70 / 95,18 | 303,70 / 95,18 |
| ModelManager | 24,36 / 8,08 | 25,25 / 8,33 |
| HuggingFaceCatalog lazy | 11,22 / 3,83 | 11,25 / 3,84 |
| CSS ModelManager | 11,76 / 2,27 | 11,76 / 2,27 |
| Editor compartilhado | 420,43 / 133,64 | 420,43 / 133,64 |

As variações arredondadas não representam uma otimização planejada. Recomenda-se
revisar este PR complementar sobre #6, sem merge automático, e revalidar após
qualquer integração ou retarget da cadeia anterior.

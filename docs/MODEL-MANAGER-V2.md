# Model Manager V2 — Hugging Face + Ollama

> Registro da V2 original. A [estabilização V2.1](ESTABILIZACAO-MODEL-MANAGER-V2.md)
> atualiza o consentimento do catálogo: metadados públicos podem ser pesquisados
> com IA OFF mediante autorização explícita de rede, sem autorizar instalação ou
> inferência. Também documenta a integração da interface do PR #5.

## Base, dependências e escopo

Branch `feature/model-manager-v2`, baseada em `refactor/cat-chat-v1.1` no commit
`076dc93`. Inspeção/fetch em 17/11/2026 confirmou a cadeia ainda aberta:
PR #3 → #2 → #1 → main (`a8311f8`). O PR desta etapa compara contra a V1.1;
depois da integração das dependências, retarget e revisar o diff.

O gerenciador existente agora oferece Ollama Library, Hugging Face e Modelos
instalados. Não é outro chat, cliente Ollama, runtime ou aplicação LU. A lista de
instalados continua acessível durante a pesquisa; apenas o catálogo muda conforme
a fonte. Interface funcional mínima para posterior refinamento do Antigravity.

## O que pode ser instalado

- Ollama Library: fluxo anterior preservado, identificadores oficiais simples
  `nome:tag`, progresso, confirmação, cancelamento, exclusão e padrão opcional.
- Hugging Face: somente repositórios públicos **não gated**, GGUF conversacional
  em arquivo único na raiz, com revisão SHA-1 do repositório e SHA-256 LFS do
  arquivo fornecidos pelo Hub. Não baixa nem executa código do repositório.
- Exige `pipeline_tag=text-generation`, metadados GGUF com chat template e
  arquitetura da lista conservadora: llama, qwen2, qwen3, gemma, gemma2, gemma3,
  phi3. O template é apenas identificado; Cat Hub não o executa.
- Quantização é inferida do nome do arquivo e limitada aos rótulos explicitamente
  aceitos em `hugging-face.ts` (Q2/Q3/Q4/Q5/Q6/Q8 usuais, IQ usuais, F16/BF16/F32).
  Sem rótulo reconhecido, revisão ou digest: indisponível para instalar.
- Arquivos em subpastas, shards/splits, mmproj, adapter/LoRA, VAE/FLUX/difusão e
  formatos Safetensors, bin/PT/CKPT não são instalados por este fluxo. Formatos
  encontrados são exibidos; ausência de GGUF ou incompatibilidade é explícita.
- Licença identificada vem do model card, como informação declarada, não auditoria
  jurídica. Ausência bloqueia instalação. Usuário deve abrir o card e confirmar
  origem/licença; repositórios gated/privados exigem resolver termos no HF e
  continuam indisponíveis nesta versão. Não são usados tokens ou chaves SSH.
- Repositórios contendo arquivos raiz `template`, `system` ou `params` são
  bloqueados para revisão separada: o protocolo HF/Ollama pode consumi-los como
  auxiliares. Nenhum auxiliar é instalado silenciosamente pelo Cat Hub.

Isso combina metadados do Hub, estrutura de arquivos, digest/revisão e regras
próprias, em vez de confiar somente em tags do autor ou extensão. **Não é auditoria
binária do GGUF nem garantia de suporte arquitetural na versão exata do runtime**.
Ollama continua responsável por interpretar o arquivo e informar falhas.

## Identificador e versão do runtime

O protocolo aceita `hf.co/autor/repositorio:quantizacao`. Para evitar a escolha
implícita de outra variante, Cat Hub usa a forma oficial com **nome completo do
arquivo**: `hf.co/autor/repositorio:Modelo-Q4_K_M.gguf`.

A integração consulta `/api/version` antes do pull HF e exige versão estável
0.30.0 ou superior. Essa é uma baseline conservadora **do Cat Hub**, escolhida
para esta entrega; não afirma que suporte HF começou na 0.30.0. Versões anteriores,
desconhecidas e prereleases são bloqueadas neste fluxo, sem afetar a Library.
`/models/runtime` informa `huggingFaceSupported` e `huggingFaceBaseline`.

Antes de instalar, metadados são buscados novamente **sem usar o cache**, comparando
revisão, nome e SHA-256 com a escolha apresentada. Mudança exige nova seleção.
O arquivo solicitado ao Ollama é exatamente aquele nome, nunca uma URL arbitrária,
quantização implícita, Modelfile ou comando shell. Não existe fallback de formato.

**Limite de confiança:** a referência HF/Ollama não é pinada por commit nesta API.
O `main` remoto pode mudar entre a revalidação e o pull. Cat Hub não lê os pesos
armazenados pelo Ollama nem prova seu SHA-256 após download. O runtime e a integração
HF são fronteiras de confiança; a verificação de metadados não é uma garantia
criptográfica ponta a ponta. Não anunciar snapshot imutável ou download auditado.
Redirects/CDNs internos do download pertencem ao Ollama; Cat Hub só controla sua
conexão com o runtime aprovado e as consultas diretas de metadados.

## APIs implementadas

Prefixos equivalentes por autorizador: **`/api/chat`** e **`/api/ai`**. Cada módulo
usa suas próprias preferências e consentimento salvos. OFF bloqueia busca, detalhes
e pull antes de qualquer chamada HF/runtime. A ativação do Chat não ativa CatStudy.
Middleware autenticado, PERSONAL_LOCAL/loopback e Origin das mutações preservados.

| Método e sufixo | Entrada | Saída |
| --- | --- | --- |
| POST `/models/hugging-face/search` | `{query,author?,networkConsent:true}` | `{models:[{repository,modelCard}]}` |
| POST `/models/hugging-face/details` | `{repository,hardware?,networkConsent:true}` | Metadados, formatos, arquivos e estimativas |
| POST `/models/pull` | corpo HF abaixo ou corpo Library anterior | NDJSON progress/done/error |
| GET `/models/runtime` | — | endpoint, versão, capacidades e instalados/em execução |
| PUT `/models/default` | `{model}` | preferências do módulo, só modelo instalado |
| DELETE `/models` | `{model,confirm:true}` | `{ok:true}` |
| POST `/models/pull/cancel` | `{requestId}` | `{ok:true}`, mesmo dono/módulo |

Busca não consulta detalhes de cada resultado automaticamente. Envia somente
query (1–100 caracteres) e author opcional (até 50), com limite de 20 resultados,
sem seguir páginas adicionais. O termo pode conter autor/repositório; author
é um filtro separado. Não são enviados perfil de hardware, notas ou mensagens.

Detalhes retornam `repository`, `revision`, `license|null`, `gated`, `private`,
`modelCard`, `architecture|null`, `formats`, `runtime:"ollama"`, `executionEndpoint`
e `files`. Cada arquivo inclui `filename`, `quantization|null`, `size|null`,
`sha256|null`, `identifier|null`, `installable`, `reasons` e `estimate`.
Motivos são códigos estáveis, como `restricted_repository`, `license_missing`,
`quantization_unknown`, `chat_compatibility_unknown`, `filename_unsupported`,
`not_single_chat_weights`, `unverified_revision_or_digest` e
`auxiliary_files_require_separate_review`.

Exemplo de pull (todos os dados da seleção devem vir de detalhes revisados):

```json
{
  "source": "hugging-face",
  "model": "hf.co/autor/repositorio:Modelo-Q4_K_M.gguf",
  "selection": {
    "repository": "autor/repositorio",
    "revision": "SHA1 de 40 caracteres hexadecimais",
    "filename": "Modelo-Q4_K_M.gguf",
    "sha256": "SHA256 LFS de 64 caracteres hexadecimais"
  },
  "hardware": {"runtimeEndpoint":"http://127.0.0.1:11434","ramGiB":16,"vramGiB":8,"freeDiskGiB":30,"gpu":"GPU informada pelo usuário"},
  "networkConsent": true,
  "licenseConfirmed": true,
  "confirm": true,
  "spaceConfirmed": true,
  "requestId": "UUID"
}
```

Os placeholders de hash acima são explicativos, não inputs válidos. O tamanho
total do identificador deve caber no limite existente de 160 caracteres. Não
aceita porta, usuário/senha, query/fragmento, `%`, traversal, subpastas ou outro
domínio na referência. Enviar `hf.co/...` no fluxo Library é rejeitado; é preciso
usar a seleção HF verificada e todas as confirmações.

O servidor mantém uma operação de modelos por endpoint, compartilhada entre
módulos. Confirma progresso com bytes validados, timeout sem progresso, máximo
de duas horas e cancelamento/desconexão como na V1.1. Após sucesso HF consulta
`/api/tags`; só emite done se o identificador aparece instalado. Não chama chat,
generate ou carregamento de modelo; padrão continua opcional e separado.
Retomada é uma nova solicitação confirmada e depende das camadas mantidas pelo
Ollama; não há retry/download em segundo plano.

Erros antes do stream: `{error}` com 400 (input), 401/403 (auth/Origin), 404
(modelo inexistente), 409 (OFF/restrito/runtime/falha), 413 (metadados excessivos),
429 (rate limit/capacidade). Depois de iniciar stream: evento error sem done,
códigos VALIDATION, CANCELLED, TIMEOUT, INSTALLATION ou os códigos do transporte
Ollama já existentes. Erros brutos do provedor e credenciais não são refletidos.

## Consultas externas e limites

Host direto fixo **`https://huggingface.co`**. Paths construídos exclusivamente
para `/api/models?search=...&limit=20&full=true&author=...` e
`/api/models/autor/repositorio?blobs=true`. O cliente não fornece URL de upstream.
Links do card são construídos nesse mesmo host; links arbitrários do card não
são utilizados para fetch. Redirects bloqueados, `credentials:omit`, sem tokens,
cookies ou Authorization, mesmo que existam credenciais HF no ambiente.

- Timeout 8 segundos, no máximo 4 consultas externas simultâneas no processo.
- Corpo de metadados até 2 MB; repositório até 1024 siblings; pesquisa até 20 itens.
- Cache normalizado apenas em memória: 64 entradas, TTL 60 segundos. Sem pesos,
  README bruto, cache de disco ou blobs. A instalação revalida sem cache.
- Até 20 consultas por proprietário/minuto e 100 no processo/minuto, incluindo
  consultas servidas do cache e revalidações. Registros de budget limitados a 1000;
  expiração/limpeza ocorre na próxima consulta. Sem paginação externa automática.
- Abrir gerenciador, mudar fonte ou digitar não chama HF. Pesquisar/Detalhes/
  Atualizar são ações explícitas; Baixar autoriza revalidação e download separados.

## Hardware e dispositivo

Primeira versão usa somente perfil **manual**, não detecção automática. `hardware`
é opcional, identifica obrigatoriamente `runtimeEndpoint` igual ao endpoint salvo
e aceita ramGiB, vramGiB, freeDiskGiB (0–100000) e gpu textual (até 120 caracteres).
Perfil de outro host é rejeitado; nunca se usa RAM/VRAM do navegador como se fosse
do servidor. O perfil não é persistido nem enviado ao HF/Ollama.

Estimativas de referência, em bytes: memória = pesos × 1,3 + 512 MiB; disco livre
recomendado = pesos × 1,15 + 256 MiB. Não calculam KV cache exato, contexto,
arquitetura completa, camadas compartilhadas, drivers nem offload real.

- **Provavelmente adequado**: estimativa cabe em 80% da VRAM informada e há ao
  menos 512 MiB RAM de apoio.
- **Pode exigir RAM/offload**: cabe na soma informada RAM+VRAM, fora do primeiro caso.
- **Provavelmente pesado**: excede essa soma.
- **Compatibilidade desconhecida**: tamanho ou memória não informados.

Download e estimativa de memória aparecem separados. Espaço manual conhecido
insuficiente bloqueia o pull; tamanho desconhecido aparece como tal e exige
confirmação manual de espaço, sem garantia. Alterar perfil invalida a estimativa
da UI até atualizar os detalhes. Nenhum desses rótulos garante funcionamento.

## Dados e preservação

Não há mudança de esquema: migrações 001–008, preferências, histórico e backup V6
intactos. Pesos ficam no dispositivo/cache do Ollama, não no Git, Cat Hub ou
backup padrão. Não são sincronizados entre computadores. Perfil manual da UI se
perde ao fechar o catálogo; configurações de provedor/padrão continuam persistidas.

Instalados identificam runtime, identifier, executionEndpoint, origin e quantization.
Origem HF/quantização são pistas inferidas do identificador; a API de listagem
Ollama não prova procedência. Outros modelos mostram origem desconhecida, sem
atribuir falsamente uma importação local à Library. O padrão salvo mantém o
identificador HF completo; mensagens continuam registrando seu modelo efetivo.

## Arquivos e bundle

Novos: `server/src/modules/runtime/{hugging-face,hardware}.ts`,
`server/src/hugging-face.test.ts`, `web/src/features/ai/HuggingFaceCatalog.tsx`,
`scripts/verify-model-manager-v2.mjs` e este documento.
Modificados: `runtime/{model-manager,routes}.ts`, adaptador `ai/model-manager.ts`,
`web/src/features/ai/ModelManager.tsx`, `package.json` (script browser) e README.
Arquivos excluídos: nenhum. Sem dependências novas ou alterações de chat/layout,
editor, conteúdo pessoal, autenticação, migrações, uploads ou backup.

Builds com as mesmas dependências, Vite 7.3.8 / Node 24.18.1 / Windows:

| Chunk | V1.1 bruto / gzip (kB) | V2 bruto / gzip (kB) |
| --- | ---: | ---: |
| Entrada principal | 303,65 / 95,16 | 303,65 / 95,16 |
| ModelManager | 10,02 / 3,75 | 12,27 / 4,46 |
| HuggingFaceCatalog (novo, lazy) | — | 5,42 / 2,13 |
| Editor compartilhado | 420,43 / 133,64 | 420,43 / 133,64 |

Novo código visual fica sob demanda nas configurações; hashes da entrada mudam
por referências de chunks, mas os tamanhos arredondados permanecem iguais.
Não houve biblioteca pesada ou SDK adicional.

## Validação e limites

`npm run typecheck`, `npm test`, `npm run build`, `npm run test:browser`.
Testes novos usam metadados fixtures e Ollama simulado; não baixam pesos reais
nem executam inferência. O teste de navegador usa preload **somente no teste**
para interceptar o host HF e direcioná-lo à fixture loopback; não existe override
de endpoint HF na aplicação de produção. Bancos/diretórios temporários são
validados antes da limpeza; dados pessoais não foram abertos ou migrados.

Casos cobertos: OFF, Chat ON com Study OFF, busca/detalhes, inexistente, gated,
licença ausente, quantização ausente, tamanho desconhecido, formatos incompatíveis,
auxiliares, digest/revisão alterados, IDs maliciosos/SSRF/redirect, cache/limites,
timeout/cancelamento, hardware de outro host/disco insuficiente, pull concluído,
default/exclusão, runtime indisponível, confirmação explícita e mobile.

Limites materiais: GGUF é candidato conservador; sem validação binária própria,
pinning de commit no download ou prova final de hash. Sem gated/privados, shards,
auxiliares, arquitetura/quantização fora da lista ou detecção automática de hardware.
Não foi realizado pull real de modelo pequeno: exigiria runtime disponível e
consentimento específico; nenhum modelo real foi instalado nesta etapa.
Linux/Docker/macOS, GPU física e diferentes versões reais do Ollama seguem sem
validação prática. A interface funcional aguarda refinamento visual do Antigravity.

Resultados executados em Windows / Node 24.18.1 / Chrome:

- `npm run typecheck`: web e servidor aprovados.
- `npm test`: **81 testes de servidor + 12 frontend = 93 aprovados**.
  A nova suíte HF tem 11 verificações, incluindo os cenários integrados de API.
- `npm run build`: web e servidor aprovados.
- `npm run test:browser`: **seis suítes aprovadas**, incluindo a nova V2.
- Após os últimos ajustes de estimativa/procedência, os cenários de navegador
  dos gerenciadores V1.1 e V2 foram repetidos e aprovados. Captura mobile
  `artifacts/model-manager-v2-mobile.png` inspecionada visualmente, fora do Git.
- Permaneceram sem diff em relação à base: migrações, backups, editor, shell,
  componentes do Chat, credenciais/perfil e lockfile. Nenhum peso foi gravado no Git.

Na iteração de UI, a busca foi convertida de form para ação explícita para evitar
formulários aninhados dentro das configurações; a verificação de runtime limpa
o snapshot anterior antes da nova consulta, evitando mostrar disponibilidade
antiga ao mesmo tempo que uma falha atual.

## Referências oficiais consultadas

- [HF: GGUF com Ollama](https://huggingface.co/docs/hub/ollama): identificadores,
  tags por quantização/arquivo e comportamento de auxiliares template/system/params.
- [HF Hub API](https://huggingface.co/docs/hub/api) e
  [OpenAPI](https://huggingface.co/.well-known/openapi.json): contratos de consulta.
  Os endpoints públicos de busca/model info também foram consultados diretamente
  para verificar o formato de siblings/LFS/gguf; sem baixar pesos.
- [Ollama: API pull](https://docs.ollama.com/api/pull.md): POST /api/pull e progresso.
- [Ollama 0.30 e GGUF](https://ollama.com/blog/improved-performance-and-model-support-with-gguf):
  referência para a baseline conservadora escolhida, sem promessa de compatibilidade universal.

## Entrega Visual Frontend — Catálogo e Cards V2 (Antigravity)

Branch: `feature/model-manager-v2-ui`, baseada em `feature/model-manager-v2` (`b3565e4`).

- **Escopo estrito preservado:** interface disponível exclusivamente em
  `Configurações > Inteligência artificial > Modelos` (`IA · Modelos` e
  `Cat Chat · Modelos`), sem catálogo dentro da conversa, sem alterar o backend
  do Codex e sem modificar `WorkspaceLayout.tsx`.
- **Layout e filtros:** busca no topo, abas `Ollama Library`, `Hugging Face` e
  `Modelos instalados`, filtros por **tarefa**, **tamanho** e **compatibilidade
  estimada** (alimentada pelo perfil manual de hardware do runtime).
- **Cards de Modelo e Painel de Detalhes:** cada card apresenta Nome, Autor,
  Tipo, Quantização, Tamanho, Licença, Compatibilidade estimada, Origem e ação
  de instalação/detalhes/padrão/exclusão. Na inspeção, o painel de detalhes fica
  lado a lado no desktop e empilhado no mobile (`<= 840 px`), sem overflow
  horizontal.
- **Testes e bundle:**
  - `npm run typecheck`: web e servidor aprovados (0 erros).
  - `npm test`: **81 testes de servidor + 14 de frontend (`95 aprovados`)**,
    incluindo `modelCatalogUtils.test.ts`.
  - `npm run build` e `npm run test:browser`: **6 suítes de navegador aprovadas**
    (`verify-curriculum.mjs`, `verify-personal-local.mjs`,
    `verify-model-manager.mjs`, `verify-dashboard.mjs`, `verify-cat-chat.mjs` e
    `verify-model-manager-v2.mjs`).
  - Entrada principal mantida em `303,70 kB / 95,17 kB gzip`; `ModelManager`
    (`24,29 kB / 8,00 kB gzip`), `HuggingFaceCatalog` (`10,40 kB / 3,59 kB gzip`)
    e `ModelManager.css` (`11,76 kB / 2,27 kB gzip`) carregados sob demanda.

# Model Manager V2.1 — estabilização e integração

## Base e auditoria Git

Inspeção em 17/11/2026. Árvore local limpa em `feature/model-manager-v2-ui`,
HEAD `bf1f860b17d49eb3f5e3b246a9b6c1f636b4fca0`, idêntico ao remoto após fetch.
Criada `fix/model-manager-v2.1` diretamente desse HEAD, sem merge, stash,
reset, descarte de arquivos ou force push. O commit do Antigravity foi preservado.

| PR | Base | Head validado | Estado observado |
| --- | --- | --- | --- |
| [#1](https://github.com/1mn3s/Catstudy/pull/1) Workspace V3 | main (`a8311f8`) | `e0bd21d` | Aberto, rascunho, mergeable/CLEAN |
| [#2](https://github.com/1mn3s/Catstudy/pull/2) Cat Chat V1 | refactor/catstudy-lean-dashboard-v3 | `1f938eb` | Aberto, rascunho, mergeable/CLEAN |
| [#3](https://github.com/1mn3s/Catstudy/pull/3) Cat Chat V1.1 | feature/cat-chat-v1 | `076dc93` | Aberto, rascunho, mergeable/CLEAN |
| [#4](https://github.com/1mn3s/Catstudy/pull/4) Model Manager V2 | refactor/cat-chat-v1.1 | `b3565e4` | Aberto, rascunho, mergeable/CLEAN |
| [#5](https://github.com/1mn3s/Catstudy/pull/5) Interface V2 | feature/model-manager-v2 | `bf1f860` | Aberto, rascunho, mergeable/CLEAN |

Cada head contém a base anterior. O diff exclusivo do #5 é o commit `bf1f860`
de cards, filtros, detalhes, estilos e testes de UI. Esta etapa contém somente
estabilização sobre #5, sem repetir os commits da cadeia no diff complementar.
Mergeable é o resultado do GitHub na consulta, não garantia de integração futura.

## Problemas encontrados e correções

1. **Catálogo HF exigia inferência ativada.** Search/details chamavam a mesma
   autorização usada para instalar. Agora os POSTs de metadados exigem sessão
   válida (ou proprietário PERSONAL_LOCAL), Origin válido e `networkConsent: true`
   por requisição, sem exigir modo LOCAL_SERVER. Não alteram configurações de IA.
   Uma caixa desmarcada por padrão autoriza a rede apenas durante a tela aberta.
   Abrir, trocar a fonte, digitar ou marcar a caixa não dispara consulta externa;
   pesquisar/detalhar/atualizar são ações explícitas.
2. **Filtro de tarefa ignorado em cards HF não inspecionados** quando havia
   filtro de tamanho/compatibilidade. O filtro de tarefa continua aplicado.
   Tamanho/compatibilidade desconhecidos permanecem visíveis até inspeção,
   sem disparar uma requisição por card nem fingir que foram calculados.
3. **Refresh de metadados descartava a quantização selecionada.** Mantém o
   arquivo escolhido quando ainda existe no mesmo repositório; troca de repo
   ou remoção do arquivo volta ao primeiro arquivo da resposta.
4. **Library podia informar sucesso sem confirmar instalação.** Tanto Library
   quanto HF agora verificam a presença em `/api/tags` após o sucesso do pull;
   ausência resulta em evento `INSTALLATION`, nunca `done`.
5. **Janela entre preflight HF e pull.** A autorização e o endpoint são novamente
   conferidos depois da consulta da versão e imediatamente antes do pull.
   A revogação também continua abortando a operação pelo controlador existente.
6. **Linha NDJSON completa excessiva escapava do limite por bloco.** O limite
   de 64.000 caracteres agora cobre linhas completas e buffers parciais. Os
   limites totais de transporte permanecem: 8 MB para pull, 512 KB para geração.
7. **Informação verificável pouco visível.** Detalhes mostram revisão completa,
   SHA-256 LFS do arquivo selecionado e disponibilidade do chat template.
   O template recebido não é executado pelo Hub.

O Hermes solicitado **não era bloqueado pelo validador** com os metadados
observados. Nenhuma regra de arquitetura, quantização, arquivo, licença,
repositório restrito ou digest foi relaxada para fazê-lo passar.

## Separação de permissões e contratos

As rotas continuam disponíveis nos dois namespaces independentes:
`/api/chat/models/...` e `/api/ai/models/...`.

| Ação | Condições | Efeito |
| --- | --- | --- |
| GET catalog | Autenticação/proprietário local | Snapshot local da Library; sem consulta externa |
| POST hugging-face/search | Origin + `networkConsent: true` + query válida; author opcional | Metadados públicos, inclusive com IA OFF |
| POST hugging-face/details | Origin + `networkConsent: true` + repository válido; hardware opcional | Metadados públicos/estimativa, inclusive OFF |
| GET runtime | LOCAL_SERVER e consentimento do módulo + endpoint aprovado | `/api/version`, `/api/tags`, `/api/ps`; sem carregar modelo |
| POST pull | Runtime autorizado + confirmações de origem/licença/espaço | Download explícito no dispositivo do Ollama |
| Inferência | Consentimento e configuração independentes de Chat/Study + envio explícito | Geração pelo provedor existente |

Search/details mantêm os corpos descritos em [MODEL-MANAGER-V2.md](MODEL-MANAGER-V2.md).
`details` adiciona `chatTemplateAvailable: boolean`. `executionEndpoint` é somente
o endpoint configurado como referência para o perfil manual; **não comprova**
disponibilidade ou autorização do runtime. A consulta não o acessa. Hardware,
quando enviado, deve identificar esse endpoint. Sem hardware, a estimativa é
desconhecida. A seleção para instalar permanece desabilitada na UI com IA OFF.

Sem consentimento de rede: 400, sem chamada externa, mesmo se há cache. Sem
autenticação no modo autenticado: 401; Origin ausente/inválido: 403. Runtime
OFF: gerenciamento continua 409. Erros e eventos de pull preservam o contrato
V2 (`progress`, `error`, `done`), com `INSTALLATION` em pós-verificação negativa.

O cache contém apenas metadados públicos normalizados, nunca preferências,
mensagens ou autorizações. Consentimento é verificado antes de servir cache.
Limites por proprietário (20/minuto) e processo (100/minuto), 64 entradas/60 s,
4 consultas simultâneas, 8 s de timeout e 2 MB por resposta foram preservados.
Nenhum token ou endpoint HF configurável foi adicionado. Redirects dos requests
do Hub são recusados; redirects internos de download do Ollama continuam fora
do controle do Hub. Nenhuma URL arbitrária nem comando shell é aceito.

## Hermes 3: consulta real somente de metadados

A instrução desta etapa autorizou consultas públicas de metadados. Foram
consultados search com `author=bartowski` e model info com `blobs=true`, sem
tokens, sem baixar pesos e sem enviar notas/conversas.

| Campo | Resultado observado |
| --- | --- |
| Repositório | `bartowski/Hermes-3-Llama-3.2-3B-GGUF`, encontrado na pesquisa |
| Acesso | Público, `private=false`, `gated=false` |
| Arquivo | `Hermes-3-Llama-3.2-3B-Q4_K_M.gguf`, único arquivo raiz selecionado |
| Quantização | `Q4_K_M` |
| Tamanho declarado | 2.019.374.176 bytes, aproximadamente 2,02 GB / 1,88 GiB |
| Licença declarada pelo card | `llama3`; usuário deve conferir os termos na origem |
| Arquitetura / tarefa | `llama` / `text-generation` |
| Chat template | Presente nos metadados GGUF |
| Revisão | `aa0b91e1dd59f2fb0d9bf8cda7e167b86b8655a2` |
| SHA-256 LFS | `2e220a14ba4328fee38cf36c2c068261560f999fadb5725ce5c6d977cb5126b5` |
| Resultado | Candidato instalável pelas regras atuais; zero motivos de bloqueio |

Snapshot público reduzido em `server/src/fixtures/hermes-3-hf-metadata.json`;
testes normais usam esse arquivo offline. A regressão também remove o template
e confirma o bloqueio. Licença declarada e template não comprovam os bytes
GGUF nem compatibilidade física. Revisão/digest/arquivo são revalidados sem
cache antes do pull, mas `hf.co` não fixa o download ao commit nessa API nem
oferece ao Hub prova final dos bytes armazenados. Essa limitação V2 permanece.

## Ollama e teste físico

A documentação oficial HF admite `hf.co/autor/repo:quantizacao` e nome completo
do arquivo como tag. Mantida a segunda forma para selecionar o arquivo exato;
não são aceitos formatos arbitrários, shards, auxiliares ou URLs. `/api/pull`
continua recebendo somente `{ model, stream: true }` pelo cliente compartilhado.
A baseline **de política do Cat Hub** permanece Ollama estável 0.30.0+, sem
alegar ser a primeira versão do Ollama que suporta HF. A versão do runtime é
consultada no preflight de instalação, inclusive no fixture.

O probe de `http://127.0.0.1:11434/api/version`, com timeout de 3 s, não obteve
resposta nesta máquina. Não houve descoberta de hosts na LAN nem leitura de
configurações/dados pessoais. Versão física e dispositivo efetivo não foram
confirmados. Instalação real, inferência curta/cancelamento e uso offline real
**permanecem pendentes**. Não foram baixados pesos, excluídos modelos pessoais
ou alterado o modelo padrão pessoal. Um futuro teste físico requer apresentar
runtime, modelo, licença, download/disco estimados e obter confirmação antes
do download. Nenhuma inferência real foi executada nesta etapa.

## Frontend e manutenção

Extraída somente a listagem `InstalledModels.tsx`: apresentação sem estado
próprio, recebendo snapshot, perfil e callbacks. O coordenador mantém as ações,
cancelamento, confirmações e configurações; não existe estado duplicado.
ModelManager fica menor com a extração da listagem. Catálogo e filtros continuam
locais ao fluxo existente; extrair todos os blocos sugeridos aumentaria a
superfície de props sem uma redução proporcional de complexidade nesta etapa.

Preservados CSS, cards, detalhes, tema claro/escuro, filtros, mobile e layout
do Antigravity. O catálogo HF continua lazy. Nenhuma dependência adicionada.

## Validação executada

- `npm run typecheck`: web/servidor aprovados.
- `npm test`: 84 testes de servidor + 14 frontend = **98 aprovados**.
- `npm run build`: web/servidor aprovados; repetido pelo script de navegador.
- `npm run test:browser`: seis suítes com Chrome local em Windows e bancos
  temporários: currículo/editor, PERSONAL_LOCAL, gerenciador legado, dashboard,
  Cat Chat e Model Manager V2. Nenhum dado pessoal usado.
- V2 cobre IA OFF sem rede, autorização explícita de catálogo com IA OFF sem
  ativar runtime, instalação bloqueada OFF, Chat ON/Study OFF, busca/detalhes,
  hardware, confirmações, instalação, padrão opcional, exclusão, cancelamento,
  falha do runtime, filtros, desktop/mobile e os dois temas sem overflow.
- API/fixtures cobrem GGUF válido/incompatível/incompleto/gated/privado,
  licença/revisão/hash/arquivo ausentes ou alterados, SSRF/redirects, limites,
  timeout/cancelamento, falha do provedor, sucesso sem instalação confirmada,
  modelo removido em conversa selecionada e Chat após instalação simulada.
  Os testes existentes de endpoints diferentes verificam que modelos/configurações
  de um runtime não autorizam outro. Cancelamento fecha a conexão upstream nos
  testes; a interrupção efetiva e camadas parciais dependem do Ollama real.
- Integridade das migrações anteriores e PERSONAL_LOCAL coberta pelas suítes
  existentes. Diff nulo em migrações 001–008, backup, editor, Chat, shell e lockfile.

## Bundle

Build Vite com as mesmas dependências, base #5 contra esta etapa. kB decimal,
bruto/gzip, arredondamento do Vite. Nomes/hash dos chunks podem mudar.

| Chunk | Base #5 | V2.1 |
| --- | --- | --- |
| Entrada principal | 303,70 / 95,17 | 303,70 / 95,18 |
| ModelManager | 24,29 / 8,00 | 24,36 / 8,08 |
| HuggingFaceCatalog lazy | 10,40 / 3,59 | 11,22 / 3,83 |
| CSS ModelManager | 11,76 / 2,27 | 11,76 / 2,27 |
| Editor compartilhado | 420,43 / 133,64 | 420,43 / 133,64 |

## Arquivos e recomendação

Alterados: rotas e gerenciador compartilhado de runtime, wrapper Study,
parser NDJSON Ollama, normalização HF, testes HF, ModelManager,
HuggingFaceCatalog, script E2E V2, README e documentação V2. Criados:
InstalledModels, fixture pública Hermes e este relatório. Nenhum arquivo excluído.
`hardware.ts` e `modelCatalogUtils.ts` foram auditados; suas heurísticas e limites
permanecem, sem autodetecção nem garantia de desempenho.

Recomendação: revisar o PR complementar sobre #5 e integrar a cadeia na ordem
#1 → #2 → #3 → #4 → #5 → estabilização, com retarget/revisão dos diffs e nova
validação quando as bases mudarem. Não há conflito observado nas bases atuais.
Não tratar a validação com fixtures como homologação de GPU/Ollama reais.
Cat Chat V2, RAG, busca web e novas funções educacionais permanecem fora desta etapa.

Fontes: [HF/Ollama](https://huggingface.co/docs/hub/ollama),
[metadados Hermes](https://huggingface.co/api/models/bartowski/Hermes-3-Llama-3.2-3B-GGUF?blobs=true),
[Ollama pull](https://docs.ollama.com/api/pull),
[Ollama tags](https://docs.ollama.com/api/tags).

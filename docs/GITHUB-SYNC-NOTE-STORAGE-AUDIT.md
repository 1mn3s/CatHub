# CatHub: armazenamento de notas e GitHub Sync

Implementação e validação com dados sintéticos. Nenhuma biblioteca ou repositório pessoal foi utilizado para reproduzir o problema. A causa foi confirmada no fluxo de código e reproduzida em SQLite temporário; a identificação das notas específicas da biblioteca real depende do diagnóstico local.

## Causa e arquitetura anterior

`LocalLibrary.record()` consultava o tamanho UTF-8 de `pages.content_json` no SQLite e recusava qualquer valor acima de 8 MiB. Repetia a verificação depois de carregar a linha. `scan()` só chamava `sanitize()` depois de `record()`. Assim, imagens Base64 nunca chegavam à extração quando o JSON original excedia 8 MiB, mesmo que a representação portátil resultante fosse pequena. O limite não estava relacionado à instalação da GitHub App ou ao repositório vazio.

Também faltava uma verificação de tamanho na saída: o transporte limita a leitura remota da operação inteira a 8 MiB, mas a exportação verificava apenas o conteúdo local. Uma nota abaixo do limite podia ultrapassá-lo ao receber metadados e envelope da operação, tornando-se ilegível pelo outro dispositivo.

O armazenamento já separa parcialmente texto e mídia:

| Componente | Comportamento observado |
| --- | --- |
| SQLite | `pages.content_json`, `plain_text`, metadados, revisões, tombstones e baseline. Texto pode existir tanto no JSON quanto em `plain_text`. |
| Editor | `EditorPaneImpl.tsx` configura `allowBase64: false`; uploads comuns usam `/api/uploads/<uuid>`. Isso não impede Base64 legado, importado ou inserido por plugins. |
| Plugins | `PluginHostWorkspace.tsx` converte blobs/Base64; blocos podem conter JSON serializado dentro de strings. A política de anexos precisa percorrer esse conteúdo. |
| Uploads | Metadados no SQLite, imagens em arquivos; a leitura comum materializa um Buffer. O limite de upload comum e o limite de imagem do Sync são políticas distintas. |
| Assets | `LocalWorkspaceService` mantém índice e binários separados; oferece tamanho e streaming/ranges para mídia. O ramo de assets do Sync ainda materializa imagens elegíveis. |
| Frontend | `PageCache` já limita retenção a 12 páginas/16 MiB estimados e evita guardar documentos grandes. O editor ativo e a fila de salvamento ainda mantêm suas próprias referências. |
| Staging | Arquivos privados, escrita atômica, proteção pelo cofre quando habilitado, leitura limitada a 26 MiB. Cache de exportação guarda metadados/chaves, não os corpos em RAM. |
| Transporte | Uploads sequenciais, blobs Base64, árvores e publicação por atualização sem force. Cache durável de blobs permite retomar falhas. O bootstrap de repositório vazio permanece intacto. |
| Recuperação | Revisões e cópias locais antes de aplicar entradas; baseline e páginas na mesma transação; journal para reaplicar metadados após interrupção. |

Principais custos de RAM: parse do JSON, cópias de strings durante sanitização e hashing canônico, serialização da operação, decodificação Base64 e codificação de blobs para a API. Com cofre habilitado, a persistência também serializa o banco em memória; esse custo preexistente não foi resolvido nesta alteração. A exportação genérica de workspace agrega arquivos textuais e não substitui um backup completo das mídias.

## Correções

Os limites agora têm funções distintas:

| Recurso | Limite |
| --- | --- |
| Conteúdo local antes de carregar/parsear | 24 MiB por nota |
| JSON local novo processado em uma varredura | 512 MiB acumulados; cache válido não relê corpos |
| Profundidade estrutural antes de parse/hash | 100; o editor mantém sua validação adicional de documento |
| Operação realmente serializada | 8 MiB, incluindo envelope e metadados |
| Imagem individual | `maxImageMb`, limitado a 25 MiB |
| Imagens incorporadas em staging | Orçamento agregado configurado, contando conteúdo único |
| Recursos transferidos | `maxAttachmentsTotalMb`, contado por hash único |
| Referências | Até 10.000 por nota e 20.000 distintas por varredura |

O teto local de 24 MiB permite extrair imagens antes do limite de rede e mantém margem para cópias de recuperação abaixo dos 26 MiB do staging. Notas maiores permanecem locais e são diagnosticadas sem carregar seu corpo.

O processamento valida profundidade antes de chamadas recursivas, JSON malformado, documento compatível, Base64, MIME, assinatura e tamanho. O limite de 8 MiB é aplicado na preparação, na criação da operação de saída e novamente no transporte. O manifesto de saída também é limitado.

Imagens incorporadas elegíveis recebem UUID estável derivado do hash dos bytes e referências `/api/uploads/<uuid>`. O mesmo conteúdo reutiliza identidade, staging e blob remoto. Políticas associadas ao identificador anterior continuam sendo consideradas; políticas do identificador novo também são respeitadas. O formato remoto continua sendo schema 1.

A memoização de extração guarda apenas hashes e referências curtas, até 4.096 entradas por varredura; nunca guarda Buffers ou Base64. Duplicatas evitam nova decodificação. Cada nota mantém os metadados de staging necessários para reutilização após reiniciar. A consulta de exportação deixou de carregar `plain_text`, que não é usado. O hash da representação processada é reutilizado na criação da operação. A concorrência continua sendo uma nota/transferência por vez, com cessão ao event loop entre notas.

O conteúdo original não é reescrito. A materialização de uma imagem portátil utiliza a infraestrutura existente de uploads; vídeos e binários proibidos continuam locais. Referências de caminhos locais e conteúdo sensível continuam passando pela política de sanitização existente. Não foi criado outro mecanismo de anexos.

## Sincronização parcial e integridade

Erros recuperáveis locais (`NOTE_TOO_LARGE`, `LOCAL_NOTE_TOO_LARGE`, `INVALID_CONTENT`, `PROCESSING_BUDGET`) produzem pendência por nota. A ausência da nota no conjunto processado não é tratada como exclusão. A nota pendente não altera sua baseline, entrada remota, tombstone ou anexos remotos. O planejamento não aplica downloads sobre ela.

Descendentes de uma pasta pendente também aguardam. Uma exclusão explícita de ancestral remoto aguarda se apagá-lo deixaria um descendente pendente sem pai. Anexos das notas pendentes e pastas excluídas são preservados mesmo quando uma política global foi modificada. Uma colisão de conteúdo em anexo compartilhado interrompe a operação.

As pendências sobrevivem ao reinício em um namespace separado do cache SQLite existente (`fingerprint=issue-v1`), isolado por usuário, workspace e destino. Não foi necessária migração do schema ou das notas. O cache normal usa uma nova versão de fingerprint para reprocessar representações antigas com as novas verificações.

Falhas de autenticação, manifesto, histórico confirmado ausente, staging e integridade global continuam interrompendo a operação. Se o orçamento agregado de transferência de imagens externas for excedido, a operação falha antes da publicação, em vez de omitir anexos silenciosamente. O isolamento parcial desse último caso é uma extensão futura.

## Diagnóstico e contratos

`GET /api/github-sync/diagnostics` executa consultas e estimativas sem exportar, criar uploads ou escrever cache. Retorna ID, título, caminho hierárquico, bytes brutos, bytes estimados da operação, imagens extraídas/bytes decodificados, duplicatas por conteúdo dentro da nota, data URLs detectadas/bytes codificados, formatos não suportados, número de referências únicas, placeholders locais, proteção da nota, estado, código e mensagem. Imagens excluídas são representadas nas contagens de data URLs/placeholders, não nas contagens de imagens extraídas. Nenhum corpo ou payload é retornado. Títulos e caminhos estão no relatório solicitado e devem ser tratados como metadados privados.

O diagnóstico também está disponível offline, com SQLite aberto em `readonly`, `fileMustExist` e `query_only`:

```powershell
node --import tsx server/scripts/github-sync-diagnose.mjs 'D:\copia-segura\study-hub.sqlite' 'ID_DO_USUARIO'
```

A CLI não abre o singleton de banco da aplicação, não carrega autenticação e não faz rede. Recebe arquivo e usuário explicitamente. Não abre diretamente um banco `.vault`; para bibliotecas criptografadas use o endpoint local com o cofre desbloqueado. Sem os metadados do workspace, a CLI estima o envelope com `meta=null`; o endpoint inclui os metadados atuais. Duplicação entre arquivos já externos não é inventariada pela CLI.

`GET /api/github-sync/status` acrescenta `partial`, `syncedNotes`, `pendingNotes` e `noteIssues[{id,state,code,message}]`, além do progresso existente. A fase `scan` informa notas examinadas/total. `syncedNotes` ao concluir inclui notas recebidas e exclui tombstones e pendências. Após reiniciar, a contagem é reconstruída da baseline e das páginas locais; alterações posteriores são reconciliadas na próxima varredura.

`POST /api/github-sync/notes/:id/reprocess` invalida a exportação derivada da nota e inicia a reconciliação normal da biblioteca. Essa reconciliação completa é necessária para preservar hierarquia e dependências; as outras notas inalteradas reutilizam cache. Requer conexão configurada e nenhum job ativo. A chamada aceita o job; o resultado vem de `/status`.

O frontend dispõe dos tipos e funções `getGitHubStorageDiagnostics()` e `reprocessGitHubNote()`. O indicador existente apresenta “Sincronização parcial”, preserva os campos na normalização e atualiza a biblioteca após uma operação parcial. Não houve redesenho.

Estados de falha por nota usam `TOO_LARGE`, `FAILED` e `PENDING`; o diagnóstico também distingue `SYNCED` e `LOCAL_ONLY`. Conflitos continuam no contrato existente. Conteúdo local excluído pode ter uma representação portátil válida com placeholders: isso é diferente de uma nota inteira bloqueada. `UNSUPPORTED_ATTACHMENT` não foi introduzido como estado independente.

## Memória medida

Reprodução: `node server/scripts/github-sync-memory-bench.mjs`. O script copia somente código para diretório temporário, recupera os módulos anteriores de `v1.12.1` (ou da referência passada como argumento), cria processos separados e bibliotecas sintéticas e recusa acesso de rede. Não usa `.env`, credenciais ou bancos reais. Cada versão recebe 34 notas com duas cópias da mesma imagem de 2 MiB por nota, abaixo do antigo teto por nota. Mede uma varredura fria e uma com cache.

Resultados brutos, versão do Node e commit de referência: [github-sync-memory.json](github-sync-memory.json).

| Métrica da execução registrada | Antes | Depois |
| --- | ---: | ---: |
| Pico de RSS do processo | 287,9 MiB | 276,8 MiB |
| RSS após varredura fria e GC | 175,0 MiB | 167,3 MiB |
| Tempo da varredura fria | 2.176 ms | 1.871 ms |
| Tempo da varredura com cache | 13,0 ms | 10,7 ms |

São observações de uma execução, não garantia de melhoria geral. `maxRSS` é o máximo desde o início do processo e inclui a criação do SQLite; RSS e heap ao final não são picos amostrados da função. Execuções exploratórias variaram e algumas apresentaram pico maior após as validações adicionais. O benchmark não mede o tráfego completo nem a persistência com cofre. Há também medição de RSS antes/depois de uma sincronização completa sintética de nota com imagens acima de 8 MiB no teste de integração; ela não é uma comparação histórica.

## Validação

- Suíte do servidor: 265 testes passaram, nenhum falhou, um teste legado de sync por pasta permaneceu ignorado.
- Suíte do frontend: 68 testes passaram, nenhum falhou.
- Typecheck de frontend/backend e build de produção passaram. Vite manteve avisos de chunks grandes e externalização de módulos do Hunspell.
- Regressões específicas incluem texto pequeno, texto acima de 8 MiB, envelope que ultrapassa 8 MiB, entrada acima de 24 MiB, imagens Base64 acima de 8 MiB, duplicação, políticas por UUID de conteúdo, arquivos/vídeos excluídos, nota protegida, 34 notas/11 pastas, primeira sincronização vazia, dois dispositivos, retomada, cancelamento, corrupção/profundidade, conflitos, tombstones, anexos e baseline preservados, pendências após reiniciar e ancestrais remotos preservados.
- A CLI e o endpoint somente leitura foram exercitados contra SQLite sintético, comparando o estado antes/depois. Não houve escrita em repositórios reais nem commit automático.

## Evolução do armazenamento e limites restantes

A arquitetura de destino pode manter texto/metadados no SQLite, mídia nos assets/uploads e identidade por hash. O caminho de uploads/editor já oferece a maior parte da infraestrutura. Uma migração permanente deverá incluir inventário, dry-run, backup verificado de banco e mídia, mapa reversível de referências, journal, retomada idempotente e rollback. Deve provar abertura/renderização e restauração de backups antigos antes de alterar bibliotecas reais. Essa migração não foi implementada nem executada: esta entrega corrige exportação e sincronização sem mudar o conteúdo local.

Ainda existem parse/serialização de uma nota inteira e Buffers de uma imagem elegível; não há parser JSON totalmente streaming. A extração normal não redimensiona/transcodifica imagens e a validação de assinatura não equivale a decodificar integralmente o formato. Notas maiores que 24 MiB precisam de tratamento local separado. Cache e staging permanecem no disco para retomada, sem limpeza automática de originais/anexos. Uma mudança de política de exclusão pode remover mídia de uma nota normalmente sincronizada conforme o comportamento anterior; a proteção especial aplica-se às notas pendentes/excluídas. Atualizar ambos os dispositivos evita diferenças de política de exportação de versões antigas, embora schema e referências continuem compatíveis.

## Procedimento seguro para a biblioteca real

1. Fechar o aplicativo e pausar sincronização automática. Criar uma cópia isolada da biblioteca inteira, incluindo banco, uploads e assets; conferir os hashes e a integridade SQLite da cópia. Preservar o original. O script `backup:local` existente exclui uploads, assets e galeria: sozinho não constitui backup integral para este teste. Credenciais não precisam ser compartilhadas nem exportadas para o diagnóstico.
2. Executar primeiro a CLI somente leitura na cópia SQLite, com o ID local correto. Para cofre, usar o diagnóstico local com a sessão desbloqueada. Examinar notas bloqueadas, tamanhos e placeholders. Não publicar o relatório, pois contém títulos/caminhos.
3. Iniciar uma instância separada apontada para a cópia, com destinos e automação isolados. Confirmar no aplicativo o diretório ativo. Não reutilizar configurações que iniciem sync automático com o repositório de produção.
4. Para validar rede, selecionar explicitamente um repositório privado descartável na GitHub App. Sincronizar manualmente a cópia. Verificar contagens, notas pendentes e ausência de tombstones inesperados; importar em um segundo dispositivo de teste e abrir notas/imagens.
5. Corrigir pendências na cópia e usar o reprocessamento. Conferir a baseline e anexos de notas antes bloqueadas. Só depois repetir conscientemente no ambiente principal, mantendo backup e recuperação disponíveis. Nenhuma dessas etapas sobre a biblioteca real foi executada nesta tarefa.

## Arquivos da entrega

Backend: `repository.ts`, `attachment-policy.ts`, `service.ts`, `transport.ts`, `types.ts`, `routes.ts`, novos `json-budget.ts`, `note-processing.ts` e `diagnostics.ts`, todos em `server/src/modules/github-sync/`.

Ferramentas e testes: `server/scripts/github-sync-diagnose.mjs`, `server/scripts/github-sync-memory-bench.mjs`, `server/scripts/github-sync-test-device.mjs`, `server/src/github-sync.test.ts`.

Contratos/apresentação existentes do frontend: `types.ts`, `api.ts`, `GitHubSyncStatus.tsx`, `useGitHubSync.tsx`, `githubSync.test.ts` em `web/src/features/github-sync/`. Documentação e medição: este relatório e `docs/github-sync-memory.json`.

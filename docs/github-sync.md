# GitHub Sync — backend

O GitHub é um transporte opcional. O SQLite local continua sendo a fonte de trabalho offline e nunca é enviado. Esta implementação não exige Git instalado, servidor central ou alteração do frontend.

## Configurar a GitHub App

1. Em GitHub → Settings → Developer settings → GitHub Apps, registre uma App. Para distribuição a outras contas, permita sua instalação nessas contas.
2. Habilite **Device Flow**. Mantenha a expiração dos user access tokens habilitada. O fluxo não precisa de callback OAuth nem de um `client_secret` distribuído.
3. Permissões de repositório: **Contents: read and write** e **Metadata: read**. Não são necessários permissões de organização, Administration, workflows, webhooks ou uma chave privada da App neste aplicativo.
4. Instale a App na conta que possui a biblioteca. Escolha **Only select repositories** e autorize somente o repositório privado dedicado.
5. Crie esse repositório em [github.com/new](https://github.com/new), com visibilidade **Private**, sem README, licença ou `.gitignore`. A criação é manual para manter as permissões mínimas: `canCreate` retorna `false` e a rota de criação explica esse procedimento.
6. Configure o **Client ID**, não o App ID, no ambiente do backend e reinicie o aplicativo:

```powershell
$env:CATHUB_GITHUB_CLIENT_ID = 'CLIENT_ID_DA_SUA_APP'
# Opcional: caminho privado, fora do código-fonte e sem links simbólicos.
$env:CATHUB_GITHUB_SYNC_DIR = 'C:\Users\SEU_USUARIO\.cathub\github-sync'
npm run dev --workspace server
```

O padrão de armazenamento intermediário é `~/.cathub/github-sync`. As subpastas usam hashes do usuário e da combinação workspace/destino. Trocar o destino não reaproveita a baseline anterior nem os diretórios da sincronização por pasta.

O Device Flow só pede o Client ID, sem scopes adicionais. O backend respeita `interval`, `slow_down`, expiração, recusa e cancelamento. As consultas à rota de autorização fazem o polling, limitado pelo backend; não há timer de polling de OAuth. Tokens expirando são renovados com refresh token sem client secret, conforme a documentação do Device Flow.

Armazenamento de credenciais: DPAPI CurrentUser no Windows; Keychain via `security` no macOS; Secret Service via `secret-tool`, quando disponível, no Linux. Segredos passam por stdin, nunca por argumentos do processo. Se o armazenamento nativo estiver indisponível/bloqueado, a autenticação dura somente a sessão. `CATHUB_GITHUB_SESSION_ONLY=1` força essa alternativa, inclusive nos testes. Não é necessário instalar um helper para continuar usando o modo temporário.

Desconectar com `removeCredentials: true` também grava um marcador local que impede recarregar uma credencial antiga se o armazenamento nativo estiver indisponível. Isso não revoga a instalação da App no GitHub; a revogação pode ser feita nas configurações da conta.

Referências oficiais consultadas:

- [Device Flow de GitHub Apps](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app)
- [Renovação de user access tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens)
- [Git Data API e inicialização de repositórios vazios](https://docs.github.com/en/rest/guides/using-the-rest-api-to-interact-with-your-git-database)

## Arquitetura e integridade

```text
SQLite do usuário → exportação seletiva → staging privado → GitHub REST
GitHub REST → validação + staging → backup local → transação SQLite
```

`server/src/modules/github-sync/` separa autenticação, armazenamento de credenciais, cliente HTTP, transporte Git, política de anexos, adaptação da biblioteca, serviço/agendamento e rotas. Reutiliza `recordHash`, `validateOperation`, o formato nativo de registros, hashing de arquivo por streaming, revisões, lixeira, operações do repositório local, escrita atômica e proteção do offline vault. O motor de pasta permanece independente: suas tabelas e baselines não são temporariamente substituídas para executar o novo transporte.

A migração aditiva 037 cria configuração do provedor, políticas por anexo, conflitos e cache de metadados das exportações. Os provedores ativos são `none` e `github`, selecionados por conectar/desconectar. Dados e configurações anteriores não são apagados.

O repositório permite exclusivamente:

```text
cathub/manifest.json
cathub/notes/<id>.json
cathub/images/<sha256>
```

O manifesto tem formato `cathub-github-sync`, `schemaVersion: 1`, `workspaceId`, hashes, revisões estáveis, referências de anexos, hierarquia e exclusões explícitas. `localFiles` guarda somente descrições portáteis — ID, nome sem caminho, MIME e tamanho — de arquivos referenciados, inclusive aqueles que permanecem locais. Cada nota mantém seu documento JSON nativo, tags e metadados de pasta/ícone. JSON de canvas, kanban e outros documentos não é convertido em Markdown.

A primeira escrita em um repositório realmente vazio cria apenas um manifesto vazio pela Contents API: o GitHub não aceita inicializar esse caso diretamente pela Git Data API. Depois, cada lote é publicado por blobs, árvore, um commit e atualização de referência com `force: false`. Não há um commit por nota. O backend verifica novamente a privacidade antes de cada upload e antes de publicar a referência.

A reconciliação compara hashes locais, remotos e a última baseline confirmada. Exclusão exige tombstone; um arquivo remoto simplesmente desaparecido não autoriza apagar uma nota local. Conflitos de edição/edição e exclusão/edição preservam as versões até a escolha `local`, `remote` ou `both`. Cópias de conflitos têm IDs determinísticos para sobreviver à perda de confirmação sem duplicação.

Mudanças concorrentes do branch provocam nova leitura, com até três tentativas. A baseline avança somente após confirmação remota. Um cache limitado a 40000 hashes de blobs permite retomar uploads interrompidos, inclusive após rate limiting, sem reenviar todos os objetos anteriores. Objetos removidos pelo GitHub podem ser reenviados quando uma árvore rejeita um objeto em cache.

Antes de alterar notas existentes, o backend preserva os registros originais no staging privado e usa revisões/lixeira existentes. Notas e baseline são gravadas na mesma transação. Um journal recupera a etapa de metadados em arquivo se houver interrupção após o commit SQLite, sem reaplicar conteúdo nem substituir uma edição posterior.

Os limites, hashes, versões, hierarquia, referências e caminhos são validados antes da aplicação. Arquivos externos à allowlist, symlinks, documentos incompatíveis, imagens inválidas e conteúdo que exigiria remoção silenciosa de campos pelo normalizador são recusados.

## Imagens, vídeos e limites

- `syncImages`: `true` por padrão; `maxImageMb`: 10 MiB, configurável entre 1 e 25.
- `maxAttachmentsTotalMb`: 250 MiB por padrão, configurável entre 1 e 1024; contabilizado por hash único.
- Política por ID: `inherit`, `include` ou `local-only`. A escolha individual prevalece para imagens elegíveis.
- Somente PNG, JPEG, GIF e WebP, com assinatura, MIME, extensão e tamanho compatíveis. SVG não é transportado.
- Vídeos são excluídos mesmo com `include`. Arquivos grandes são descartados por metadados/tamanho antes de leitura integral.
- Thumbnails, posters e previews de vídeo precisam de autorização individual; não herdam inclusão automática.
- Imagens elegíveis em data URIs são extraídas para assets portáteis e deduplicadas. Binários excluídos em JSON, base64, buffers e caminhos locais viram referências `cathub-local:<id>`. As notas originais não são reescritas na exportação.
- Referências locais continuam com IDs estáveis. A interface pode apresentar arquivo ausente e substituir/reassociar sua referência usando o fluxo local de anexos; este contrato não adiciona uma rota específica de reassociação.
- Desabilitar imagens remove seus arquivos do estado atual remoto, sem apagar os originais locais. Arquivos anteriormente enviados podem continuar no histórico Git; o preview informa isso. Não há reescrita automática do histórico.
- Imagens são recebidas quando referenciadas por notas selecionadas e permitidas. Arquivos de pastas excluídas não provocam downloads.
- Limites adicionais: 8 MiB por nota exportada e por manifesto; até 20000 registros no manifesto, incluindo tombstones, e 20000 imagens. Exceder um limite gera erro, sem truncamento.

IDs de anexos representam arquivos imutáveis. Conteúdos diferentes sob o mesmo ID geram `ATTACHMENT_CONFLICT`, exigindo reassociação, em vez de substituir silenciosamente o arquivo local.

O staging e seus backups usam a criptografia existente quando o cofre está habilitado. Ao ativar o cofre, os intermediários anteriores também são migrados para esse formato. O bloqueio cancela tarefas e limpa credenciais em memória. O conteúdo no GitHub é JSON/imagens legíveis pela conta e pelo provedor; a criptografia do cofre protege o armazenamento local e não constitui E2E desse transporte.

## API e agendamentos

Todas as rotas do contrato estão montadas em `/api/github-sync`, sob os controles locais de Host/Origin, sessão, senha e cofre existentes. Tokens nunca são retornados ao frontend, gravados em localStorage ou incluídos nos erros. Erros de autenticação local também recebem `code`.

`POST /now` confirma o início do trabalho, não sua conclusão. Consulte `/status`; `progress` informa a fase e contagens. Pendências refletem o trabalho descoberto pelo job, sem escanear conteúdos a cada consulta de status. Conectar configura o destino; execute `/now` para a primeira sincronização.

As diferenças/adaptações do contrato são:

1. `config` inclui o campo adicional `maxAttachmentsTotalMb`.
2. Sem Client ID, `available` é `false` e operações que precisam da App retornam `APP_NOT_CONFIGURED`, HTTP 503.
3. Com o cofre bloqueado, o middleware existente retorna HTTP 423 com `code: LOCKED`, em vez de acessar o banco fechado para produzir um status HTTP 200 com `state: locked`.
4. A criação de repositório retorna HTTP 403 com `MANUAL_REPOSITORY_REQUIRED`, conforme a alternativa manual prevista; `canCreate` é `false`.

A sincronização automática começa desabilitada. Após autorização/configuração, usa intervalo padrão de cinco minutos, configurável entre 1 e 1440. `syncOnStartup` só atua quando `autoSync` está habilitado e o cofre está acessível. Existe no máximo um timer e um job por usuário/workspace. Falhas recebem backoff; limites da API respeitam Retry-After/reset. Sincronização manual permanece disponível. Um ciclo sem mudanças não cria commits nem regrava exports/SQLite; `lastSyncAt` identifica a última confirmação que alterou o estado confirmado.

Transportes antigos ficam desabilitados por padrão. Para testes/manutenção explícita, `CATHUB_ENABLE_LEGACY_SYNC=1` permite o transporte de rede e `CATHUB_ENABLE_LEGACY_FOLDER_SYNC=1` permite as rotas manuais de pasta, somente sem GitHub ativo. O agendamento de pasta continua parado. Não se alteram backups locais, mirror, cofre ou dados Android. As suítes antigas de rede definem a flag explicitamente para manter a cobertura do protocolo preservado.

## Testar em dois computadores

1. Configure o mesmo Client ID nos dois backends. Use dados sintéticos e backups locais independentes.
2. Em A, inicie `/auth/start`, abra `verificationUri`, informe `userCode` e consulte `/auth/status?sessionId=...` até `authorized`.
3. Consulte `/repositories`, selecione o repositório privado autorizado e execute `/preview`.
4. Em A, `/connect` com `{ "repository": "owner/repo", "branch": "main", "mode": "initialize" }`, depois `/now`.
5. Em B, autorize a mesma conta/repositório. Com biblioteca vazia, conecte com `mode: import`; com notas existentes, use `merge`. Execute `/now`.
6. Edite em A, sincronize A e B; depois faça o sentido inverso. Desconecte a rede e confirme que a edição local continua funcionando.
7. Edite a mesma nota offline nos dois computadores. Sincronize e confira `/conflicts`; resolva via `/conflicts/:id/resolve` com `local`, `remote` ou `both` e acompanhe `/status` até confirmação.
8. Teste imagem permitida/bloqueada, vídeo local e desativação das imagens. Desconecte B com `removeCredentials: true` e confirme que suas notas e arquivos continuam locais.

## Validação e memória

Comandos executados em 19/12/2026:

```text
node --import tsx --test server/src/github-sync.test.ts
npm test --workspace server
npm run typecheck --workspace server
```

A suíte nova passou com 34 testes. A suíte completa passou com 240 aprovados, zero falhas e um teste de pasta previamente marcado como ignorado, totalizando 241. Inclui regressões de folder sync, sync assets, large assets, vault sync, autenticação, backups e Tailscale. O typecheck passou. Não foram alteradas asserções antigas para ocultar falhas; as mudanças nesses testes apenas habilitam explicitamente o transporte legado que exercitam.

O simulador usa processos e SQLite temporários separados, credenciais fictícias e uma implementação em memória das operações GitHub. Cobre importação, envio/recebimento, exclusões, conflitos com as três resoluções, reinício, journal, perda de confirmação, retomada de blobs, ausência de commits vazios, políticas e binários embutidos, privacidade, workspace incompatível, limites, offline, tokens, cancelamento, cofre e timers legados.

Medição pontual da última execução completa: com um vídeo sintético esparso de **1 GiB**, a amostra de RSS após o cenário variou **73728 bytes (72 KiB)**; `heapUsed` após o cenário foi **22614776 bytes (~21,6 MiB)**. Essas amostras não medem o pico de memória nem substituem um benchmark de bibliotecas reais.

O módulo mantém metadados/hashes em memória e processa documentos/imagens sequencialmente. Exportações inalteradas reutilizam versões e arquivos privados; hashing de uploads usa streaming. A Git Data API exige base64: estima-se uma alocação adicional de dezenas de MiB por imagem padrão de 10 MiB, podendo superar 100 MiB no limite de 25 MiB, conforme as cópias internas de JSON/HTTP e o GC. Isso é estimativa, não medição. O custo preexistente do cofre — SQLite em memória e serialização para disco — é adicional.

Não houve acesso a repositórios reais, uso de credenciais reais, commit ou push. A compatibilidade real da App e os adaptadores de credenciais devem ser validados no sistema de destino; Keychain e Secret Service não foram exercitados neste host Windows. Backups intermediários são mantidos localmente, sem limpeza automática destrutiva.

## Arquivos desta implementação

- Novos: `server/src/modules/github-sync/{types,storage,credential-store,auth,github-client,attachment-policy,repository,transport,service,routes}.ts`.
- Novos: `server/src/persistence/migrations/037-github-sync.ts`, `server/src/modules/sync/provider.ts`, `server/src/github-sync.test.ts`, `server/scripts/github-sync-test-device.mjs` e este documento.
- Integração: `server/src/app.ts`, `server/src/index.ts`, `server/src/http/errors.ts`, `server/src/content.ts`, `server/src/persistence/{database-store,vault-crypto}.ts`, `server/src/persistence/migrations/index.ts`, `server/src/modules/local-workspace/service.ts` e `server/src/modules/sync/{routes,service}.ts`.
- Flags explícitas nas regressões existentes: `server/src/{sync,sync-assets,vault-sync,tailscale}.test.ts`.

Alterações preexistentes do workspace foram preservadas. Não houve mudança de dependências, frontend, Android, interface Tauri ou instaladores nesta tarefa.

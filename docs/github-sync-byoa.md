# GitHub Sync: BYOA e contratos do assistente

Revisão de 20/12/2026. O CatHub permanece gratuito, local-first e sem serviço de autenticação, transporte de notas ou telemetria do desenvolvedor. A versão 1.12.0 integra estes contratos ao assistente de configuração e ao painel do GitHub Sync em Configurações → Sincronização.

## Diagnóstico anterior e decisão

A versão anterior consultava `publicGitHubApp` e overrides globais `CATHUB_GITHUB_CLIENT_ID`/`CATHUB_GITHUB_APP_SLUG`. O build executava um script que incorporava o JSON público no JavaScript distribuído. A configuração não podia ser editada por perfil pela API. Já existiam Device Flow, refresh, armazenamento nativo, perfis por conta, staging, Git Data, validação de destinos, conflitos e operação offline.

A revisão mantém esses componentes e substitui somente a configuração compartilhada. O JSON, o módulo global e o script de incorporação foram removidos. Variáveis antigas são ignoradas. Nenhum Client ID ou slug de usuário/desenvolvedor é incluído no build. O nome do repositório de código permanece apenas em uma denylist para impedir seu uso como destino, nunca como identificador de autenticação ou destino padrão.

## Arquitetura implementada

- A migração aditiva **039** cria `github_sync_app_config` e `github_sync_profiles`. Client ID, slug, revisão aleatória e data ficam no SQLite local por perfil. São metadados públicos; tokens nunca ficam nessa tabela.
- A migração desativa o antigo provedor compartilhado sem apagar notas, anexos, conflitos, revisões, baselines ou outros dados. O usuário configura e autoriza sua App antes de reconectar.
- Credenciais são vinculadas ao perfil, ID estável da conta, Client ID, slug e revisão da configuração. Configurações antigas não carregam tokens da App anterior, mesmo que o usuário restaure depois os mesmos valores.
- Editar, redefinir ou remover a configuração cancela autorização, job, refresh e timer; remove credenciais locais; desativa auto-sync e limpa a conexão/baseline ativa. Notas, anexos, revisões, políticas e conflitos são preservados. Uma nova conexão continua aplicando as regras preexistentes de reconciliação.
- Salvar exatamente os mesmos valores é idempotente; para invalidar novamente a autorização, use reset. Configuração inválida não altera a configuração válida existente.
- Um perfil vazio pode ser criado antes de configurar a App de outra conta. Selecionar um perfil existente preserva sua própria App, biblioteca e conexão. Perfis de outro proprietário local não são selecionáveis.
- O transporte mantém a allowlist de notas/manifesto/imagens. Nenhum SQLite, credencial, arquivo interno ou árvore de código é exportado. O cliente limita chamadas ao repositório selecionado, verifica privacidade, proprietário e ID estável do destino e recusa conteúdo incompatível.

Os únicos destinos de rede do fluxo são `github.com` e `api.github.com`. Não são necessários Tailscale, Git instalado ou servidores do desenvolvedor. Windows usa DPAPI CurrentUser; macOS usa Keychain; Linux usa Secret Service. Sem um armazenamento nativo disponível, a autorização permanece apenas em memória. Nenhum token é devolvido ao frontend; erros usam mensagens locais fixas, sem corpo remoto ou credenciais.

## Configuração manual: etapas do assistente

1. **Criar App privada:** abrir [New GitHub App](https://github.com/settings/apps/new), na própria conta. Escolher um nome único e uma Homepage URL de sua preferência. Selecionar **Only on this account**. Não gerar chave privada nem Client Secret para o CatHub.
2. **Configurar a App:** Contents **Read and write**, Metadata **Read-only**, sem outras permissões. Desativar **Active** em Webhook, sem eventos assinados; habilitar **Device Flow** e manter expiração dos tokens habilitada. Desmarcar autorização OAuth durante instalação; Setup URL não é necessária. O Device Flow não usa callback OAuth; se o formulário exigir uma URL, utilizar a Homepage URL. Copiar Client ID (não App ID) e slug da App para `PUT /app`.
3. **Instalar na própria conta:** abrir `installationUrl` gerada pelo backend. Usar **Only select repositories**, preferencialmente marcando somente o repositório privado exclusivo de notas. Criar um repositório vazio em [New repository](https://github.com/new), sem README, licença ou `.gitignore`, se necessário.
4. **Autorizar:** iniciar `/auth/start`, abrir `verificationUri`, informar `userCode` e consultar `/auth/status` respeitando `interval` até `authorized`. A App deve pertencer à conta autorizada e o Client ID deve corresponder ao slug.
5. **Selecionar:** listar `/repositories`. A lista contém somente repositórios privados da própria conta autorizados pela instalação correspondente ao slug, com Contents write e Metadata read. Instalações suspensas ou com acesso a todos os repositórios são recusadas.
6. **Testar:** chamar `/test-connection`. Confirmar `ok` e `preview.compatible`. O teste verifica metadados de permissão, privacidade e estrutura remota com GETs; não cria commits de teste. Um README ou outro arquivo incompatível impede inicialização/sobrescrita.
7. **Ativar:** escolher imagens em `/config`, conectar com `/connect` e iniciar `/now` por ação explícita. Repositório vazio usa `initialize`; biblioteca remota com perfil vazio usa `import`; notas locais existentes exigem `merge`. Auto-sync é opcional e permanece desligado após configurar/trocar App.

[Gerenciar Apps](https://github.com/settings/apps). O usuário pode alterar ou excluir sua App no próprio GitHub. Excluir a configuração do CatHub remove somente os dados locais de integração, sem apagar a App nem o repositório no GitHub.

## Contratos para o frontend

Todas as rotas abaixo usam o prefixo `/api/github-sync`, autenticação local, controles Host/Origin, trava de acesso e cofre existentes. Configuração exige cofre desbloqueado. `X-CatHub-Profile` continua protegendo janelas antigas contra escritas no perfil recém-selecionado.

| Método e rota | Entrada | Resposta/efeito |
| --- | --- | --- |
| `GET /app` | — | `mode: byoa`, `configured`, `clientId`, `appSlug`, `updatedAt`, links, requisitos e lista ordenada `steps` |
| `PUT /app` | `{clientId, appSlug}` | `{ok, changed, setup, reauthorizationRequired}`; troca invalida credenciais e desativa conexão |
| `POST /app/reset` | — | Mantém Client ID/slug, troca revisão, remove autorização/conexão; retorna o mesmo formato |
| `DELETE /app` | — | Remove configuração, credenciais e conexão local; retorna o mesmo formato |
| `GET /profiles` | — | `{activeProfileId, profiles:[{id, username, accountId, login}]}`; identidade pode ser nula antes de autorizar |
| `POST /profiles` | — | Cria e seleciona perfil vazio: `{ok, profileId, profileChanged, reloadRequired}` |
| `POST /profiles/select` | `{profileId}` | Seleciona perfil existente do mesmo proprietário local; mesmo formato |
| `POST /test-connection` | `{repository, branch?: 'main'}` | `{ok, repository, repositoryId, private:true, branch, permissions, writeTestPerformed:false, preview}` |

Exemplo de configuração sintética (substituir pelos dados da App do usuário):

```json
{"clientId":"Iv1.syntheticclient","appSlug":"minha-app-de-notas"}
```

O corpo de `/app` aceita exclusivamente esses dois campos. Client IDs precisam ter formato GitHub App `Iv1.` ou `Iv23li`; App ID numérico, token, URL e identificador de OAuth App são recusados. O slug é validado antes de compor qualquer URL. A sintaxe é validada localmente; existência, correspondência e propriedade da App são verificadas depois com o token temporário, antes de salvar credenciais.

`setup` de `/status` é igual ao formato de `/app`. `available:false` significa falta de configuração individual; não significa necessidade de atualizar o instalador. Quando `setup.mode` é `byoa`, a interface permite abrir o assistente e preencher Client ID e slug mesmo antes da primeira autorização.

Os contratos existentes permanecem: `/auth/start`, `/auth/status?sessionId=...`, `/auth/cancel`, `/repositories`, `/preview`, `/connect`, `/config`, `/now`, `/cancel`, `/conflicts`, políticas e `/disconnect`. `POST /now` confirma início, não término; acompanhar `/status`. `/auth/status` pode incluir `error`, `code` e `profileChanged`. Recarregar a interface quando `profileChanged` ou `reloadRequired` for verdadeiro; descartar caches e obter novamente a identidade antes de novas escritas.

Erros retornam `{error,code}`: `APP_NOT_CONFIGURED` (503), `INVALID_CLIENT_ID`/`INVALID_APP_SLUG`/`INVALID_APP_CONFIG`/`APP_MISMATCH`/`DEVICE_FLOW_DISABLED` (400), `APP_OWNER_MISMATCH`/`APP_PERMISSIONS`/`REPOSITORY_SCOPE`/`PUBLIC_REPOSITORY`/`REPOSITORY_PERMISSION` (403), `AUTH_REQUIRED`/`TOKEN_EXPIRED` (401), `PROFILE_CHANGED`/`APP_CHANGED`/`BUSY` (409), `LOCKED` (423), `OFFLINE` (503). Falhas da autorização consultada podem vir como HTTP 200 com `state:error` e seu `code`; o frontend deve tratar ambos. `preview.compatible:false` produz `ok:false` no teste, sem alterar arquivos. Respostas de erro do GitHub nunca são repassadas literalmente.

## Device Flow e renovação

O fluxo continua usando o Client ID individual. A solicitação do código inclui `scope=offline_access`, que força tokens com expiração sem ampliar permissões. O refresh não usa Client Secret quando o token original veio de Device Flow. `interval`, slow-down, expiração, recusa, cancelamento e renovação permanecem no motor existente. Se o refresh expirar ou for recusado, autorizar novamente. Revogação ou perda de instalação/permissões bloqueiam operações; nenhum fallback usa outro repositório ou token. Fontes: [gerar user access token](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app), [refresh oficial](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/refreshing-user-access-tokens).

## Viabilidade do GitHub App Manifest

O [Manifest oficial](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest) permite predefinir permissões e eventos, `public:false` e `hook_attributes.active:false`. Entretanto, sua tabela não documenta campos para habilitar Device Flow ou controlar expiração. A conversão também gera Client Secret, chave PEM e segredo de webhook, desnecessários neste backend.

É tecnicamente viável estudar um fluxo desktop local, mas ainda seria necessário confirmar as opções restantes no GitHub. Um protótipo seguro precisaria de callback loopback, `state` imprevisível e de uso único, expiração/cancelamento e exceção restrita ao callback na proteção de origem. A conversão deveria extrair apenas Client ID/slug e descartar os segredos em memória, sem logs, arquivos ou entrega ao frontend. Isso não foi implementado: a alternativa manual evita ampliar a superfície de credenciais ou depender de servidor externo. A compatibilidade real do callback loopback com o Manifest não foi validada em uma conta real.

## Limitações e validação

- A API verifica propriedade e correspondência da App com `GET /apps/{slug}`, suportado para user access tokens, e verifica permissões da instalação. A visibilidade privada da **App**, webhook Active e suas opções de cadastro devem ser conferidos manualmente no GitHub; não se usa JWT/chave privada para administrar o registro. A privacidade do **repositório** é exigida pelo transporte. [API oficial](https://docs.github.com/en/rest/apps/apps#get-an-app).
- O teste de conexão confirma permissões anunciadas, não executa escrita experimental. Restrições de branch ou políticas adicionais podem impedir a publicação real; o erro é tratado sem sobrescrita forçada.
- O assistente da versão 1.12.0 usa os contratos acima sem variáveis de ambiente. A sintaxe de Client ID é intencionalmente restrita aos formatos documentados atuais.
- Os testes nativos desta execução usam credenciais sintéticas em modo de sessão; não foram usados tokens reais nem acessados Keychain/Secret Service de outros sistemas operacionais. As implementações nativas existentes foram preservadas.

```powershell
node --import tsx --test server/src/github-sync.test.ts server/src/github-byoa-migration.test.ts
node --test scripts/github-byoa-build.test.mjs
npm test
npm run typecheck
npm run build
node scripts/verify-github-sync.mjs
node scripts/bundle-desktop-runtime.mjs
node scripts/verify-desktop-runtime.mjs
```

Os cenários cobrem instalação limpa, configuração ausente/inválida, persistência e migração, duas contas com Apps/repositórios independentes, troca/reset/remoção de App, cancelamento de autorização pendente, renovação/expiração/revogação, permissões, destino privado/público/não vazio, falha de rede, offline, conflitos entre dispositivos, histórico e build sem metadados compartilhados. O simulador intercepta todas as requisições de autenticação/transporte. O teste de build remove e detecta resíduos do antigo módulo global em compilações incrementais; o empacotamento existente exclui SQLite, `.env`, uploads, backups e testes.

Resultado desta execução: servidor com 252 testes aprovados e 1 ignorado; web com 62 aprovados; release/build com 12 aprovados. Typecheck, build completo e assistente existente no navegador passaram. O runtime desktop foi empacotado e iniciou com biblioteca/histórico vazios, sem configuração BYOA distribuída; variáveis legadas sintéticas não ativaram a integração.

## Arquivos desta migração

Novos: `app-config.ts`, `source-repository.ts`, migração `039-github-byoa.ts`, `github-byoa-migration.test.ts`, `verify-github-byoa-build.mjs`, `github-byoa-build.test.mjs` e este documento.

Alterados: `auth.ts`, `accounts.ts`, `service.ts`, `routes.ts`, `github-client.ts`, `auth/local-profile.ts`, `app.ts`, índice das migrações, fixture/testes GitHub, scripts de build/teste, `verify-desktop-runtime.mjs` e `docs/github-sync.md`. Removidos os arquivos do fluxo compartilhado `github-app.public.json`, `public-config.ts`, `embed-github-public-config.mjs` e seu teste. Alterações anteriores de frontend presentes no workspace foram preservadas; esta etapa não redesenhou telas.

O motor em `transport.ts`, reconciliação, anexos, backups e armazenamento nativo não foi recriado. Nenhum commit automático foi realizado.

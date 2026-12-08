# CatHub · versão 1.10.0

Base pessoal de conhecimento e estudos: notas, planejamento, exercícios, revisão e IA local. React 19 + TypeScript + Vite + Tiptap no frontend; Hono + Node.js + SQLite no backend; Tauri no desktop.

Esta versão oferece sincronização de notas por pasta com Google Drive, OneDrive ou Syncthing, usando o armazenamento de cada usuário, sem banco central ou autenticação por e-mail do CatHub. A implementação atual inclui sincronização em segundo plano, anexos opcionais com limites, comparação de conflitos e compactação do histórico. As migrações existentes preservam os dados anteriores.

Veja o [guia de sincronização por pasta](docs/folder-sync.md) para configuração e limites. As [notas da versão 1.7.0](docs/RELEASE-v1.7.0.md) documentam as melhorias anteriores de livros grandes, OCR e recuperação de evidências para IA local.

Consulte as [notas da versão 1.2.1](docs/RELEASE-v1.2.1.md), as [notas da versão 1.2.0](docs/RELEASE-v1.2.0.md), as [notas da versão 1.1.1](docs/RELEASE-v1.1.1.md), a [auditoria da versão 1](docs/AUDITORIA-V1.md) e o [guia de releases](RELEASING.md).

## Funcionalidades

Veja também o [funcionamento da pesquisa web com modelos locais](docs/LOCAL-WEB-RESEARCH.md), com leitura de passagens relevantes e filtros por site.

O Chat inclui [cadernos de análise com várias fontes](docs/ANALYSIS-NOTEBOOKS.md): fontes persistentes, busca textual/semântica, resumo por leitura completa, comparação de documentos, referências verificáveis e materiais de estudo com revisão de flashcards.

A sincronização automática de notas por pasta (Google Drive, OneDrive ou Syncthing) está descrita no [guia de sincronização por pasta](docs/folder-sync.md). Com Drive/OneDrive cada pessoa usa a própria conta; com Syncthing dispensa conta em nuvem, mas precisa dos dispositivos conectados ao mesmo tempo para transferir — sem banco hospedado, e-mail ou servidor central do CatHub.

- Biblioteca com páginas/subpáginas, pastas, favoritos, organização em lote, importação de texto/Markdown, busca FTS5, backlinks e grafo.
- Editor Tiptap com tabelas, listas, imagens, detalhes, código, fórmulas e diagramas; abas, salvamento automático, revisões e lixeira.
- Plano de estudos com hierarquia de áreas a atividades, lista/Kanban, prioridades, status separado do domínio, estimativas e importação CSV.
- Exercícios, tentativas, correções, avaliações e flashcards com agendamento SM-2.
- Painel com sessões reais, Pomodoro, tarefas, metas, heatmap e gráficos.
- Chat com conversas persistentes, fontes da biblioteca, arquivos/imagens, contexto local e streaming; modelos Ollama e servidores locais compatíveis com OpenAI. A IA começa desligada.
- Leitura de PDF e OCR via Tesseract; análise de imagens depende de modelo com visão.
- Aparência, atalhos, navegação por hash e configurações unificadas.
- Sincronização de notas/imagens/metadados da biblioteca e verificação de novas releases.

- Galeria de anexos e central de plugins; Estudos é um módulo de instalação opcional com painel, planejamento e flashcards.
- Agenda iCal somente leitura com cache local.
- Finanças pessoais com contas, cartões, parcelas, transferências, orçamentos e metas.
- Cofre criptografado com exportação/restauração local e Google Drive opcional.
- Bloqueio local por senha opcional, configurável no app.

## Executar no computador

Requer Node.js 22.12+ e npm. Dentro da pasta do projeto:

```powershell
npm ci
Copy-Item .env.example .env
npm run build
npm run start:local
```

Abra `http://127.0.0.1:8787`. O modo padrão é `PERSONAL_LOCAL`, com acesso apenas neste computador. Ative a senha opcional nas configurações ou configure `CATSTUDY_MODE=PERSONAL_PASSWORD` no `.env`; nesse modo a senha padrão é `catstudy`, alterável por `CATSTUDY_LOCAL_PASSWORD`. `npm run dev` inicia o frontend em `http://localhost:5173` e a API na porta 8787.

`PERSONAL_PASSWORD` e `PERSONAL_LOCAL` aceitam apenas acesso neste computador. `PERSONAL_LOCAL` dispensa senha; o desktop usa esse modo. Para outros dispositivos, configure deliberadamente `CATSTUDY_MODE=AUTHENTICATED`, `HOST`, `PUBLIC_ORIGIN` e HTTPS, com `COOKIE_SECURE=true`. Consulte [acesso local](docs/PERSONAL-LOCAL.md).

## Desktop e Android

```powershell
npm run build:desktop
npm run build:desktop:installer
```

O desktop inclui Node.js, backend, frontend e dependências nativas. A compilação exige Rust e ferramentas da plataforma. Dados ficam por padrão em `%LOCALAPPDATA%\CatHub\data` no Windows e em `$XDG_DATA_HOME/CatHub/data` ou `~/.local/share/CatHub/data` no Linux. Para armazenamento portátil, configure explicitamente `DATA_DIR` em `cathub-paths.ini` ou a variável `CATHUB_DATA_DIR`. Pastas ao lado do executável não são importadas automaticamente. Instalações novas começam sem notas, avaliações ou histórico; dados existentes no diretório configurado são preservados.

O Android oferece um **sincronizador de notas com armazenamento SQLite local**: o celular pode ser a central pela rede Tailscale, ou trocar notas manualmente com outro servidor escolhido. Os computadores usam o botão **Sincronizar agora**. Veja a [configuração e troca de servidor](docs/ANDROID-SYNC.md). O cliente WebView continua disponível para editar em um servidor CatHub completo no modo `AUTHENTICATED`; a biblioteca do sincronizador ainda não tem editor offline. O workflow prepara Windows, Linux e Android. Consulte o estado real dos builds em [Actions](https://github.com/1mn3s/CatHub/actions).

## Instalar no EndeavourOS / Arch Linux e baixar pelo terminal

```bash
sudo pacman -Syu github-cli
gh auth login
gh release download --repo 1mn3s/CatHub --pattern install-linux.sh --dir cathub-install --clobber
bash cathub-install/install-linux.sh
cathub
```

Pacote nativo `.pkg.tar.zst`, instalado com `pacman`. O script verifica SHA-256, detecta automaticamente EndeavourOS/Arch (`--arch`), Debian/Ubuntu (`--deb`), Fedora/openSUSE (`--rpm`) ou AppImage (`--appimage`). O GitHub CLI precisa estar autenticado com acesso ao repositório privado. Em sessões Wayland com GPU NVIDIA, caso a janela fique em branco, inicie com `WEBKIT_DISABLE_DMABUF_RENDERER=1 cathub`. Veja as [notas da versão 1.2.1](docs/RELEASE-v1.2.1.md).

## Dados e backup

O SQLite guarda notas e módulos estruturados; acompanhamento e preferências ficam em `DATA_DIR/.cathub`; imagens em `DATA_DIR/uploads` e demais anexos em `.cathub/users/<usuário>/assets`. A Galeria (`#/gallery`) reúne os dois tipos sem mover os originais. `.env`, dados pessoais, backups e binários gerados são ignorados pelo Git.

```powershell
npm run backup:local
```

Pare as gravações antes do backup. O comando copia SQLite e `.cathub`, validando integridade e hashes, e exclui `uploads` e os diretórios `assets`. A exportação JSON V6 preserva notas, textos, links e módulos estruturados; novos backups não incorporam imagens nem outros arquivos da Galeria. Backups antigos com imagens continuam aceitos. Cópias antigas já existentes não são alteradas.

Na Galeria, use **Baixar galeria em pastas** para gerar um ZIP separado com a hierarquia `Galeria/Pasta/Nota/arquivo--id.ext`. Extraia o ZIP para usar os arquivos pelo Explorador. Cada arquivo compartilhado é exportado uma vez, na primeira nota de origem; a interface mostra todas as notas vinculadas. O ZIP suporta até 200 MB; acima disso, baixe os arquivos individualmente. A pasta original do projeto mantém seu armazenamento interno. O ZIP é uma exportação para uso externo, não um importador automático de anexos: restaurar apenas as notas em outro computador preserva os links, mas não recupera os arquivos.

A senha individual das pastas controla o acesso pela interface e às URLs dos anexos. Para proteger também o armazenamento no disco, ative **Configurações → Segurança & Senha → Cofre criptografado offline** no modo local. Escolha uma senha mestra com pelo menos 12 caracteres e guarde a chave de recuperação fora da pasta do projeto. Não há dependência de internet para ativar, abrir, editar, pesquisar, bloquear ou recuperar o acesso. Google Drive, IA em nuvem, atualizações e outras integrações continuam sendo recursos opcionais.

O cofre usa AES-256-GCM, nonces aleatórios e uma chave de dados aleatória protegida pela senha com scrypt (N=131072, r=8, p=1) e, separadamente, pela chave de recuperação. O banco completo, inclusive histórico, lixeira e índices de busca, é guardado em `study-hub.sqlite.vault`; os arquivos de texto internos em `.cathub`, seus `.bak` e os rascunhos do navegador também são criptografados. O banco é desbloqueado em memória e cada gravação/commit bem-sucedido produz uma substituição atômica criptografada no disco. A migração grava primeiro uma cópia recuperável criptografada e só depois remove o SQLite original e seus arquivos auxiliares. A pequena base `vault-process-lock.sqlite` contém apenas um bloqueio entre processos, sem notas nem chaves.

Use **Bloquear cofre agora** ao sair. Encerrar o servidor também remove a chave da memória; fechar apenas a aba do navegador deixa o processo do servidor em execução e o cofre aberto. A troca da senha mestra pode usar a senha anterior ou a chave de recuperação e gera uma nova chave de recuperação. Sem senha e sem chave, o cofre não pode ser recuperado. Não use versões antigas do aplicativo sobre uma pasta que já foi migrada para o cofre.

Se a sincronização já estiver configurada, o cofre exige exatamente a mesma senha do sincronizador, incluindo espaços. A ativação força a transferência criptografada e reinicia o cursor para enviar as notas completas. Cada dispositivo mantém sua própria chave de dados aleatória e sua própria chave de recuperação; a senha mestra compartilhada é a mesma. A senha de proteção das pastas também é preservada na transferência. Atualize os aplicativos e o servidor: após a primeira transferência protegida, clientes sem suporte ao cofre e tokens antigos são recusados. Os dispositivos precisam ativar o cofre local com essa mesma senha antes de receber as notas. O protocolo legado continua disponível para bibliotecas que ainda não usam o cofre; cópias legadas em texto legível não são apagadas automaticamente.

Uma troca isolada da senha mestra enquanto a sincronização estiver ativa é bloqueada, para não separar os dispositivos. A troca da senha de um servidor que já armazena notas criptografadas também exige migração dessas notas; desativar a sincronização não recriptografa o conteúdo remoto. Mantenha a senha original até concluir uma migração coordenada. O servidor de sincronização recebe a senha durante a autenticação deste protocolo, portanto use um servidor de confiança e HTTPS ou rede protegida; o modo chamado E2E não oculta a senha do próprio servidor.

Com o cofre ativado, os novos backups JSON, os novos espelhos de notas/flashcards e o backup local também são criptografados. O comando `npm run backup:local` pode copiar o cofre bloqueado sem conhecer a senha, verificando os hashes e excluindo a galeria. Para restaurar uma cópia nativa, feche o aplicativo, preserve a pasta atual e restaure `study-hub.sqlite.vault` e `.cathub` em uma pasta de dados separada; abra com a senha ou chave de recuperação. Para importar um backup JSON criptografado pela interface, use a senha ou chave daquele backup. Backups antigos continuam dependendo das credenciais originais, mesmo após trocar a senha atual.

Em **Dados & Backup**, escolha explicitamente uma pasta no pendrive ou HD externo. Use **Criar e verificar cópia agora** ou **Ativar cópias a cada hora**. Nenhuma pasta é selecionada automaticamente. O aplicativo avisa quando o destino salvo está no mesmo volume dos dados. As versões passam por leitura, descriptografia quando necessária, validação das notas/hierarquia e SHA-256 antes de rotacionar cópias antigas. O botão **Verificar integridade** não importa notas. A restauração exige uma cópia de segurança verificada do estado atual antes de importar. As tarefas automáticas exigem o aplicativo/servidor aberto, o cofre desbloqueado e o destino disponível. Sincronização replica exclusões e não substitui essas cópias independentes.

A galeria e as exportações solicitadas pelo usuário para uso externo permanecem arquivos comuns. Backups e espelhos antigos já existentes em texto legível não são alterados automaticamente. Remover os originais durante a migração não garante apagamento físico em SSDs, snapshots, memória virtual ou hibernação; a criptografia do disco pelo Windows complementa essa proteção. Como o banco aberto fica em memória e é serializado a cada commit, bibliotecas grandes exigem mais RAM e tempo de gravação.

Estudos é instalado pela central de plugins e pode ser removido sem apagar os dados de estudo. Neste estágio, o pacote instala a ativação do módulo nativo; o código das telas continua distribuído com o aplicativo e é carregado sob demanda.

## Verificações

```powershell
npm run typecheck
npm test
npx playwright install chromium
npm run test:browser
npm run test:vault
```

Os testes de navegador usam bancos e diretórios temporários. Cobrem acesso, editor, biblioteca, organização em lote, plano, painel, modelos e chat. Provedores de IA são simulados; os testes não medem qualidade ou desempenho de um modelo real.

## Limites conhecidos

- OCR pode baixar worker, WebAssembly e idiomas no primeiro uso; não há garantia de primeiro uso sem internet.
- Sync não transporta currículo, flashcards, sessões, todo o histórico e todas as configurações. O modo chamado E2E usa a mesma senha no handshake: não fornece sigilo contra o próprio servidor. Consulte a auditoria.
- Sem colaboração em tempo real ou editor Android offline. O sincronizador Android guarda notas localmente e atende pedidos de outros dispositivos enquanto o serviço e o Tailscale estiverem ativos.
- Atualizações são verificadas e oferecidas para download; não há instalação automática com assinatura verificada.
- O build contém módulos grandes de editor, matemática, PDF e diagramas.
- A API exige SQLite e disco persistente. `portal` é apenas o portal de downloads.

Os documentos antigos em `docs/` preservam o histórico. Para o estado desta versão, use a auditoria e as notas da release.

## Google Gemini no chat

1. Crie uma chave de API no [Google AI Studio](https://aistudio.google.com/apikey). Ela é independente das credenciais OAuth usadas pelo Drive; você pode usar o mesmo projeto Google Cloud.
2. No `.env` do servidor, defina `GEMINI_API_KEY=sua_chave` e reinicie o CatHub. Nunca coloque essa chave em variáveis `VITE_` ou no frontend.
3. No Chat → Configurações, escolha **Google Gemini (nuvem)**, leia e marque a autorização de envio e clique em **Conectar e consultar modelos**.
4. Selecione um modelo disponível e clique em **Salvar conexão**. A lista é consultada na API para evitar IDs de modelos descontinuados.

A API autenticada existente (`/api/ai/settings`, `/api/ai/models`, `/api/ai/chat` e cancelamento) atende também ao Gemini. O backend usa a API REST oficial com streaming SSE, preservando histórico, fontes, texto e imagens do chat. A chave fica somente no ambiente do servidor, fora do SQLite e das exportações. Downloads e gerenciamento do Ollama continuam exclusivos do modo local.

Mensagens e o contexto incluído (notas, trechos, arquivos e imagens) são enviados ao Google apenas quando Gemini está selecionado e autorizado. O acesso ao Drive não concede leitura automática de seus arquivos ao Gemini. Cotas, preços e tratamento de dados dependem do projeto e das condições do Google; consulte o AI Studio. Nenhuma chamada paga é repetida automaticamente após falha. Para desligar, selecione **Desligada**.

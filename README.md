# CatHub · versão 1.7.0

Base pessoal de conhecimento e estudos: notas, planejamento, exercícios, revisão e IA local. React 19 + TypeScript + Vite + Tiptap no frontend; Hono + Node.js + SQLite no backend; Tauri no desktop.

Esta versão melhora o uso de livros grandes, a preservação de textos completos de OCR e a recuperação de evidências para IA local. Anexos usam streaming, PDFs aceitam leitura por intervalos de bytes e as respostas recebem trechos relevantes com os marcadores de página disponíveis. A revisão também corrige falsos conflitos de salvamento ao trocar a visualização do documento. As migrações existentes preservam os dados anteriores.

Veja as [notas da versão 1.7.0](docs/RELEASE-v1.7.0.md) para mudanças, validação e orientações de atualização.

Consulte as [notas da versão 1.2.1](docs/RELEASE-v1.2.1.md), as [notas da versão 1.2.0](docs/RELEASE-v1.2.0.md), as [notas da versão 1.1.1](docs/RELEASE-v1.1.1.md), a [auditoria da versão 1](docs/AUDITORIA-V1.md) e o [guia de releases](RELEASING.md).

## Funcionalidades

- Biblioteca com páginas/subpáginas, pastas, favoritos, organização em lote, importação de texto/Markdown, busca FTS5, backlinks e grafo.
- Editor Tiptap com tabelas, listas, imagens, detalhes, código, fórmulas e diagramas; abas, salvamento automático, revisões e lixeira.
- Plano de estudos com hierarquia de áreas a atividades, lista/Kanban, prioridades, status separado do domínio, estimativas e importação CSV.
- Exercícios, tentativas, correções, avaliações e flashcards com agendamento SM-2.
- Painel com sessões reais, Pomodoro, tarefas, metas, heatmap e gráficos.
- Chat com conversas persistentes, fontes da biblioteca, arquivos/imagens, contexto local e streaming; modelos Ollama e servidores locais compatíveis com OpenAI. A IA começa desligada.
- Leitura de PDF e OCR via Tesseract; análise de imagens depende de modelo com visão.
- Aparência, atalhos, navegação por hash e configurações unificadas.
- Sincronização de notas/imagens/metadados da biblioteca e verificação de novas releases.

- Central de plugins e Estudos com abas de painel, planejamento e flashcards.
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

O SQLite guarda notas e módulos estruturados; acompanhamento e preferências ficam em `DATA_DIR/.cathub`; anexos em `DATA_DIR/uploads`. `.env`, dados pessoais, backups e binários gerados são ignorados pelo Git.

```powershell
npm run backup:local
```

Pare as gravações antes do backup. O comando copia SQLite, uploads e `.cathub`, validando integridade e hashes. Guarde também as configurações locais necessárias em lugar seguro. A exportação JSON V6 é parcial e restaura por adição: inclui notas, imagens, currículo, exercícios, avaliações, painel, flashcards, finanças, feeds de agenda e estados dos plugins, mas não substitui a cópia integral dos dados.

## Verificações

```powershell
npm run typecheck
npm test
npx playwright install chromium
npm run test:browser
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

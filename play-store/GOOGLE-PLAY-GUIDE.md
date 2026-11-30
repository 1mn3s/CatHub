# Guia Completo de Publicação do CatHub no Google Play

Tudo que você precisa para criar e enviar o **CatHub** (`com.cathub.mobile`) no [Google Play Console](https://play.google.com/console).

---

## 1. Arquivos prontos para upload

| Item no Google Play Console | Arquivo no repositório |
| --- | --- |
| **App Bundle (`.aab`) assinado** | `dist-release/CatHub-1.0.7-google-play.aab` |
| **Ícone do app (`512×512` PNG)** | `play-store/icon-512.png` |
| **Gráfico de recursos (`1024×500` PNG)** | `play-store/feature-graphic-1024x500.png` |
| **Capturas de tela (celular)** | `play-store/screenshots/01-connect.png` e `02-connected.png` |
| **Política de Privacidade (HTML)** | `portal/privacy.html` (disponível em `https://<seu-portal-vercel>/privacy`) |

> **Importante sobre sua Keystore (`android/release.keystore`):**
> A chave de upload foi gerada localmente e **não vai para o Git** (está no `.gitignore`).
> **Faça backup imediato** dos arquivos `android/release.keystore` e `android/keystore.properties` em um cofre de senhas ou pendrive seguro! Você precisará deles para assinar todas as atualizações futuras.

---

## 2. Passo a passo no Google Play Console

### Passo A — Criar o aplicativo
1. Acesse [play.google.com/console](https://play.google.com/console) → **Criar app**.
2. **Nome do app:** `CatHub`
3. **Idioma padrão:** Português (Brasil)
4. **App ou jogo:** App
5. **Gratuito ou pago:** Gratuito
6. Marque as declarações e clique em **Criar app**.

### Passo B — Preencher a Ficha da Loja (`Crescer → Presença na loja → Ficha principal da loja`)

#### Português (Brasil) — `pt-BR`
- **Nome do app (até 30 caracteres):**
  `CatHub`
- **Descrição curta (até 80 caracteres):**
  `Cliente móvel self-hosted para suas notas, estudos, flashcards e planos.`
- **Descrição completa (até 4000 caracteres):**
  ```text
  O CatHub é o aplicativo cliente Android para a sua própria base pessoal de conhecimento e estudos (self-hosted).

  Conecte o app ao servidor CatHub rodando no seu computador, rede local Wi-Fi, Tailscale ou servidor HTTPS próprio e tenha todo o seu ambiente de estudos sincronizado em tempo real no celular.

  Principais recursos acessíveis pelo seu servidor CatHub:
  • Biblioteca organizada com páginas, subpáginas, pastas, favoritos, busca instantânea, backlinks e grafo de conhecimento.
  • Editor rico com suporte a tabelas, listas, código, fórmulas matemáticas, diagramas e anexos de imagens/arquivos.
  • Plano de estudos estruturado com visualização em lista e Kanban, prioridades e estimativas.
  • Flashcards com repetição espaçada (algoritmo SM-2), exercícios e acompanhamento de revisões.
  • Painel de produtividade com sessões de estudo, Pomodoro, metas e gráficos de progresso.
  • Privacidade total: seus dados permanecem exclusivamente no servidor controlado por você, sem anúncios e sem rastreadores.

  Requisito:
  Este aplicativo funciona como cliente de um servidor CatHub (Windows, Linux ou servidor próprio). Na primeira abertura, basta informar o endereço do seu servidor CatHub para conectar.
  ```

#### English (United States) — `en-US` *(opcional)*
- **App name:** `CatHub`
- **Short description:** `Self-hosted mobile client for your personal study hub, notes, and flashcards.`
- **Full description:**
  ```text
  CatHub is the Android client for your self-hosted personal knowledge base and study hub.

  Connect the app to your own CatHub server running on your PC, local Wi-Fi, Tailscale, or personal HTTPS domain to access and sync your notes in real time from your phone.

  Key features available through your CatHub server:
  • Knowledge library with nested pages, folders, favorites, instant search, backlinks, and graph view.
  • Rich editor with tables, checklists, code blocks, math formulas, diagrams, and image/file attachments.
  • Study planner with list and Kanban views, priorities, and progress tracking.
  • Spaced-repetition flashcards (SM-2), exercises, and assessments.
  • Study dashboard with Pomodoro timer, goals, and activity charts.
  • Private by design: your data stays on your own server with no ads and no trackers.

  Requirement:
  Requires a running CatHub server instance (desktop or self-hosted). Enter your server URL on first launch to connect.
  ```

- **Categoria:** Educação (ou Produtividade)
- **E-mail de contato:** seu e-mail de desenvolvedor
- **Gráficos:** envie `play-store/icon-512.png`, `play-store/feature-graphic-1024x500.png` e as imagens em `play-store/screenshots/` (você também pode adicionar mais 2–4 prints do app já conectado ao seu servidor!).

### Passo C — Conteúdo do app (`Monitorar e melhorar → Política e programas → Conteúdo do app`)

1. **Política de Privacidade:**
   - Publique o portal (`portal/`) na Vercel (ou GitHub Pages) e cole a URL:
     `https://<seu-dominio-portal>/privacy`
2. **Acesso ao app (MUITO IMPORTANTE para aprovação):**
   - Como o CatHub conecta-se a um servidor self-hosted, selecione **"Todas ou algumas funcionalidades são restritas"** e adicione uma instrução clara para o revisor:
     - Se você tiver um servidor CatHub de demonstração online em HTTPS, informe a URL + senha de demo.
     - Se não tiver servidor público, deixe claro que é um cliente self-hosted e forneça um servidor temporário durante a revisão para evitar rejeição por "não foi possível testar após a tela de login".
3. **Anúncios:** Não, meu app não contém anúncios.
4. **Classificação de conteúdo (IARC):** Preencha o questionário marcando "Não" para violência/conteúdo adulto/compras/compartilhamento público (resulta em classificação **Livre / Everyone**).
5. **Público-alvo:** 13 anos ou mais (ou 18+) — *evite marcar crianças menores de 13 anos para não ativar exigências extras do programa Família*.
6. **App de notícias / COVID / Governo / Saúde / Finanças:** Não para todos.
7. **Segurança dos dados (Data Safety):**
   - O app coleta ou compartilha algum dos tipos de dados obrigatórios do usuário? **Não** (o desenvolvedor não coleta nem recebe dados; o usuário conecta apenas ao próprio servidor).
   - Se o revisor perguntar sobre tráfego de rede: todos os dados trafegam apenas para o servidor configurado pelo próprio usuário.
8. **ID de publicidade:** Não utiliza ID de publicidade.

### Passo D — Enviar o `.aab` e publicar
1. No menu lateral, vá em **Testar e lançar → Testes → Teste interno** (ou **Teste fechado**, obrigatório por 14 dias com 12 testadores para contas pessoais criadas após nov/2023).
2. Clique em **Criar nova versão**.
3. Em **Assinatura de apps do Google Play**, clique em **Continuar** (deixe o Google gerenciar a chave de assinatura do app usando a sua keystore como chave de upload).
4. Arraste o arquivo `dist-release/CatHub-1.0.7-google-play.aab`.
5. Em **Notas da versão**, cole:
   ```text
   Versão inicial do CatHub para Android (v1.0.7):
   - Conexão rápida ao seu servidor CatHub (Wi-Fi local, Tailscale ou HTTPS)
   - Lista de servidores recentes e teste de conexão integrado
   - Suporte a envio de arquivos e imagens direto do celular
   ```
6. Clique em **Avançar → Salvar → Enviar alterações para revisão**.

---

## 3. Automatizar próximas atualizações via GitHub Actions (opcional)

Depois que o **primeiro upload manual** for feito no Play Console:

1. No repositório do GitHub (`Settings → Secrets and variables → Actions`), adicione os 4 secrets da keystore:
   - `ANDROID_KEYSTORE_BASE64` — rode no PowerShell para copiar o Base64:
     ```powershell
     [Convert]::ToBase64String([IO.File]::ReadAllBytes("android/release.keystore")) | Set-Clipboard
     ```
   - `ANDROID_KEYSTORE_PASSWORD` — valor de `storePassword` em `android/keystore.properties`
   - `ANDROID_KEY_ALIAS` — `cathub`
   - `ANDROID_KEY_PASSWORD` — valor de `keyPassword` em `android/keystore.properties`
2. *(Opcional, para upload automático na Play Store)*:
   - Crie uma **Conta de Serviço** no Google Cloud vinculada ao Play Console com permissão de liberar versões em **Teste interno**, gere a chave JSON e salve o conteúdo inteiro no secret `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON`.
   - A partir daí, cada push/tag de nova versão no GitHub compila o `.aab` assinado e envia automaticamente para o Teste interno do Google Play!

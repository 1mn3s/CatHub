# Guia de Empacotamento, Releases e Atualizações do CatHub

Ao preparar uma nova versão, publique sempre pelo canal de atualizações do aplicativo. Gerar um instalador local não conclui a entrega: envie as alterações para o GitHub, acompanhe o workflow até a publicação e confirme que o atualizador detecta a nova versão e o instalador correspondente.

## 1. Gerar uma nova versão (Windows `.exe`, Linux `.AppImage`/`.deb` e Android `.apk`)

1. Sincronize a versão em todos os manifestos (`package.json`, servidor, Tauri e Android):
   ```bash
   npm run version:sync -- 1.1.0
   ```
2. Faça commit e envie a main para o GitHub. O workflow cria a tag da versão ao publicar:
   ```bash
   git add -A
   git commit -m "release: v1.1.0"
   git push origin main
   ```
3. O workflow `.github/workflows/release.yml` compila automaticamente:
   - **Windows:** `CatHub-1.2.1-windows-x64-setup.exe` (instalador) + `CatHub-1.2.1-windows-x64-portable.exe`
   - **Linux:** `CatHub-1.2.1-linux-amd64.AppImage` + `CatHub-1.2.1-linux-amd64.deb` + `CatHub-1.2.1-linux-x86_64.rpm`
   - **Arch Linux / EndeavourOS:** `CatHub-1.2.1-archlinux-x86_64.pkg.tar.zst`, verificado por instalação em contêiner Arch Linux
   - **Android:** `CatHub-1.2.1-android.apk` (+ `.aab` se os secrets do Google Play estiverem configurados)
   - `install-linux.sh`, `SHA256SUMS.txt` e `latest.json`

Pushes na main publicam a versão do package.json após todos os builds. Uma nova release deve usar um novo número de versão.

Pushes na main executam validação e empacotamento; tags v* e execução manual também publicam releases. A versão padrão da execução manual vem do package.json. Consulte docs/AUDITORIA-V1.md para resultados e limites da primeira versão.

## 2. Publicar o Portal de Downloads na Vercel

1. Acesse [vercel.com/new](https://vercel.com/new) e importe o repositório `1mn3s/catHub-Site` (ou o repositório `1mn3s/CatHub` com Root Directory `portal`).
2. Clique em **Deploy** (nenhum comando de build extra é necessário).
3. Se `1mn3s/CatHub` for privado, adicione a variável `GITHUB_TOKEN` (PAT com permissão de leitura em Releases) nas Environment Variables da Vercel para que o portal e os links `/download/*` funcionem automaticamente.
4. Copie a URL gerada (ex.: `https://cathub-site.vercel.app`) e cole opcionalmente em **Configurações → Atualizações** dentro do CatHub.

### Links diretos permanentes (sempre apontam para a última versão)

Com o portal publicado na Vercel, as rotas abaixo redirecionam (`302`, sem cache no navegador) diretamente para o instalador oficial mais recente no GitHub Releases — sem precisar trocar os links quando sair uma nova versão:

- `/download/auto` (ou `/download`) — detecta automaticamente Windows, Linux ou Android
- `/download/windows` — Windows Instalador (`.exe`)
- `/download/windows-portable` — Windows Portátil (`.exe`)
- `/download/linux` — Linux AppImage (`.AppImage`)
- `/download/linux-arch` — Arch Linux / EndeavourOS (`.pkg.tar.zst`)
- `/download/linux-deb` — Linux Debian/Ubuntu (`.deb`)
- `/download/linux-rpm` — Linux Fedora/openSUSE (`.rpm`)
- `/download/install-linux` — Instalador Linux por terminal (`install-linux.sh`)
- `/download/android` — Android (`.apk`)
- `/download/checksums` — `SHA256SUMS.txt`

> Se a GitHub REST API atingir limite de requisições, o portal usa automaticamente `releases/latest/download/latest.json` como fallback. Se o repositório for privado no futuro, adicione a variável `GITHUB_TOKEN` (PAT com permissão de leitura em Releases) nas Environment Variables da Vercel.

## 3. Publicar no Google Play (`.aab` e upload automático)

O projeto Android possui dois *flavors* em `android/app/build.gradle.kts`:
- `direct` (`./gradlew assembleDirectRelease`) — gera o `.apk` de distribuição direta.
- `play` (`./gradlew bundlePlayRelease`) — gera o `.aab` sem links de download externo de `.apk`, em conformidade com as políticas do Google Play.

Para o passo a passo completo, textos da ficha da loja, gráficos e formulários do Play Console, consulte [play-store/GOOGLE-PLAY-GUIDE.md](play-store/GOOGLE-PLAY-GUIDE.md).

1. Gere sua keystore oficial (guarde-a em local seguro — nunca faça commit dela):
   ```bash
   keytool -genkey -v -keystore android/release.keystore -alias cathub -keyalg RSA -keysize 2048 -validity 10000 -storetype PKCS12
   ```
2. Para builds automáticos no GitHub Actions, adicione estes secrets no repositório (`Settings → Secrets and variables → Actions`):
   - `ANDROID_KEYSTORE_BASE64` (conteúdo da `release.keystore` em Base64)
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS` (`cathub`)
   - `ANDROID_KEY_PASSWORD`
   - `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` *(opcional — envia o `.aab` automaticamente para a faixa **Teste interno** do Google Play após o primeiro upload manual)*
3. A partir daí, toda release gera automaticamente o `.apk` (`direct`) e o `.aab` (`play`) pronto para o Google Play Console.

## Instalação Linux por terminal

Consulte [Arch Linux, Debian/Ubuntu e AppImage](docs/RELEASE-v1.1.0.md). O portal expõe `/download/linux-arch` e `/download/install-linux`. O repositório privado requer acesso autenticado pelo GitHub CLI ou um portal configurado com credencial de leitura.

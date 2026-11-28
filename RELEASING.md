# Guia de Empacotamento, Releases e Atualizações do CatHub

## 1. Gerar uma nova versão (Windows `.exe`, Linux `.AppImage`/`.deb` e Android `.apk`)

1. Sincronize a versão em todos os manifestos (`package.json`, servidor, Tauri e Android):
   ```bash
   npm run version:sync -- 1.0.1
   ```
2. Faça commit, crie a tag e envie para o GitHub:
   ```bash
   git add -A
   git commit -m "release: v1.0.1"
   git tag v1.0.1
   git push origin main v1.0.1
   ```
3. O workflow `.github/workflows/release.yml` compila automaticamente:
   - **Windows:** `CatHub-1.0.1-windows-x64-setup.exe` (instalador) + `CatHub-1.0.1-windows-x64-portable.exe`
   - **Linux:** `CatHub-1.0.1-linux-amd64.AppImage` + `CatHub-1.0.1-linux-amd64.deb`
   - **Android:** `CatHub-1.0.1-android.apk` (+ `.aab` se os secrets do Google Play estiverem configurados)
   - `SHA256SUMS.txt` e `latest.json`

Pushes na main executam validação e empacotamento; somente tags v* ou execução manual publicam uma release. A versão padrão da execução manual vem do package.json. Consulte docs/AUDITORIA-V1.md para resultados e limites da primeira versão.

## 2. Publicar o Portal de Downloads na Vercel

1. Acesse [vercel.com/new](https://vercel.com/new) e importe o repositório `1mn3s/Catstudy`.
2. Defina **Root Directory** como `portal`.
3. Clique em **Deploy** (nenhum comando de build extra é necessário).
4. Copie a URL gerada (ex.: `https://cathub-downloads.vercel.app`) e cole opcionalmente em **Configurações → Atualizações** dentro do CatHub.

> Se o repositório no GitHub for privado no futuro, adicione a variável `GITHUB_TOKEN` (PAT com permissão de leitura em Releases) nas Environment Variables da Vercel.

## 3. Preparar assinatura oficial para o Google Play (`.aab`)

Quando quiser publicar na Play Store:

1. Gere sua keystore oficial (guarde-a em local seguro — nunca faça commit dela):
   ```bash
   keytool -genkey -v -keystore android/release.keystore -alias cathub -keyalg RSA -keysize 2048 -validity 10000
   ```
2. Para builds automáticos no GitHub Actions, adicione estes 4 secrets no repositório (`Settings → Secrets and variables → Actions`):
   - `ANDROID_KEYSTORE_BASE64` (conteúdo da `release.keystore` em Base64)
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS` (`cathub`)
   - `ANDROID_KEY_PASSWORD`
3. A partir daí, toda tag `v*` gera automaticamente o `.apk` assinado **e** o `.aab` pronto para upload no Google Play Console.

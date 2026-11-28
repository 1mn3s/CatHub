# CatHub — Portal de Downloads & Atualizações

Site oficial de downloads diretos do **CatHub**, sincronizado automaticamente com as releases de [`1mn3s/CatHub`](https://github.com/1mn3s/CatHub/releases).

## Rotas de download direto (sempre na última versão)

Ao publicar na Vercel, todas as rotas abaixo redirecionam (`302`, sem cache no navegador) diretamente para o instalador oficial mais recente:

- `/download/auto` (ou `/download`) — detecta automaticamente Windows, Linux ou Android
- `/download/windows` — Windows Instalador (`.exe`)
- `/download/windows-portable` — Windows Portátil (`.exe`)
- `/download/linux` — Linux AppImage (`.AppImage`)
- `/download/linux-deb` — Linux Debian/Ubuntu (`.deb`)
- `/download/android` — Android (`.apk`)
- `/download/checksums` — `SHA256SUMS.txt`
- `/api/latest` — JSON da versão atual e histórico de releases (usado pelo verificador interno do app CatHub)

## Deploy na Vercel

1. Importe `1mn3s/catHub-Site` em [vercel.com/new](https://vercel.com/new) (nenhum comando de build extra é necessário).
2. Variáveis de ambiente opcionais:
   - `GITHUB_REPO`: padrão `1mn3s/CatHub`
   - `GITHUB_TOKEN`: necessário apenas se `1mn3s/CatHub` for privado (PAT com permissão de leitura em Releases/Contents — permite listar releases e gerar URLs temporárias assinadas de download direto sem expor o token).

## Arch Linux e terminal

- `/download/linux-arch`: pacote nativo `.pkg.tar.zst` para `pacman -U`
- `/download/install-linux`: instalador Bash para Arch, Debian/Ubuntu ou AppImage

```bash
gh auth login
gh release download --repo 1mn3s/CatHub --pattern install-linux.sh --dir cathub-install
bash cathub-install/install-linux.sh --arch
```

O download privado exige acesso ao repositório pelo GitHub CLI. O instalador fixa a tag e verifica o SHA-256 antes de instalar.

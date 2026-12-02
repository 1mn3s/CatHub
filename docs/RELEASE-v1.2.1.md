# CatHub v1.2.1

Atualização completa de todos os formatos de distribuição (Windows, Linux, Arch/EndeavourOS e Android) com foco no uso diário em Linux desktop.

## Novidades

- **Persistência de aparência no Desktop:** tema, fonte, densidade e personalizações visuais agora persistem no workspace local (`/api/workspace/appearance`) e o aplicativo desktop reutiliza portas locais fixas preferenciais (`43187`, `45187`, `47187`, `38187`), mantendo o estado consistente entre reinicializações.
- **Todos os formatos Linux atualizados:** além de `.pkg.tar.zst` (Arch Linux / EndeavourOS), `.deb` (Debian/Ubuntu) e `.AppImage`, a release agora gera e publica também o pacote `.rpm` (Fedora/openSUSE) e expõe `/download/linux-rpm` no portal.
- **Instalador Linux preparado para EndeavourOS:** `install-linux.sh` detecta automaticamente EndeavourOS, Arch, Manjaro, CachyOS e Garuda como `--arch` (além de Debian/Ubuntu `--deb`, Fedora/openSUSE `--rpm` e fallback `--appimage`), verifica SHA-256 e instala com `pacman -U`.
- **Atualizador no app (Linux):** o comando de terminal exibido em **Configurações → Atualizações** agora usa `gh release download` + execução local do script (compatível com o repositório privado e com a solicitação interativa de senha do `sudo pacman -U`).
- **Versão sincronizada:** `v1.2.1` sincronizada em servidor, frontend, desktop Tauri, pacote Arch e Android APK (`versionCode = 102019000`), mantendo integralmente o funcionamento do sincronizador Android.

## Instalar no EndeavourOS / Arch Linux

```bash
sudo pacman -Syu github-cli
gh auth login
gh release download --repo 1mn3s/CatHub --pattern install-linux.sh --dir cathub-install --clobber
bash cathub-install/install-linux.sh
cathub
```

- Os dados ficam separados em `~/.local/share/CatHub/data` (ou `$XDG_DATA_HOME/CatHub/data`), preservados entre atualizações.
- Em sessões Wayland com GPU NVIDIA, caso a janela fique em branco, inicie com `WEBKIT_DISABLE_DMABUF_RENDERER=1 cathub`.

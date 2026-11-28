# CatHub 1.0.1

- Logo oficial aplicado ao aplicativo, favicon, instalação pelo navegador, Windows, Android e portal de downloads.
- Windows: instalador com seleção de pasta e executável portátil recompilados.
- Linux: AppImage, Debian/Ubuntu `.deb` e novo pacote Arch Linux `.pkg.tar.zst`.
- Android: APK com a nova identidade visual. Continua sendo um cliente de um servidor CatHub.
- Instalador por terminal com detecção da distribuição, download autenticado pelo GitHub CLI e verificação SHA-256.
- A publicação exige a conclusão de todos os builds e a instalação do pacote Arch em um contêiner Arch Linux, com verificação das bibliotecas dinâmicas.

## Instalar no Arch Linux (x86_64)

```bash
sudo pacman -Syu github-cli
gh auth login
gh release download --repo 1mn3s/CatHub --pattern install-linux.sh --dir cathub-install
bash cathub-install/install-linux.sh --arch
cathub
```

O script usa `sudo pacman -U` para instalar o pacote e suas dependências. Para atualizar, execute novamente o script; ele consulta a última versão estável e fixa a tag durante o download. A remoção usa `sudo pacman -R cathub`. Os dados do usuário ficam separados, em `~/.local/share/CatHub` ou no diretório configurado por `XDG_DATA_HOME`.

No Debian/Ubuntu, instale `gh` e execute o script com `--deb`. Para outras distribuições x86_64, use `--appimage`: o comando `~/.local/bin/cathub` usa extração automática sem exigir FUSE 2. Sem argumento, o script detecta a distribuição.

O repositório está privado: o usuário autenticado no GitHub CLI precisa ter acesso a `1mn3s/CatHub`. Não foi publicado um pacote no AUR; o pacote nativo é distribuído pelos assets da release.

Referências de empacotamento: [Tauri / Arch](https://v2.tauri.app/distribute/aur/) e [Tauri / AppImage](https://v2.tauri.app/distribute/appimage/).

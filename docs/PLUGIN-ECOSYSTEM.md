# CatHub — Arquitetura Separada de Plugins Sob Demanda

O CatHub separa completamente o **núcleo enxuto (`web/` + `server/`)** do **ambiente independente de plugins (`plugins-workspace/`)**, garantindo inicialização leve, download sob demanda e facilidade para qualquer pessoa criar e distribuir novos plugins.

O empacotamento das 15 suítes oficiais agora compila os 41 módulos em pacotes executáveis e independentes (incluindo os plugins dedicados **CatAudio**, **CatVideo** e **CatChess**), junto com o template comunitário. A release publica `plugin-catalog.json` e os pacotes como assets separados dos instaladores. O catálogo oficial é o padrão; instalações self-hosted podem usar pacotes locais ou outro catálogo HTTPS.

As verificações incluem os motores dos módulos, contratos TypeScript, instalação e rollback, identidade e integridade dos downloads, configurações herdadas e execução real em sandbox. O roteiro de navegador está em `scripts/verify-plugin-ecosystem.mjs` e pode ser iniciado com `npm run test:plugins`.

## 1. CatHub Core (Enxuto)

- Mantém apenas os **4 plugins núcleo** embutidos (`studies`, `calendar`, `finance`, `drive-vault`).
- Nenhuma biblioteca pesada de plugin (`mathjs`, `echarts`, `maplibre-gl`, `sql.js`, `pdf-lib`, `matter-js`, `epubjs`, `wavesurfer.js`, `isomorphic-git`, `@xterm/xterm`) entra no bundle principal do `web/`.
- **Instalador de pacotes** (`server/src/modules/plugins/installer.ts` + migração `025-installed-plugin-packages.ts`):
  - Valida manifestos (`validatePluginManifest`) e integridade `SHA-256` antes de instalar.
  - Previne path traversal e bloqueia sobrescrita de plugins núcleo.
  - Instala pacotes em `<DATA_DIR>/installed-plugins/<userId>/<pluginId>/`.
  - Suporta download de catálogo remoto configurável (`catalog.json`), pacotes locais de desenvolvimento (`plugins-workspace/dist-packages/`) e importação manual de arquivos `.cathub-plugin.json`.
- **Execução isolada em Sandbox (`PluginHostWorkspace.tsx`)**:
  - Plugins baixados/comunitários rodam dentro de `<iframe sandbox="allow-scripts allow-forms allow-downloads">`.
  - Toda comunicação com o CatHub passa por uma ponte `postMessage` (`window.CatHub`) que valida cada permissão declarada no manifesto (`notes:write`, `flashcards:write`, `ai:knowledge`, `network`, `storage`).
- **Gerenciador Centralizado de Recursos** (`server/src/modules/resources/`):
  - Mantém bases offline (Kiwix ZIM, dicionários, modelos IA, mapas) separadas tanto do núcleo quanto do código dos plugins.

## 2. Ambiente Separado de Plugins (`plugins-workspace/`)

Todo o desenvolvimento, ajuste e empacotamento dos plugins (incluindo os 39 módulos / 12 suítes e plugins da comunidade) fica isolado em [`plugins-workspace/`](../plugins-workspace/README.md):

```powershell
cd plugins-workspace
npm run create-plugin -- meu-plugin
npm run build:plugin -- community/meu-plugin
```

O empacotador gera `plugins-workspace/dist-packages/<id>.cathub-plugin.json` com hash `SHA-256` e atualiza `dist-packages/catalog.json`, pronto para:
1. Importação direta na Central de Plugins (`#/plugins` → **Importar Plugin**),
2. Instalação com 1 clique via botão **Baixar** no ambiente local, ou
3. Publicação em servidor estático / portal oficial do CatHub apontado em **Catálogo Remoto**.

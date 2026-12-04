# CatHub Plugins Workspace (Ambiente Separado)

Este diretório é o **ambiente independente** para desenvolver, ajustar, testar e empacotar plugins oficiais e comunitários do CatHub — totalmente desacoplado do aplicativo principal (`web/` e `server/`).

## Estrutura

```
plugins-workspace/
├── package.json            # Dependências exclusivas dos plugins (não entram no CatHub Core!)
├── sdk/
│   ├── cathub-bridge.js    # Ponte segura window.CatHub (postMessage + permissões)
│   └── types.d.ts          # Tipagem TypeScript da API window.CatHub
├── template-plugin/        # Plugin modelo pronto para clonar e testar
├── community/              # Plugins criados por você ou pela comunidade
├── catalog/                # Código-fonte dos 39 módulos / 12 suítes separados do Core
├── scripts/
│   ├── create-plugin.mjs   # Gerador CLI de novos plugins
│   └── build-plugins.mjs   # Empacotador .cathub-plugin.json com SHA-256 + catalog.json
└── dist-packages/          # Pacotes compilados prontos para download/instalação
```

## Criar seu próprio plugin em 3 comandos

```powershell
cd plugins-workspace

# 1. Criar novo plugin a partir do template
npm run create-plugin -- meu-plugin

# 2. Editar community/meu-plugin/index.html, main.js e manifest.json
# 3. Empacotar em arquivo portátil com hash SHA-256
npm run build:plugin -- community/meu-plugin
```

Depois basta abrir o CatHub → **Central de Plugins** → **Importar Plugin** e selecionar `plugins-workspace/dist-packages/meu-plugin.cathub-plugin.json`!

## API disponível no plugin (`window.CatHub`)

Todos os plugins rodam isolados em `<iframe>` sandbox e se comunicam com o CatHub Core via `window.CatHub` (sempre respeitando as permissões declaradas em `manifest.json`):

```js
const init = await window.CatHub.ready()
// init.theme ('light' | 'dark'), init.config, init.initialQuery, init.plugin

await window.CatHub.createNote('Título', '# Conteúdo em Markdown')
await window.CatHub.createFlashcard('Pergunta', 'Resposta', 'Baralho')
await window.CatHub.indexKnowledgeForAI({ title: 'Doc', extractedText: '...' })
await window.CatHub.proxyFetch({ url: 'https://api.exemplo.org/data' })
await window.CatHub.saveConfig({ minhaOpcao: true })
await window.CatHub.notify('Operação concluída!', 'ok')
```

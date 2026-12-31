# CatHub Plugins Workspace (Ambiente Separado)

Este diretório é o **ambiente independente** para desenvolver, ajustar, testar e empacotar plugins oficiais e comunitários do CatHub — totalmente desacoplado do aplicativo principal (`web/` e `server/`).

## Preparar e verificar o catálogo completo

Na raiz do projeto, execute `npm ci`. Depois, neste diretório:

```powershell
npm ci
npm run typecheck
npm test
npm run build:all
```

O build gera as 11 suítes oficiais, com os 41 módulos, e o exemplo comunitário. Cada pacote contém sua interface, bibliotecas e assets necessários; as bibliotecas dos plugins continuam fora do bundle do Core. As bases de dados opcionais permanecem no gerenciador de recursos.

O **CatSTEM — Ciências e Matemática** reúne 15 ferramentas em um único pacote: calculadora, cálculo e gráficos, estatística, conversor de unidades, química, física, astronomia, espaço/NASA, mapas, navegação, países, clima, análise de dados, SQLite e gráficos de dados. Substitui CatScienceLab, CatCosmos, CatAtlas e CatDataStudio. Ao instalar a versão unificada, as configurações desses plugins são copiadas sem sobrescrever configurações mais recentes do CatSTEM; os dados originais são mantidos. Artigos científicos continuam no CatKnowledge e economia no CatMarkets.

`dist-packages/plugin-catalog.json` e os arquivos `.cathub-plugin.json` são publicados juntos pelo workflow de release. O CatHub usa o catálogo oficial por padrão e permite configurar outro endereço HTTPS. `CATHUB_PLUGIN_DOWNLOAD_BASE` fixa os links em uma release específica. Construir um plugin individual preserva os demais itens do catálogo local.

Para testar instalação, permissões, os 41 módulos, SQL/WASM, PDF, gravação de áudio com dispositivo simulado, notas reais e desativação no navegador, execute `npm run test:plugins` na raiz.

## Contrato do sandbox

As suítes usam a ponte v2. Configurações dos módulos são persistidas com chaves como `catcalculator.precision`. A mudança de configuração e de tema atualiza o contexto sem recarregar o iframe. Desativar a suíte encerra sua execução e desativa seus módulos.

Além das chamadas do exemplo abaixo, a ponte oferece capacidades do dispositivo, leitura limitada de recursos pertencentes ao plugin, anexos, navegação e operações locais permitidas. OCR e gravação de áudio passam pelo host, evitando as restrições de workers/cache e de microfone da origem opaca. Essas operações exigem as permissões declaradas e continuam sujeitas à disponibilidade do navegador, dos motores e das bases opcionais.

Os pacotes são validados antes da instalação, incluindo versão mínima do Core, ID solicitado e SHA-256 do catálogo. Atualizações usam uma pasta temporária e restauram a versão anterior se a gravação falhar. Configurações e o estado desativado são preservados ao reinstalar. O hash verifica integridade; importar um pacote não equivale a certificar seu autor.

## Estrutura

```
plugins-workspace/
├── package.json            # Dependências exclusivas dos plugins (não entram no CatHub Core!)
├── sdk/
│   ├── cathub-bridge.js    # Ponte segura window.CatHub (postMessage + permissões)
│   └── types.d.ts          # Tipagem TypeScript da API window.CatHub
├── template-plugin/        # Plugin modelo pronto para clonar e testar
├── community/              # Plugins criados por você ou pela comunidade
├── catalog/                # Código-fonte dos 41 módulos / 11 suítes separados do Core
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

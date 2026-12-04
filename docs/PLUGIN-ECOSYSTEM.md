# CatHub — Arquitetura do Ecossistema de Plugins (12 Suítes Consolidadas)

Este documento descreve a arquitetura modular implementada no CatHub (v1.3.0+), consolidando os **39 módulos open source** em **12 Suítes temáticas** (**Top 7 Destaques** + **5 Especializadas**) ao lado dos **4 plugins núcleo** (`studies`, `calendar`, `finance`, `drive-vault`), preservando integralmente funcionalidades, dados e a capacidade de extração individual futura.

## Suítes Consolidadas

### Top 7 Destaques
1. **CatKnowledge** (`#/plugins/catknowledge`): `CatPedia` + `CatBooks` + `CatResearch`
2. **CatLingua** (`#/plugins/catlingua`): `CatDictionary` + `CatTranslate` + `CatLanguages` + `CatGrammar`
3. **CatDocs** (`#/plugins/catdocs`): `CatPDF` + `CatOCR` + `CatReader`
4. **CatSTEM** (`#/plugins/catstem`): `CatCalculator` + `CatMath` + `CatStatistics` + `CatConverter`
5. **CatScienceLab** (`#/plugins/catsciencelab`): `CatChemistry` + `CatPhysics`
6. **CatDataStudio** (`#/plugins/catdatastudio`): `CatData` + `CatDatabase` + `CatCharts` (com fluxo integrado `SQL → ECharts`)
7. **CatDevTools** (`#/plugins/catdevtools`): `CatDev` + `CatIT` + `CatRegex` + `CatAPI` + `CatGit` + `CatTerminal`

### 5 Suítes Especializadas
8. **CatSecNet** (`#/plugins/catsecnet`): `CatCyber` + `CatNetwork`
9. **CatMediaStudio** (`#/plugins/catmediastudio`): `CatAudio` + `CatVoice` + `CatImage` + `CatMedia`
10. **CatAtlas** (`#/plugins/catatlas`): `CatMaps` + `CatNavigation` + `CatCountries` + `CatWeather`
11. **CatCosmos** (`#/plugins/catcosmos`): `CatAstronomy` + `CatSpace`
12. **CatMarkets** (`#/plugins/catmarkets`): `CatEconomy` + `CatCurrency`

> Rotas individuais (ex.: `#/plugins/catdictionary?q=algoritmo`) continuam válidas e abrem automaticamente a suíte correspondente na aba exata (`#/plugins/catlingua?tab=catdictionary&q=algoritmo`).

## 1. Visão Geral da Arquitetura

```
server/src/modules/
├── plugins/
│   ├── types.ts         # Contrato padronizado de Manifesto + validatePluginManifest()
│   ├── catalog.ts       # 39 manifestos do ecossistema (licenças, plataformas, settings, recursos)
│   ├── registry.ts      # 4 plugins core + 39 ecossistema + catálogo de distribuição futura
│   ├── service.ts       # Persistência no SQLite (plugin_states) + sanitização de settings
│   ├── routes.ts        # GET/PATCH /api/plugins, /api/plugins/catalog, /api/plugins/validate-manifest
│   └── backup.ts        # Export/Import de estados e configurações (limite ampliado p/ 250 plugins)
├── resources/
│   ├── catalog.ts       # Catálogo curado de bases ZIM, dicionários, modelos IA, mapas e runtimes
│   ├── security.ts      # Allowlist HTTPS, anti-SSRF, anti-path-traversal, validação de diretório
│   ├── service.ts       # Streaming HTTP, progresso, pausa/retomada (Range), cancelamento, SHA-256, import manual
│   └── routes.ts        # /api/resources/* (listar, baixar, pausar, cancelar, importar, excluir, settings)
└── plugin-runtime/
    ├── service.ts       # Detecção real de binários, proxy HTTP anti-SSRF, DNS/TCP/Interfaces, terminal opt-in
    └── routes.ts        # /api/plugin-runtime/*

web/src/plugins/
├── sdk/
│   ├── types.ts         # Tipos do SDK preparados para extração futura (@cathub/plugin-sdk)
│   ├── host.ts          # Ponte de integração (Notas, Flashcards, IA Local RAG, Anexos, Proxy, Recursos)
│   ├── icons.tsx        # Resolvedor unificado de ícones Lucide
│   └── PluginFrame.tsx  # Moldura padrão (ErrorBoundary, Config, Recursos, Manifesto, Tema CatHub)
├── registry.ts          # Mapa de lazy imports dinâmicos (nenhum plugin é carregado no boot)
├── PluginHostWorkspace.tsx  # Host da rota independente #/plugins/<id>?q=...
└── catalog/<plugin-id>/
    ├── service.ts       # Lógica pura, parsers, motores offline e clientes de API (testáveis em Node)
    └── view.tsx         # Interface React lazy-loaded integrada ao CatHubPluginHost
```

## 2. Reutilização e Zero Duplicação

- **CatOCR** e **CatPDF** reutilizam diretamente `web/src/features/ocr/ocrEngine.ts` (`tesseract.js`, `pdfjs-dist`, pré-processamento de contraste e renderização de páginas).
- **CatHub Core Plugins** (`studies`, `calendar`, `finance`, `drive-vault`) permanecem intactos, ativos por padrão e compatíveis com todos os backups/cofres e testes anteriores.
- **Integrações compartilhadas** via `CatHubPluginHost`:
  - **Biblioteca de Notas**: `host.createNote(title, markdown)` → `POST /api/pages`
  - **Editor de Texto**: Botões `Dict` e `Traduzir` no `BubbleMenu` de seleção em `EditorPaneImpl.tsx`
  - **Flashcards SM-2**: `host.createFlashcard(front, back, deck)` → `POST /api/flashcards`
  - **IA Local (RAG/FTS5)**: `host.indexKnowledgeForAI(...)` → `POST /api/knowledge/documents`
  - **Pesquisa Global**: Todos os 43 plugins indexados no `CommandPalette` (`Ctrl+K`)
  - **Anexos**: `host.uploadAttachment(file)` → `POST /api/uploads`
  - **Sincronização e Backup**: Estados e configurações persistidos em `plugin_states` e incluídos no backup JSON e cofre criptografado.

## 3. Gerenciador Centralizado de Recursos

Persistido via migração SQLite `024-plugin-ecosystem-resources.ts` (`installed_resources`, `resource_settings`):
- Separa completamente arquivos de conhecimento/modelos (`<DATA_DIR>/plugin-resources` ou diretório customizado) do código-fonte.
- Nenhum arquivo grande é baixado automaticamente ou versionado no Git.
- Suporta download com progresso em tempo real, pausa e retomada (`HTTP Range` + `.part`), cancelamento (`AbortController`), verificação de integridade `SHA-256`, importação manual, controle de versões/atualizações, espaço ocupado em disco e metadados de licença.

## 4. Segurança

- Validação estrita de manifestos (`validatePluginManifest`) bloqueando IDs inválidos, rotas inseguras (`..`), SemVer inválido e permissões desconhecidas.
- Proteção contra **path traversal** (`safeResolveInside`), bloqueio de diretórios de sistema, validação de origem HTTPS para downloads do catálogo e proteção anti-SSRF (bloqueio de metadados cloud `169.254.169.254` / `0.0.0.0`).
- **CatTerminal**: shell virtual seguro multiplataforma por padrão; comandos do sistema operacional exigem opt-in explícito em configuração + allowlist estrita somente leitura executada via `execFile` (nunca `shell: true`).
- Nenhum plugin externo executa código arbitrário.

## 5. Preparação para Distribuição Independente Futura

- Cada plugin declara `distribution: { packageName, extractable, minCoreVersion, sha256, catalogUrl }`.
- O endpoint `GET /api/plugins/catalog` já expõe o catálogo estruturado (schema v1) pronto para ser consumido de um repositório remoto oficial do CatHub quando os plugins forem extraídos para pacotes individuais.
- Cada pasta `web/src/plugins/catalog/<id>/` é autocontida e comunica-se exclusivamente pelo contrato `CatHubPluginHost`.

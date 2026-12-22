import type { PluginManifest, PluginPlatformMatrix } from './types.js'

const ALL_FULL: PluginPlatformMatrix = {
  windows: 'full',
  linux: 'full',
  web: 'full',
  android: 'full'
}

const DESKTOP_FIRST: PluginPlatformMatrix = {
  windows: 'full',
  linux: 'full',
  web: 'partial',
  android: 'limited',
  notes: 'Recursos nativos ou binários locais disponíveis no Desktop (Windows/Linux); fallback seguro na Web/Android.'
}

const WEB_DESKTOP_ANDROID_PARTIAL: PluginPlatformMatrix = {
  windows: 'full',
  linux: 'full',
  web: 'full',
  android: 'partial',
  notes: 'Funciona em Android com limites de memória/tela para datasets grandes.'
}

function makeDist(id: string) {
  return {
    packageName: `@cathub/plugin-${id}`,
    extractable: true,
    minCoreVersion: '1.3.0',
    sha256: null,
    catalogUrl: null
  }
}

export const ECOSYSTEM_PLUGINS: readonly PluginManifest[] = [
  // ======================== 1. CONHECIMENTO E PESQUISA ========================
  {
    id: 'catpedia',
    name: 'CatPedia',
    shortName: 'CatPedia',
    tagline: 'Wikipedia, Wikimedia Dumps e leitor local de arquivos ZIM (Kiwix)',
    description:
      'Pesquise artigos da Wikipedia/Wikimedia, importe resumos diretamente para notas ou base da IA local e inspecione arquivos ZIM (Kiwix) localmente sem depender de serviços pagos.',
    category: 'knowledge',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'book-open',
    route: '#/plugins/catpedia',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: WEB_DESKTOP_ANDROID_PARTIAL,
    license: {
      spdx: 'MIT / CC-BY-SA-4.0',
      name: 'MIT (código) · CC BY-SA 4.0 (conteúdo Wikimedia)',
      url: 'https://creativecommons.org/licenses/by-sa/4.0/',
      redistributionNotes: 'Conteúdo Wikipedia/ZIM requer atribuição CC BY-SA 4.0.'
    },
    dependencies: [
      { name: 'Wikimedia REST API', kind: 'api', license: 'CC-BY-SA-4.0', optional: true, status: 'available' },
      { name: 'ZIM Binary Header Parser (local)', kind: 'npm', license: 'MIT', optional: false, status: 'bundled' },
      { name: 'Kiwix ZIM Archives', kind: 'dataset', license: 'CC-BY-SA-4.0', optional: true, status: 'external' }
    ],
    permissions: ['network', 'filesystem', 'storage', 'notes:write', 'ai:knowledge'],
    capabilities: [
      'Busca real na Wikipedia (PT/EN/ES) via Wikimedia REST API com cache local',
      'Leitor de cabeçalho e metadados binários de arquivos .ZIM (Kiwix) 100% offline',
      'Importação de artigos para a Biblioteca de Notas e Base de Conhecimento da IA',
      'Catálogo de pacotes ZIM oficiais no Gerenciador de Recursos'
    ],
    integrations: ['notes', 'local-ai', 'search', 'sync'],
    settingsSchema: [
      {
        key: 'defaultLanguage',
        label: 'Idioma padrão da Wikipedia',
        type: 'select',
        defaultValue: 'pt',
        options: [
          { value: 'pt', label: 'Português (pt)' },
          { value: 'en', label: 'English (en)' },
          { value: 'es', label: 'Español (es)' }
        ]
      },
      { key: 'preferOfflineZim', label: 'Priorizar arquivos ZIM locais', type: 'boolean', defaultValue: false }
    ],
    resourceIds: ['kiwix-wikipedia-pt-mini', 'kiwix-wikipedia-en-top100'],
    distribution: makeDist('catpedia'),
    statusNotes: {
      implemented: [
        'Busca e leitura completa de artigos Wikipedia via proxy seguro do servidor',
        'Parser binário real de cabeçalho ZIM (magic, versão, UUID, contagem de artigos/clusters)',
        'Exportação direta para Notas e RAG da IA local'
      ],
      pending: [
        'Descompressão completa de clusters LZMA/Zstd de ZIMs multi-GB em worker nativo',
        'Indexação full-text local de dumps Wikimedia XML'
      ]
    }
  },
  {
    id: 'catdictionary',
    name: 'CatDictionary',
    shortName: 'Dicionário',
    tagline: 'FreeDict, Wiktionary, Kaikki e WordNet com criação rápida de flashcards',
    description:
      'Consulte definições, fonética, classes gramaticais, exemplos e sinônimos usando Wiktionary/FreeDict, além de carregar dicionários offline locais em JSON/FreeDict.',
    category: 'knowledge',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'book-a',
    route: '#/plugins/catdictionary',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT / CC-BY-SA-3.0 / WordNet',
      name: 'MIT · Wiktionary CC BY-SA · Princeton WordNet',
      redistributionNotes: 'Respeitar atribuição de FreeDict, Wiktionary/Kaikki e WordNet.'
    },
    dependencies: [
      { name: 'Wiktionary / Free Dictionary API', kind: 'api', license: 'CC-BY-SA-3.0', optional: true, status: 'available' },
      { name: 'Local Dictionary Loader (JSON/Kaikki/FreeDict)', kind: 'npm', license: 'MIT', optional: false, status: 'bundled' }
    ],
    permissions: ['network', 'storage', 'notes:write', 'flashcards:write'],
    capabilities: [
      'Consulta real de definições, fonética, exemplos e sinônimos (Wiktionary + Free Dictionary)',
      'Dicionário offline embutido + importação de arquivos JSON/JSONL (Kaikki/FreeDict/WordNet)',
      'Criação de Flashcard SM-2 com 1 clique a partir da definição',
      'Integração direta com seleção de texto no editor de notas'
    ],
    integrations: ['notes', 'editor', 'flashcards', 'search'],
    settingsSchema: [
      {
        key: 'defaultLanguage',
        label: 'Idioma padrão',
        type: 'select',
        defaultValue: 'pt',
        options: [
          { value: 'pt', label: 'Português' },
          { value: 'en', label: 'English' },
          { value: 'es', label: 'Español' }
        ]
      },
      { key: 'defaultDeck', label: 'Baralho padrão de flashcards', type: 'string', defaultValue: 'Vocabulário' }
    ],
    resourceIds: ['freedict-en-pt', 'kaikki-wiktionary-pt-sample', 'wordnet-en-core'],
    distribution: makeDist('catdictionary'),
    statusNotes: {
      implemented: [
        'Consulta real ao Wiktionary REST e Free Dictionary API',
        'Parser local de dicionários JSON/JSONL (formato Kaikki/WordNet)',
        'Criação de flashcards e envio para notas + ação na seleção do editor'
      ],
      pending: ['Decodificador binário nativo de arquivos .dict.dz (dictzip) FreeDict']
    }
  },
  {
    id: 'catbooks',
    name: 'CatBooks',
    shortName: 'CatBooks',
    tagline: 'Project Gutenberg, Gutendex, Open Library e OpenStax',
    description:
      'Explore livros de domínio público no Project Gutenberg (Gutendex), metadados da Open Library e livros acadêmicos gratuitos do OpenStax, salvando fichas de leitura nas suas notas.',
    category: 'knowledge',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'library',
    route: '#/plugins/catbooks',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT / Public Domain / CC-BY-4.0',
      name: 'MIT · Domínio Público (Gutenberg) · CC BY 4.0 (OpenStax)',
      redistributionNotes: 'Respeitar políticas de uso da Gutendex/Open Library e licença de cada obra.'
    },
    dependencies: [
      { name: 'Gutendex API', kind: 'api', license: 'MIT', optional: true, status: 'available' },
      { name: 'Open Library Search API', kind: 'api', license: 'CC0', optional: true, status: 'available' },
      { name: 'OpenStax Catalog Index', kind: 'dataset', license: 'CC-BY-4.0', optional: false, status: 'bundled' }
    ],
    permissions: ['network', 'storage', 'notes:write', 'curriculum:write'],
    capabilities: [
      'Pesquisa real no Project Gutenberg via Gutendex com links EPUB/TXT/HTML',
      'Busca na Open Library com capas, autores, anos e ISBNs',
      'Catálogo curado de livros abertos OpenStax (Matemática, Física, Química, Biologia, CS)',
      'Criação de ficha de leitura na Biblioteca de Notas e plano de estudos'
    ],
    integrations: ['notes', 'planner', 'local-ai', 'search'],
    settingsSchema: [
      { key: 'preferredLanguage', label: 'Idioma preferencial (ISO)', type: 'string', defaultValue: 'pt,en' }
    ],
    resourceIds: ['gutenberg-catalog-csv'],
    distribution: makeDist('catbooks'),
    statusNotes: {
      implemented: [
        'Busca real em Gutendex e Open Library',
        'Catálogo offline OpenStax com links diretos gratuitos',
        'Exportação de fichas de leitura para notas'
      ],
      pending: ['Download direto para abertura instantânea no CatReader com progresso integrado']
    }
  },
  {
    id: 'catresearch',
    name: 'CatResearch',
    shortName: 'Pesquisa',
    tagline: 'OpenAlex, arXiv e Crossref com gerador de citações ABNT/APA/BibTeX',
    description:
      'Pesquise artigos científicos reais no OpenAlex, preprints no arXiv e metadados por DOI no Crossref. Gere citações BibTeX, ABNT e APA e importe resumos para a IA local.',
    category: 'knowledge',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'microscope',
    route: '#/plugins/catresearch',
    defaultEnabled: false,
    connectivity: 'online',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT / CC0',
      name: 'MIT · Metadados CC0 (OpenAlex/Crossref)',
      redistributionNotes: 'Respeitar rate limits e polite pool do OpenAlex, arXiv e Crossref.'
    },
    dependencies: [
      { name: 'OpenAlex API', kind: 'api', license: 'CC0', optional: true, status: 'available' },
      { name: 'arXiv Atom API', kind: 'api', license: 'arXiv Terms', optional: true, status: 'available' },
      { name: 'Crossref REST API', kind: 'api', license: 'CC0', optional: true, status: 'available' }
    ],
    permissions: ['network', 'notes:write', 'ai:knowledge'],
    capabilities: [
      'Busca real em OpenAlex, arXiv (XML Atom) e Crossref por termo ou DOI',
      'Gerador offline de citações BibTeX, APA e ABNT',
      'Importação de artigo + abstract para Notas e Base RAG da IA local'
    ],
    integrations: ['notes', 'local-ai', 'search'],
    settingsSchema: [
      {
        key: 'defaultSource',
        label: 'Fonte padrão',
        type: 'select',
        defaultValue: 'openalex',
        options: [
          { value: 'openalex', label: 'OpenAlex' },
          { value: 'arxiv', label: 'arXiv' },
          { value: 'crossref', label: 'Crossref' }
        ]
      },
      {
        key: 'citationStyle',
        label: 'Formato de citação padrão',
        type: 'select',
        defaultValue: 'abnt',
        options: [
          { value: 'abnt', label: 'ABNT' },
          { value: 'apa', label: 'APA' },
          { value: 'bibtex', label: 'BibTeX' }
        ]
      }
    ],
    resourceIds: [],
    distribution: makeDist('catresearch'),
    statusNotes: {
      implemented: ['Busca real em OpenAlex, arXiv e Crossref', 'Formatadores BibTeX/ABNT/APA', 'Envio para Notas e RAG'],
      pending: ['Biblioteca local de referências com importação/exportação .bib em lote']
    }
  },
  {
    id: 'catdev',
    name: 'CatDev',
    shortName: 'CatDev',
    tagline: 'DevDocs, Zeal, MDN e Cheat.sh para consulta técnica rápida',
    description:
      'Consulte documentação técnica da MDN Web Docs e folhas de referência do Cheat.sh, além de pesquisar docsets locais Markdown/HTML estilo DevDocs/Zeal.',
    category: 'knowledge',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'code-2',
    route: '#/plugins/catdev',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT / CC-BY-SA-2.5',
      name: 'MIT · MDN CC BY-SA · Cheat.sh MIT',
      redistributionNotes: 'Docsets de terceiros seguem a licença da respectiva documentação.'
    },
    dependencies: [
      { name: 'MDN Search API', kind: 'api', license: 'CC-BY-SA-2.5', optional: true, status: 'available' },
      { name: 'Cheat.sh API', kind: 'api', license: 'MIT', optional: true, status: 'available' },
      { name: 'DevDocs / Zeal Docsets', kind: 'dataset', license: 'Various OSS', optional: true, status: 'external' }
    ],
    permissions: ['network', 'storage', 'notes:write', 'ai:knowledge'],
    capabilities: [
      'Busca real na documentação MDN Web Docs',
      'Consultas ao Cheat.sh (ex.: python/list, git/rebase, bash/tar) com saída limpa sem ANSI',
      'Snippets offline curados (HTTP, Git, SQL, Regex, Linux) + envio para notas'
    ],
    integrations: ['notes', 'local-ai', 'search'],
    settingsSchema: [
      { key: 'defaultTopic', label: 'Linguagem padrão no Cheat.sh', type: 'string', defaultValue: 'javascript' }
    ],
    resourceIds: ['devdocs-javascript-index', 'zeal-docsets-catalog'],
    distribution: makeDist('catdev'),
    statusNotes: {
      implemented: ['Busca real na MDN', 'Consulta real ao Cheat.sh via proxy seguro', 'Base offline rápida + envio para Notas'],
      pending: ['Leitor completo de pacotes .docset (SQLite dsidx) do Zeal/Dash offline']
    }
  },

  // ======================== 2. IDIOMAS E COMUNICAÇÃO ========================
  {
    id: 'cattranslate',
    name: 'CatTranslate',
    shortName: 'Tradutor',
    tagline: 'Argos Translate e LibreTranslate local ou auto-hospedado',
    description:
      'Traduza textos e parágrafos conectando-se a uma instância local/self-hosted de LibreTranslate/Argos Translate (ou endpoint aberto configurável), salvando traduções em notas ou flashcards.',
    category: 'languages',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'languages',
    route: '#/plugins/cattranslate',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT / AGPL-3.0',
      name: 'MIT (plugin) · Argos Translate MIT · LibreTranslate AGPL-3.0',
      redistributionNotes: 'Instâncias locais Argos/LibreTranslate não requerem chaves de API.'
    },
    dependencies: [
      { name: 'LibreTranslate / Argos Endpoint', kind: 'api', license: 'AGPL-3.0 / MIT', optional: true, status: 'external' },
      { name: 'MyMemory Public Fallback (opcional)', kind: 'api', license: 'Public', optional: true, status: 'available' },
      { name: 'Argos Language Models (.argosmodel)', kind: 'dataset', license: 'MIT / CC0', optional: true, status: 'external' }
    ],
    permissions: ['network', 'storage', 'notes:write', 'flashcards:write'],
    capabilities: [
      'Suporte direto a LibreTranslate local (http://127.0.0.1:5000) ou servidor customizado',
      'Fallback opcional aberto (MyMemory) para tradução imediata sem assinatura',
      'Integração com seleção de texto no editor de notas e criação de flashcards bilíngues',
      'Catálogo de pacotes Argos Translate no Gerenciador de Recursos'
    ],
    integrations: ['notes', 'editor', 'flashcards'],
    settingsSchema: [
      { key: 'endpointUrl', label: 'URL LibreTranslate / Argos local', type: 'string', defaultValue: 'http://127.0.0.1:5000' },
      { key: 'allowPublicFallback', label: 'Permitir fallback online aberto (MyMemory)', type: 'boolean', defaultValue: true },
      { key: 'defaultTargetLang', label: 'Idioma de destino padrão', type: 'string', defaultValue: 'pt' }
    ],
    resourceIds: ['argos-en-pt', 'argos-pt-en', 'argos-es-pt'],
    distribution: makeDist('cattranslate'),
    statusNotes: {
      implemented: [
        'Cliente real para LibreTranslate local/self-hosted e fallback público opcional',
        'Detecção de servidor local Argos/LibreTranslate',
        'Envio para Notas, Editor e Flashcards'
      ],
      pending: ['Execução direta de modelos .argosmodel em CTranslate2/WASM sem daemon Python']
    }
  },
  {
    id: 'catlanguages',
    name: 'CatLanguages',
    shortName: 'Idiomas',
    tagline: 'Tatoeba, JMdict e KanjiVG para estudo de idiomas e escrita',
    description:
      'Estude frases reais em contexto (Tatoeba), vocabulário japonês (JMdict/Jisho) e ordem de traços de kanji (KanjiVG SVG) com geração instantânea de flashcards SM-2.',
    category: 'languages',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'globe-2',
    route: '#/plugins/catlanguages',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT / CC-BY-2.0 / CC-BY-SA-4.0',
      name: 'MIT · Tatoeba CC BY 2.0 · JMdict CC BY-SA 4.0 · KanjiVG CC BY-SA 3.0',
      redistributionNotes: 'Atribuir EDRDG (JMdict), Tatoeba e Ulrich Apel (KanjiVG).'
    },
    dependencies: [
      { name: 'Tatoeba API', kind: 'api', license: 'CC-BY-2.0', optional: true, status: 'available' },
      { name: 'Jisho / JMdict API', kind: 'api', license: 'CC-BY-SA-4.0', optional: true, status: 'available' },
      { name: 'KanjiVG SVG Dataset', kind: 'dataset', license: 'CC-BY-SA-3.0', optional: true, status: 'external' }
    ],
    permissions: ['network', 'storage', 'notes:write', 'flashcards:write'],
    capabilities: [
      'Busca real de frases bilíngues no Tatoeba com áudio/idioma',
      'Busca de vocabulário japonês (JMdict) com leituras hiragana/romaji e significados',
      'Visualizador de código Unicode e traços KanjiVG (SVG local ou sob demanda)',
      'Criação de flashcards SM-2 para frases e kanji'
    ],
    integrations: ['notes', 'flashcards', 'planner'],
    settingsSchema: [
      { key: 'sourceLang', label: 'Idioma de estudo (ISO 639-3)', type: 'string', defaultValue: 'jpn' },
      { key: 'nativeLang', label: 'Idioma nativo (ISO 639-3)', type: 'string', defaultValue: 'por' }
    ],
    resourceIds: ['tatoeba-sentences-por-eng', 'jmdict-eng-json', 'kanjivg-svg-pack'],
    distribution: makeDist('catlanguages'),
    statusNotes: {
      implemented: ['Busca real Tatoeba e JMdict', 'Visualizador KanjiVG SVG', 'Criação de flashcards SM-2'],
      pending: ['Importador local de dumps TSV completos do Tatoeba e XML do JMdict para busca 100% offline']
    }
  },
  {
    id: 'catvoice',
    name: 'CatVoice',
    shortName: 'CatVoice',
    tagline: 'Whisper.cpp, Vosk e Piper TTS com transcrição para notas',
    description:
      'Grave áudio, transcreva fala para texto e sintetize leitura em voz alta usando motores locais do navegador (Web Speech API) e integração detectada com binários locais Whisper.cpp, Vosk e Piper TTS.',
    category: 'languages',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'mic',
    route: '#/plugins/catvoice',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: DESKTOP_FIRST,
    license: {
      spdx: 'MIT / Apache-2.0',
      name: 'MIT (Whisper.cpp / Piper) · Apache-2.0 (Vosk)',
      redistributionNotes: 'Modelos ggml/ONNX devem ser baixados sob demanda via Gerenciador de Recursos.'
    },
    dependencies: [
      { name: 'Web Speech API / MediaRecorder', kind: 'browser', license: 'W3C', optional: false, status: 'bundled' },
      { name: 'whisper.cpp (local binary)', kind: 'binary', license: 'MIT', optional: true, status: 'external' },
      { name: 'Piper TTS (local binary)', kind: 'binary', license: 'MIT', optional: true, status: 'external' },
      { name: 'Vosk Models', kind: 'dataset', license: 'Apache-2.0', optional: true, status: 'external' }
    ],
    permissions: ['microphone', 'filesystem', 'process', 'notes:write'],
    capabilities: [
      'Síntese de voz (TTS) local com seleção de vozes, velocidade e tom',
      'Gravação de áudio local (WebM) e reconhecimento de voz via Web Speech API',
      'Detecção real de binários locais whisper-cli / piper instalados no sistema',
      'Envio direto de transcrições para uma nova nota no CatHub'
    ],
    integrations: ['notes', 'attachments', 'local-ai'],
    settingsSchema: [
      { key: 'language', label: 'Idioma de fala/leitura', type: 'string', defaultValue: 'pt-BR' },
      { key: 'speechRate', label: 'Velocidade de leitura', type: 'number', defaultValue: 1 }
    ],
    resourceIds: ['whisper-ggml-tiny', 'vosk-model-small-pt', 'piper-pt-br-faber'],
    distribution: makeDist('catvoice'),
    statusNotes: {
      implemented: [
        'TTS local completo via SpeechSynthesis',
        'Gravador de áudio MediaRecorder + STT via SpeechRecognition quando disponível',
        'Detecção de binários locais whisper/piper + catálogo de modelos no Gerenciador de Recursos',
        'Transcrição direta para notas'
      ],
      pending: ['Execução embutida de whisper.cpp / Piper via WASM sem binário externo'],
      blockers: ['Binários nativos whisper.cpp e piper não vêm empacotados no bundle principal para manter o app leve']
    }
  },
  {
    id: 'catgrammar',
    name: 'CatGrammar',
    shortName: 'Gramática',
    tagline: 'LanguageTool e Hunspell para revisão ortográfica e gramatical',
    description:
      'Revise ortografia, concordância e estilo conectando a uma instância local/pública do LanguageTool ou carregando dicionários Hunspell (.dic) localmente para verificação offline.',
    category: 'languages',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'spell-check',
    route: '#/plugins/catgrammar',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: ALL_FULL,
    license: {
      spdx: 'LGPL-2.1 / MPL-2.0',
      name: 'LGPL-2.1 (LanguageTool) · MPL-2.0/GPL/LGPL (Hunspell)',
      redistributionNotes: 'Respeitar limites da API pública do LanguageTool ou rodar servidor local.'
    },
    dependencies: [
      { name: 'LanguageTool API (local ou público)', kind: 'api', license: 'LGPL-2.1', optional: true, status: 'available' },
      { name: 'Local Hunspell .dic Matcher', kind: 'npm', license: 'MIT', optional: false, status: 'bundled' }
    ],
    permissions: ['network', 'storage', 'notes:read', 'notes:write'],
    capabilities: [
      'Revisão gramatical real via LanguageTool (suporta servidor local http://127.0.0.1:8081)',
      'Verificador offline local com importação de listas Hunspell (.dic) e sugestões por distância de edição',
      'Aplicação rápida de correções sugeridas com 1 clique e exportação para Nota'
    ],
    integrations: ['notes', 'editor'],
    settingsSchema: [
      { key: 'languageToolUrl', label: 'Endpoint LanguageTool', type: 'string', defaultValue: 'https://api.languagetool.org/v2/check' },
      { key: 'language', label: 'Idioma padrão', type: 'string', defaultValue: 'pt-BR' }
    ],
    resourceIds: ['hunspell-pt-br', 'hunspell-en-us'],
    distribution: makeDist('catgrammar'),
    statusNotes: {
      implemented: [
        'Integração real com API LanguageTool (pública ou local)',
        'Corretor offline com importador de dicionário Hunspell (.dic) + sugestões Levenshtein',
        'Aplicação interativa de sugestões'
      ],
      pending: ['Parser completo de regras morfológicas de afixos (.aff) Hunspell']
    }
  },

  // ======================== 3. GEOGRAFIA E ASTRONOMIA ========================
  {
    id: 'catmaps',
    name: 'CatMaps',
    shortName: 'CatMaps',
    tagline: 'OpenStreetMap, MapLibre GL, Geofabrik e PMTiles',
    description:
      'Visualize mapas interativos com MapLibre GL JS e tiles OpenStreetMap, busque lugares via Nominatim, meça distâncias geodésicas e insira coordenadas ou mapas em suas notas.',
    category: 'geography',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'map',
    route: '#/plugins/catmaps',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: WEB_DESKTOP_ANDROID_PARTIAL,
    license: {
      spdx: 'BSD-3-Clause / ODbL-1.0',
      name: 'MapLibre BSD-3 · OpenStreetMap ODbL 1.0',
      redistributionNotes: 'Dados OpenStreetMap exigem atribuição © OpenStreetMap contributors.'
    },
    dependencies: [
      { name: 'maplibre-gl', version: '^5', kind: 'npm', license: 'BSD-3-Clause', optional: false, status: 'bundled' },
      { name: 'OpenStreetMap / Nominatim', kind: 'api', license: 'ODbL-1.0', optional: true, status: 'available' },
      { name: 'PMTiles / Geofabrik Extracts', kind: 'dataset', license: 'ODbL-1.0', optional: true, status: 'external' }
    ],
    permissions: ['network', 'storage', 'notes:write'],
    capabilities: [
      'Mapa interativo real renderizado com MapLibre GL JS + OpenStreetMap',
      'Busca geocodificada de locais (Nominatim) e marcadores clicáveis',
      'Medição offline de distância geodésica (Haversine) entre pontos',
      'Inserção de ficha geográfica e coordenadas diretamente em notas'
    ],
    integrations: ['notes', 'editor', 'search'],
    settingsSchema: [
      { key: 'defaultLat', label: 'Latitude inicial', type: 'number', defaultValue: -23.5505 },
      { key: 'defaultLon', label: 'Longitude inicial', type: 'number', defaultValue: -46.6333 }
    ],
    resourceIds: ['geofabrik-brazil-pmtiles', 'osm-world-basemap-pmtiles'],
    distribution: makeDist('catmaps'),
    statusNotes: {
      implemented: ['Mapa interativo MapLibre GL', 'Geocodificação Nominatim', 'Medição de distância e marcadores', 'Exportação para notas'],
      pending: ['Renderização offline nativa de arquivos .pmtiles via protocolo pmtiles:// sem rede']
    }
  },
  {
    id: 'catnavigation',
    name: 'CatNavigation',
    shortName: 'Rotas',
    tagline: 'Valhalla e cálculo de rotas locais com exportação GPX',
    description:
      'Calcule rotas entre coordenadas conectando a um motor local Valhalla (http://127.0.0.1:8002) ou OSRM público, além de planejador geodésico offline com distância, rumo (azimute), ETA e exportação GPX.',
    category: 'geography',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'navigation',
    route: '#/plugins/catnavigation',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT',
      name: 'MIT (Valhalla / plugin)',
      redistributionNotes: 'Motor Valhalla requer tiles locais pré-compilados para roteamento viário offline.'
    },
    dependencies: [
      { name: 'Valhalla Local Engine', kind: 'api', license: 'MIT', optional: true, status: 'external' },
      { name: 'OSRM Public Demo (opcional)', kind: 'api', license: 'BSD-2-Clause', optional: true, status: 'available' },
      { name: 'Offline Geodesic / GPX Engine', kind: 'npm', license: 'MIT', optional: false, status: 'bundled' }
    ],
    permissions: ['network', 'storage', 'notes:write'],
    capabilities: [
      'Cálculo offline de rota geodésica multi-pontos (distância Haversine, azimute, tempo estimado)',
      'Integração com servidor local Valhalla (/route) ou OSRM para roteamento viário',
      'Exportação de rota em formato GPX 1.1 padrão e resumo para Notas'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'valhallaUrl', label: 'URL do servidor Valhalla local', type: 'string', defaultValue: 'http://127.0.0.1:8002' },
      { key: 'defaultSpeedKmh', label: 'Velocidade média offline (km/h)', type: 'number', defaultValue: 60 }
    ],
    resourceIds: ['valhalla-routing-tiles-info'],
    distribution: makeDist('catnavigation'),
    statusNotes: {
      implemented: ['Roteamento geodésico offline + GPX', 'Cliente Valhalla /route e fallback OSRM', 'Exportação para Notas'],
      pending: ['Empacotamento de binário Valhalla embarcado para desktop']
    }
  },
  {
    id: 'catcountries',
    name: 'CatCountries',
    shortName: 'Países',
    tagline: 'REST Countries e GeoNames com base offline e flashcards geográficos',
    description:
      'Consulte dados geográficos, capitais, bandeiras, populações, moedas, idiomas e fusos horários de países via REST Countries e base offline embutida, criando flashcards de geografia.',
    category: 'geography',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'flag',
    route: '#/plugins/catcountries',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: ALL_FULL,
    license: {
      spdx: 'MPL-2.0 / CC-BY-4.0',
      name: 'REST Countries MPL-2.0 · GeoNames CC BY 4.0',
      redistributionNotes: 'GeoNames requer atribuição CC BY 4.0.'
    },
    dependencies: [
      { name: 'REST Countries API', kind: 'api', license: 'MPL-2.0', optional: true, status: 'available' },
      { name: 'Offline Core Countries Dataset', kind: 'dataset', license: 'CC0', optional: false, status: 'bundled' },
      { name: 'GeoNames Cities Dump', kind: 'dataset', license: 'CC-BY-4.0', optional: true, status: 'external' }
    ],
    permissions: ['network', 'storage', 'notes:write', 'flashcards:write'],
    capabilities: [
      'Consulta offline instantânea de países (capitais, regiões, ISO, moedas, coordenadas)',
      'Enriquecimento em tempo real via API REST Countries',
      'Geração de flashcards de capitais/países e exportação de ficha para notas'
    ],
    integrations: ['notes', 'flashcards', 'search'],
    settingsSchema: [
      { key: 'offlineFirst', label: 'Usar base offline antes de consultar API', type: 'boolean', defaultValue: true }
    ],
    resourceIds: ['geonames-cities15000'],
    distribution: makeDist('catcountries'),
    statusNotes: {
      implemented: ['Base offline curada + consulta REST Countries ao vivo', 'Criação de flashcards geográficos'],
      pending: ['Indexação local de dump completo GeoNames cities15000.txt']
    }
  },
  {
    id: 'catweather',
    name: 'CatWeather',
    shortName: 'Clima',
    tagline: 'Open-Meteo sem chave de API com previsão de 7 dias e cache local',
    description:
      'Consulte clima atual, temperatura, vento, precipitação e previsão de 7 dias para qualquer cidade do mundo usando a API aberta Open-Meteo (zero API key) com cache offline da última consulta.',
    category: 'geography',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'cloud-sun',
    route: '#/plugins/catweather',
    defaultEnabled: false,
    connectivity: 'online',
    platforms: ALL_FULL,
    license: {
      spdx: 'AGPL-3.0 / CC-BY-4.0',
      name: 'Open-Meteo AGPL-3.0 · Dados CC BY 4.0',
      redistributionNotes: 'Uso gratuito não comercial na API Open-Meteo sem chave.'
    },
    dependencies: [
      { name: 'Open-Meteo Forecast & Geocoding API', kind: 'api', license: 'CC-BY-4.0', optional: false, status: 'available' }
    ],
    permissions: ['network', 'storage', 'notes:write'],
    capabilities: [
      'Busca de cidades por nome via Open-Meteo Geocoding API',
      'Condições atuais + previsão diária de 7 dias + temperaturas horárias',
      'Cache local da última previsão para visualização offline'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'defaultCity', label: 'Cidade padrão', type: 'string', defaultValue: 'São Paulo' },
      {
        key: 'unit',
        label: 'Unidade de temperatura',
        type: 'select',
        defaultValue: 'celsius',
        options: [
          { value: 'celsius', label: 'Celsius (°C)' },
          { value: 'fahrenheit', label: 'Fahrenheit (°F)' }
        ]
      }
    ],
    resourceIds: [],
    distribution: makeDist('catweather'),
    statusNotes: {
      implemented: ['Geocoding + previsão 7 dias real Open-Meteo', 'Cache local offline', 'Exportar boletim para Nota'],
      pending: ['Múltiplas cidades favoritas com alertas locais']
    }
  },
  {
    id: 'catastronomy',
    name: 'CatAstronomy',
    shortName: 'Astronomia',
    tagline: 'Astronomy Engine offline e integração Stellarium Web Engine',
    description:
      'Efemérides astronômicas 100% offline com Astronomy Engine: fase e iluminação lunar, nascer/pôr do Sol e Lua, posição horizontal (azimute/altitude) dos planetas, eclipses e estações.',
    category: 'geography',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'sparkles',
    route: '#/plugins/catastronomy',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT',
      name: 'Astronomy Engine MIT · Stellarium Web GPL-3.0',
      redistributionNotes: 'Cálculos VSOP87/ELP rodam localmente sem rede.'
    },
    dependencies: [
      { name: 'astronomy-engine', version: '^2', kind: 'npm', license: 'MIT', optional: false, status: 'bundled' },
      { name: 'Stellarium Web Engine', kind: 'wasm', license: 'GPL-3.0', optional: true, status: 'planned' }
    ],
    permissions: ['storage', 'notes:write'],
    capabilities: [
      'Cálculo astronômico 100% offline de Sol, Lua e 8 planetas para qualquer data e coordenada',
      'Fase lunar visual em SVG, próximo eclipse solar/lunar e equinócios/solstícios',
      'Mapa celeste polar em SVG gerado localmente + exportação de observação para Nota'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'latitude', label: 'Latitude do observador', type: 'number', defaultValue: -23.5505 },
      { key: 'longitude', label: 'Longitude do observador', type: 'number', defaultValue: -46.6333 }
    ],
    resourceIds: ['stellarium-star-catalog-info'],
    distribution: makeDist('catastronomy'),
    statusNotes: {
      implemented: ['Efemérides completas offline via astronomy-engine', 'Mapa celeste SVG polar + fase lunar', 'Exportação para notas'],
      pending: ['Empacotamento opcional do Stellarium Web Engine WebGL/WASM']
    }
  },
  {
    id: 'catspace',
    name: 'CatSpace',
    shortName: 'CatSpace',
    tagline: 'NASA APIs (APOD, Asteroides Próximos e Biblioteca de Imagens)',
    description:
      'Explore a Foto Astronômica do Dia (APOD), objetos próximos à Terra (NeoWs) e o acervo público de imagens espaciais da NASA, importando descobertas diretamente para suas notas.',
    category: 'geography',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'rocket',
    route: '#/plugins/catspace',
    defaultEnabled: false,
    connectivity: 'online',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT / Public Domain',
      name: 'MIT · Acervo NASA Domínio Público',
      redistributionNotes: 'Usa DEMO_KEY oficial por padrão; chave própria gratuita opcional nas configurações.'
    },
    dependencies: [
      { name: 'NASA Open APIs (APOD / NeoWs / Images)', kind: 'api', license: 'Public Domain', optional: false, status: 'available' }
    ],
    permissions: ['network', 'notes:write'],
    capabilities: [
      'Consulta real à Foto Astronômica do Dia (NASA APOD)',
      'Busca na NASA Image & Video Library (sem necessidade de chave)',
      'Monitor de asteroides próximos (NeoWs) e importação para notas'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'nasaApiKey', label: 'Chave NASA API (opcional, padrão DEMO_KEY)', type: 'string', defaultValue: 'DEMO_KEY' }
    ],
    resourceIds: [],
    distribution: makeDist('catspace'),
    statusNotes: {
      implemented: ['NASA APOD, Image Library e NeoWs via proxy seguro', 'Importação de artigo astronômico para Nota'],
      pending: ['Cache local de imagens APOD favoritas para leitura offline']
    }
  },

  // ======================== 4. CIÊNCIA E MATEMÁTICA ========================
  {
    id: 'catcalculator',
    name: 'CatCalculator',
    shortName: 'Calculadora',
    tagline: 'Math.js e calculadora científica offline com variáveis e matrizes',
    description:
      'Calculadora científica e simbólica 100% offline baseada em Math.js: expressões, variáveis, matrizes, números complexos, unidades físicas, derivadas simbólicas e histórico.',
    category: 'science',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'calculator',
    route: '#/plugins/catcalculator',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'Apache-2.0',
      name: 'Math.js Apache-2.0',
      redistributionNotes: '100% local e redistribuível.'
    },
    dependencies: [
      { name: 'mathjs', version: '^14', kind: 'npm', license: 'Apache-2.0', optional: false, status: 'bundled' }
    ],
    permissions: ['storage', 'notes:write'],
    capabilities: [
      'Avaliação completa com Math.js (trigonometria, logaritmos, matrizes, complexos, unidades)',
      'Derivada simbólica e simplificação algébrica offline',
      'Teclado científico + histórico persistente + inserção de cálculo em Notas'
    ],
    integrations: ['notes', 'editor'],
    settingsSchema: [
      { key: 'precision', label: 'Casas decimais padrão', type: 'number', defaultValue: 8 }
    ],
    resourceIds: [],
    distribution: makeDist('catcalculator'),
    statusNotes: {
      implemented: ['Engine Math.js completa', 'Derivadas simbólicas e simplificação', 'Histórico e exportação para notas'],
      pending: ['Modo programador (bin/oct/hex/bitwise)']
    }
  },
  {
    id: 'catmath',
    name: 'CatMath',
    shortName: 'CatMath',
    tagline: 'Gráficos de funções interativos (JSXGraph/SVG), cálculo numérico e SymPy',
    description:
      'Plote múltiplas funções matemáticas interativamente, calcule derivadas simbólicas, integrais definidas (Simpson) e raízes numéricas offline, com suporte opcional a Python/SymPy local.',
    category: 'science',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'sigma',
    route: '#/plugins/catmath',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT / BSD-3-Clause',
      name: 'MIT · SymPy BSD-3 · JSXGraph LGPL-3.0/MIT',
      redistributionNotes: 'Motor gráfico e simbólico local sem dependência de nuvem.'
    },
    dependencies: [
      { name: 'mathjs', version: '^14', kind: 'npm', license: 'Apache-2.0', optional: false, status: 'bundled' },
      { name: 'Python + SymPy (local opcional)', kind: 'binary', license: 'BSD-3-Clause', optional: true, status: 'external' }
    ],
    permissions: ['storage', 'process', 'notes:write'],
    capabilities: [
      'Plotter cartesiano interativo com zoom, grade, múltiplas funções e inspeção de pontos',
      'Derivada simbólica, simplificação, raízes (bisseção) e integral definida numérica',
      'Detecção real de Python/SymPy local no desktop para computação simbólica avançada'
    ],
    integrations: ['notes', 'exercises'],
    settingsSchema: [
      { key: 'xMin', label: 'X mínimo padrão', type: 'number', defaultValue: -10 },
      { key: 'xMax', label: 'X máximo padrão', type: 'number', defaultValue: 10 }
    ],
    resourceIds: [],
    distribution: makeDist('catmath'),
    statusNotes: {
      implemented: ['Plotter interativo multi-funções', 'Derivada simbólica + integral Simpson + busca de raízes', 'Detecção local SymPy'],
      pending: ['Execução Pyodide/SymPy em WebAssembly no navegador']
    }
  },
  {
    id: 'catchemistry',
    name: 'CatChemistry',
    shortName: 'Química',
    tagline: 'Tabela periódica interativa completa (118 elementos) e massa molar',
    description:
      'Explore os 118 elementos químicos IUPAC com filtros por família, estado físico e busca, calcule massas molares de fórmulas químicas complexas (ex.: Ca(OH)2) e gere flashcards.',
    category: 'science',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'flask-conical',
    route: '#/plugins/catchemistry',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT / CC0',
      name: 'MIT · Dados IUPAC/PubChem Domínio Público',
      redistributionNotes: 'Base completa de 118 elementos 100% offline.'
    },
    dependencies: [
      { name: 'IUPAC 118 Elements Dataset', kind: 'dataset', license: 'CC0', optional: false, status: 'bundled' }
    ],
    permissions: ['storage', 'notes:write', 'flashcards:write'],
    capabilities: [
      'Tabela periódica interativa completa dos 118 elementos (massa, grupo, período, fase, eletronegatividade)',
      'Calculadora real de massa molar com suporte a parênteses e composição percentual',
      'Geração de flashcards de química e exportação de ficha de elemento para Notas'
    ],
    integrations: ['notes', 'flashcards', 'exercises'],
    settingsSchema: [
      { key: 'showMassDecimals', label: 'Mostrar massa atômica detalhada', type: 'boolean', defaultValue: true }
    ],
    resourceIds: [],
    distribution: makeDist('catchemistry'),
    statusNotes: {
      implemented: ['Tabela periódica completa 118 elementos', 'Calculadora de massa molar + composição percentual', 'Flashcards'],
      pending: ['Balanceador automático de equações estequiométricas']
    }
  },
  {
    id: 'catconverter',
    name: 'CatConverter',
    shortName: 'Conversor',
    tagline: 'Conversor offline de unidades físicas, digitais e científicas',
    description:
      'Converta unidades em 12 categorias (comprimento, massa, temperatura, área, volume, velocidade, tempo, armazenamento digital, pressão, energia, potência e ângulo) 100% offline.',
    category: 'science',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'arrow-left-right',
    route: '#/plugins/catconverter',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT',
      name: 'MIT',
      redistributionNotes: 'Motor de conversão offline próprio inspirado em convert-units.'
    },
    dependencies: [
      { name: 'CatConverter Units Engine', kind: 'npm', license: 'MIT', optional: false, status: 'bundled' }
    ],
    permissions: ['storage', 'notes:write'],
    capabilities: [
      '12 domínios de unidades com conversão instantânea e tabela comparativa completa',
      'Suporte preciso a escalas não-lineares (Celsius, Fahrenheit, Kelvin)',
      'Cópia rápida e envio da tabela de conversão para Notas'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'decimals', label: 'Precisão decimal', type: 'number', defaultValue: 6 }
    ],
    resourceIds: [],
    distribution: makeDist('catconverter'),
    statusNotes: {
      implemented: ['12 domínios completos offline', 'Tabela multi-unidades e fórmulas'],
      pending: ['Unidades customizadas definidas pelo usuário']
    }
  },
  {
    id: 'catstatistics',
    name: 'CatStatistics',
    shortName: 'Estatística',
    tagline: 'Simple Statistics offline: descritiva, quartis, regressão linear e histograma',
    description:
      'Analise conjuntos numéricos ou pares X/Y com Simple Statistics: média, mediana, moda, desvio-padrão, variância, quartis, IQR, regressão linear (R²) e histograma SVG 100% offline.',
    category: 'science',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'bar-chart-3',
    route: '#/plugins/catstatistics',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'ISC',
      name: 'simple-statistics ISC',
      redistributionNotes: 'Biblioteca leve e 100% offline.'
    },
    dependencies: [
      { name: 'simple-statistics', version: '^7', kind: 'npm', license: 'ISC', optional: false, status: 'bundled' }
    ],
    permissions: ['storage', 'notes:write'],
    capabilities: [
      'Estatística descritiva completa (média, mediana, moda, variância, desvio-padrão, quartis, IQR, skewness)',
      'Regressão linear simples (equação y = mx + b, correlação r e R²) para pares X,Y',
      'Histograma visual SVG e exportação de relatório estatístico para Notas'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'histogramBins', label: 'Número padrão de barras no histograma', type: 'number', defaultValue: 8 }
    ],
    resourceIds: [],
    distribution: makeDist('catstatistics'),
    statusNotes: {
      implemented: ['Estatística descritiva completa + regressão linear + histograma SVG', 'Exportação Markdown para notas'],
      pending: ['Testes de hipótese (ANOVA e qui-quadrado) com p-value interativo']
    }
  },
  {
    id: 'catphysics',
    name: 'CatPhysics',
    shortName: 'Física',
    tagline: 'Matter.js e simulações físicas 2D interativas em tempo real',
    description:
      'Experimente mecânica clássica em tempo real com Matter.js: gravidade ajustável (Terra/Lua/Marte/Zero-G), atrito, restituição, plano inclinado, pêndulo, lançamento de projéteis e telemetria.',
    category: 'science',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'atom',
    route: '#/plugins/catphysics',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT',
      name: 'Matter.js MIT',
      redistributionNotes: 'Simulador 2D 100% offline em Canvas.'
    },
    dependencies: [
      { name: 'matter-js', version: '^0.20', kind: 'npm', license: 'MIT', optional: false, status: 'bundled' }
    ],
    permissions: ['storage', 'notes:write'],
    capabilities: [
      'Engine real Matter.js renderizada em Canvas HTML5 a 60 FPS',
      'Presets didáticos: Queda Livre, Plano Inclinado, Pêndulo de Newton e Projétil',
      'Controles ao vivo de gravidade, restituição, atrito, pausa e telemetria de energia cinética'
    ],
    integrations: ['notes', 'exercises'],
    settingsSchema: [
      { key: 'gravityY', label: 'Gravidade padrão (g)', type: 'number', defaultValue: 1 }
    ],
    resourceIds: [],
    distribution: makeDist('catphysics'),
    statusNotes: {
      implemented: ['Simulador Matter.js completo com 4 laboratórios didáticos e telemetria'],
      pending: ['Gráficos em tempo real de posição/velocidade/energia por corpo selecionado']
    }
  },

  // ======================== 5. TECNOLOGIA E SEGURANÇA CIBERNÉTICA ========================
  {
    id: 'catcyber',
    name: 'CatCyber',
    shortName: 'CatCyber',
    tagline: 'Pipeline de transformações e criptografia estilo CyberChef',
    description:
      'Encadeie operações de codificação, hashing, inspeção JWT, entropia de Shannon, cifras clássicas (XOR/ROT13/César) e extração de indicadores 100% offline usando Web Crypto API.',
    category: 'tech',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'shield',
    route: '#/plugins/catcyber',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT / Apache-2.0',
      name: 'MIT (inspirado em CyberChef Apache-2.0)',
      redistributionNotes: '100% local, sem envio de dados sensíveis para fora do dispositivo.'
    },
    dependencies: [
      { name: 'Web Crypto API + CatCyber Pipeline', kind: 'browser', license: 'MIT', optional: false, status: 'bundled' }
    ],
    permissions: ['storage', 'notes:write'],
    capabilities: [
      'Receitas encadeáveis (pipeline multi-etapas): Base64, Hex, URL, ROT13, XOR, Reverse, JSON, JWT Decode',
      'Hashes reais SHA-1, SHA-256, SHA-384 e SHA-512 via Web Crypto API',
      'Cálculo de entropia de Shannon e extração de IPs/URLs/emails para estudo defensivo'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'autoBake', label: 'Executar receita automaticamente ao digitar', type: 'boolean', defaultValue: true }
    ],
    resourceIds: [],
    distribution: makeDist('catcyber'),
    statusNotes: {
      implemented: ['Pipeline multi-etapas estilo CyberChef + Web Crypto SHA + JWT + Entropia'],
      pending: ['Cifragem simétrica AES-GCM/PBKDF2 interativa e inspeção de certificados X.509']
    }
  },
  {
    id: 'catit',
    name: 'CatIT',
    shortName: 'CatIT',
    tagline: 'Caixa de ferramentas dev/infra offline estilo IT-Tools',
    description:
      'Utilitários rápidos e 100% offline para tecnologia: gerador UUID/senhas seguras, explicador Cron, calculadora CIDR/Sub-rede IPv4, conversor JSON↔CSV, Epoch/Timestamp e cores HEX/RGB/HSL.',
    category: 'tech',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'wrench',
    route: '#/plugins/catit',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT',
      name: 'MIT (inspirado em IT-Tools GPL-3.0/MIT)',
      redistributionNotes: 'Implementação própria MIT, 100% local.'
    },
    dependencies: [
      { name: 'CatIT Utilities Engine', kind: 'npm', license: 'MIT', optional: false, status: 'bundled' }
    ],
    permissions: ['storage', 'notes:write'],
    capabilities: [
      'Gerador criptográfico de UUID v4 e senhas fortes com estimativa de entropia',
      'Calculadora de sub-redes IPv4/CIDR (rede, broadcast, máscara, faixa de hosts)',
      'Conversor JSON ↔ CSV, parser de expressões Cron, Epoch/ISO Timestamp e cores HEX/RGB/HSL'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'defaultPasswordLength', label: 'Tamanho padrão de senha', type: 'number', defaultValue: 20 }
    ],
    resourceIds: [],
    distribution: makeDist('catit'),
    statusNotes: {
      implemented: ['6 módulos completos offline (UUID/Senha, CIDR, JSON↔CSV, Cron, Timestamp, Cores)'],
      pending: ['Gerador de chaves SSH/PEM e QR Code SVG offline']
    }
  },
  {
    id: 'catnetwork',
    name: 'CatNetwork',
    shortName: 'Rede',
    tagline: 'Diagnóstico local de DNS, portas TCP, HTTP e interfaces de rede',
    description:
      'Execute diagnósticos reais e seguros de rede pelo backend local: consultas DNS (A, AAAA, MX, TXT, NS), teste de conectividade TCP com latência em ms, inspeção HTTP e interfaces locais.',
    category: 'tech',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'network',
    route: '#/plugins/catnetwork',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: DESKTOP_FIRST,
    license: {
      spdx: 'MIT',
      name: 'MIT',
      redistributionNotes: 'Usa APIs nativas seguras do Node.js (dns/net/os), sem execução de shell.'
    },
    dependencies: [
      { name: 'Node.js dns / net / os', kind: 'binary', license: 'MIT', optional: false, status: 'bundled' }
    ],
    permissions: ['network', 'notes:write'],
    capabilities: [
      'Consultas DNS reais (A, AAAA, MX, TXT, NS, CNAME) via Node dns.promises',
      'Teste de conectividade TCP (host:porta) com medição de latência em ms',
      'Listagem das interfaces de rede locais e calculadora de sub-rede'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'timeoutMs', label: 'Timeout padrão (ms)', type: 'number', defaultValue: 4000 }
    ],
    resourceIds: [],
    distribution: makeDist('catnetwork'),
    statusNotes: {
      implemented: ['DNS lookup real', 'TCP reachability + latência', 'Inspeção de interfaces locais'],
      pending: ['Traceroute e consulta WHOIS/RDAP integrada']
    }
  },
  {
    id: 'catregex',
    name: 'CatRegex',
    shortName: 'Regex',
    tagline: 'Criação, validação, explicação e teste de expressões regulares',
    description:
      'Teste expressões regulares em tempo real com destaque de correspondências, tabela de grupos de captura, prévia de substituição, explicador de tokens e proteção contra travamentos.',
    category: 'tech',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'regex',
    route: '#/plugins/catregex',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT',
      name: 'MIT',
      redistributionNotes: '100% offline no navegador.'
    },
    dependencies: [
      { name: 'ECMAScript RegExp Engine', kind: 'browser', license: 'Standard', optional: false, status: 'bundled' }
    ],
    permissions: ['storage', 'notes:write'],
    capabilities: [
      'Destaque em tempo real de matches, índices e grupos nomeados/numerados',
      'Modo substituição ($1, $2) com pré-visualização imediata',
      'Explicador automático de tokens Regex + biblioteca de padrões comuns'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'defaultFlags', label: 'Flags padrão', type: 'string', defaultValue: 'gm' }
    ],
    resourceIds: [],
    distribution: makeDist('catregex'),
    statusNotes: {
      implemented: ['Workbench completo de testes, destaque, grupos, substituição e explicação de tokens'],
      pending: ['Execução isolada em Web Worker com timeout rígido contra ReDoS extremo']
    }
  },
  {
    id: 'catapi',
    name: 'CatAPI',
    shortName: 'CatAPI',
    tagline: 'Cliente HTTP REST local com coleções e inspeção de respostas',
    description:
      'Envie requisições HTTP (GET, POST, PUT, PATCH, DELETE) com cabeçalhos e corpo JSON através do proxy seguro do CatHub, inspecione status, tempo, tamanho e salve coleções locais.',
    category: 'tech',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'webhook',
    route: '#/plugins/catapi',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT',
      name: 'MIT',
      redistributionNotes: 'Requisições respeitam validação de esquema e proteção SSRF configurável.'
    },
    dependencies: [
      { name: 'CatHub Safe HTTP Proxy', kind: 'api', license: 'MIT', optional: false, status: 'bundled' }
    ],
    permissions: ['network', 'storage', 'notes:write'],
    capabilities: [
      'Cliente REST completo (GET/POST/PUT/PATCH/DELETE) sem bloqueios de CORS',
      'Visualização de status HTTP, tempo em ms, tamanho, cabeçalhos e JSON formatado',
      'Coleção local persistente de requisições e exportação de documentação para Notas'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'allowLocalhost', label: 'Permitir requisições para localhost/127.0.0.1', type: 'boolean', defaultValue: true }
    ],
    resourceIds: [],
    distribution: makeDist('catapi'),
    statusNotes: {
      implemented: ['Envio real de requisições via proxy seguro', 'Histórico/coleção persistente', 'Exportação cURL e Nota'],
      pending: ['Importação de coleções OpenAPI/Swagger e ambientes com variáveis']
    }
  },
  {
    id: 'catdatabase',
    name: 'CatDatabase',
    shortName: 'SQLite',
    tagline: 'SQLite e SQL.js (WebAssembly) 100% local no navegador',
    description:
      'Crie bancos SQLite ou abra arquivos .sqlite/.db locais diretamente no navegador via SQL.js (WASM), inspecione esquemas, execute consultas SQL e exporte resultados em CSV ou .sqlite.',
    category: 'tech',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'database',
    route: '#/plugins/catdatabase',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: WEB_DESKTOP_ANDROID_PARTIAL,
    license: {
      spdx: 'MIT / Public Domain',
      name: 'sql.js MIT · SQLite Domínio Público',
      redistributionNotes: 'Roda inteiramente em WebAssembly isolado do banco interno do CatHub.'
    },
    dependencies: [
      { name: 'sql.js', version: '^1.13', kind: 'wasm', license: 'MIT', optional: false, status: 'bundled' }
    ],
    permissions: ['filesystem', 'storage', 'notes:write'],
    capabilities: [
      'Execução real de SQLite via sql.js (WASM) com banco sandbox de exemplo pronto',
      'Abertura e exportação de arquivos .sqlite/.db locais',
      'Explorador de tabelas/colunas, visualização tabular e exportação CSV/Markdown para Notas'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'maxRows', label: 'Máximo de linhas exibidas', type: 'number', defaultValue: 200 }
    ],
    resourceIds: [],
    distribution: makeDist('catdatabase'),
    statusNotes: {
      implemented: ['Motor SQLite real via sql.js WASM', 'Importação/exportação .sqlite e CSV', 'Schema browser'],
      pending: ['Editor visual de tabelas (CRUD sem SQL manual)']
    }
  },
  {
    id: 'catterminal',
    name: 'CatTerminal',
    shortName: 'Terminal',
    tagline: 'Xterm.js com shell virtual seguro e modo local opt-in restrito',
    description:
      'Emulador de terminal real com Xterm.js: oferece um shell virtual educativo 100% seguro em todas as plataformas e modo opcional de comandos locais restritos (opt-in) no Windows/Linux.',
    category: 'tech',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'terminal',
    route: '#/plugins/catterminal',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: DESKTOP_FIRST,
    license: {
      spdx: 'MIT',
      name: 'Xterm.js MIT',
      redistributionNotes: 'Execução local no host é desativada por padrão e exige opt-in explícito.'
    },
    dependencies: [
      { name: '@xterm/xterm', version: '^5', kind: 'npm', license: 'MIT', optional: false, status: 'bundled' }
    ],
    permissions: ['process', 'storage'],
    capabilities: [
      'Emulador real Xterm.js estilizado com o tema do CatHub',
      'Shell virtual seguro integrado (help, date, calc, plugins, resources, echo, clear) em todas as plataformas',
      'Modo local restrito opt-in no Windows/Linux com allowlist de comandos somente leitura (git status, node -v, ls, pwd, python --version)'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'enableLocalHostCommands', label: 'Habilitar comandos locais seguros (Desktop)', type: 'boolean', defaultValue: false },
      { key: 'fontSize', label: 'Tamanho da fonte', type: 'number', defaultValue: 13 }
    ],
    resourceIds: [],
    distribution: makeDist('catterminal'),
    statusNotes: {
      implemented: ['Xterm.js real', 'Shell virtual multiplataforma', 'Executor local restrito opt-in com allowlist estrita'],
      pending: ['Sessão PTY interativa completa (node-pty) com isolamento por workspace']
    }
  },
  {
    id: 'catgit',
    name: 'CatGit',
    shortName: 'CatGit',
    tagline: 'isomorphic-git offline para criar repositórios, commits e branches',
    description:
      'Pratique e gerencie repositórios Git reais diretamente no CatHub usando isomorphic-git: inicialize repositórios, edite arquivos, faça stage, commit, crie branches e inspecione o histórico.',
    category: 'tech',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'git-branch',
    route: '#/plugins/catgit',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT',
      name: 'isomorphic-git MIT',
      redistributionNotes: 'Motor Git puro em JavaScript, 100% offline.'
    },
    dependencies: [
      { name: 'isomorphic-git', version: '^1', kind: 'npm', license: 'MIT', optional: false, status: 'bundled' }
    ],
    permissions: ['storage', 'notes:write'],
    capabilities: [
      'Operações Git reais via isomorphic-git (init, add, commit, log, branch, checkout, statusMatrix)',
      'Editor de arquivos no repositório local sandbox + visualização de histórico de commits',
      'Exportação do log de commits para Notas'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'authorName', label: 'Nome do autor Git', type: 'string', defaultValue: 'CatHub User' },
      { key: 'authorEmail', label: 'E-mail do autor Git', type: 'string', defaultValue: 'user@cathub.local' }
    ],
    resourceIds: [],
    distribution: makeDist('catgit'),
    statusNotes: {
      implemented: ['Repositório Git real com isomorphic-git (init/add/commit/log/branch/status)'],
      pending: ['Clone/Push HTTPS com persistência IndexedDB/filesystem do workspace']
    }
  },

  // ======================== 6. MULTIMÍDIA E DOCUMENTOS ========================
  {
    id: 'catmedia',
    name: 'CatMedia',
    shortName: 'CatMedia',
    tagline: 'FFmpeg local e processamento de áudio/vídeo com corte e extração',
    description:
      'Inspecione metadados de mídia, capture quadros (frames PNG) de vídeos no navegador e converta/corte arquivos usando FFmpeg local quando disponível no Desktop.',
    category: 'media',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'film',
    route: '#/plugins/catmedia',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: DESKTOP_FIRST,
    license: {
      spdx: 'MIT / LGPL-2.1 / GPL-2.0',
      name: 'MIT (plugin) · FFmpeg LGPL/GPL',
      redistributionNotes: 'Não redistribui binários FFmpeg GPL; usa FFmpeg do sistema ou download separado.'
    },
    dependencies: [
      { name: 'HTML5 Media / Canvas Capture', kind: 'browser', license: 'W3C', optional: false, status: 'bundled' },
      { name: 'FFmpeg (binário local)', kind: 'binary', license: 'LGPL-2.1/GPL', optional: true, status: 'external' }
    ],
    permissions: ['filesystem', 'process', 'attachments:write'],
    capabilities: [
      'Reprodutor e inspetor local de mídia (duração, resolução, tamanho, MIME)',
      'Extração offline de frames em PNG de qualquer ponto do vídeo + gravação de trechos',
      'Detecção real do binário FFmpeg local no servidor + endpoint seguro para conversão/corte sem shell injection'
    ],
    integrations: ['notes', 'attachments'],
    settingsSchema: [
      { key: 'defaultFormat', label: 'Formato de saída padrão (FFmpeg)', type: 'string', defaultValue: 'mp3' }
    ],
    resourceIds: ['ffmpeg-wasm-core-info'],
    distribution: makeDist('catmedia'),
    statusNotes: {
      implemented: ['Inspetor de vídeo/áudio + extração de frames PNG offline', 'Detecção e ponte segura FFmpeg local'],
      pending: ['Carregamento sob demanda de @ffmpeg/ffmpeg WASM para conversão avançada na Web']
    }
  },
  {
    id: 'catimage',
    name: 'CatImage',
    shortName: 'Imagens',
    tagline: 'Processamento de imagens offline (filtros, Sobel, histograma e OpenCV.js)',
    description:
      'Processe imagens localmente sem upload externo: escala de cinza, brilho/contraste, limiarização (threshold), detecção de bordas Sobel, blur, rotação, redimensionamento e histograma RGB.',
    category: 'media',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'image',
    route: '#/plugins/catimage',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT / Apache-2.0',
      name: 'MIT · OpenCV.js Apache-2.0',
      redistributionNotes: 'Pipeline Canvas nativo incluído; OpenCV.js WASM disponível via Gerenciador de Recursos.'
    },
    dependencies: [
      { name: 'Canvas 2D Pixel Engine', kind: 'browser', license: 'W3C', optional: false, status: 'bundled' },
      { name: 'OpenCV.js (WASM opcional)', kind: 'wasm', license: 'Apache-2.0', optional: true, status: 'external' }
    ],
    permissions: ['filesystem', 'storage', 'attachments:write', 'notes:write'],
    capabilities: [
      'Pipeline offline em tempo real: Grayscale, Sepia, Invert, Brilho/Contraste, Box Blur, Sobel Edges, Threshold',
      'Rotação 90°, espelhamento, redimensionamento e histograma de luminância',
      'Exportação PNG/JPEG e envio direto como anexo do CatHub'
    ],
    integrations: ['notes', 'attachments'],
    settingsSchema: [
      { key: 'exportFormat', label: 'Formato de exportação', type: 'select', defaultValue: 'image/png', options: [{ value: 'image/png', label: 'PNG' }, { value: 'image/jpeg', label: 'JPEG' }] }
    ],
    resourceIds: ['opencv-js-wasm'],
    distribution: makeDist('catimage'),
    statusNotes: {
      implemented: ['Pipeline completo de processamento de pixels offline + Sobel + histograma + upload como anexo'],
      pending: ['Carregamento dinâmico de opencv.js WASM para visão computacional avançada (Canny, contornos, homografia)']
    }
  },
  {
    id: 'catocr',
    name: 'CatOCR',
    shortName: 'CatOCR',
    tagline: 'Tesseract.js reutilizando integralmente o motor OCR do CatHub',
    description:
      'Workspace dedicado de reconhecimento óptico de caracteres (OCR) para imagens e páginas de PDF, reutilizando diretamente a infraestrutura existente de Tesseract.js e PDF.js do CatHub.',
    category: 'media',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'scan-text',
    route: '#/plugins/catocr',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: ALL_FULL,
    license: {
      spdx: 'Apache-2.0',
      name: 'Tesseract.js Apache-2.0',
      redistributionNotes: 'Reutiliza ocrEngine.ts já presente no núcleo do CatHub (zero duplicação).'
    },
    dependencies: [
      { name: 'tesseract.js (CatHub core)', version: '^7.0.0', kind: 'npm', license: 'Apache-2.0', optional: false, status: 'bundled' },
      { name: 'pdfjs-dist (CatHub core)', version: '^6.5.438', kind: 'npm', license: 'Apache-2.0', optional: false, status: 'bundled' }
    ],
    permissions: ['filesystem', 'storage', 'notes:write', 'ai:knowledge'],
    capabilities: [
      'Reutilização direta do ocrEngine.ts (Tesseract.js + pré-processamento de contraste + PDF.js)',
      'Seleção de idioma (Português, Inglês, PT+EN) com barra de progresso real',
      'Envio direto do texto extraído para uma Nota ou para a Base de Conhecimento da IA'
    ],
    integrations: ['notes', 'local-ai', 'attachments'],
    settingsSchema: [
      {
        key: 'defaultLang',
        label: 'Idioma OCR padrão',
        type: 'select',
        defaultValue: 'por',
        options: [
          { value: 'por', label: 'Português (por)' },
          { value: 'eng', label: 'English (eng)' },
          { value: 'por+eng', label: 'Português + English' }
        ]
      },
      { key: 'enhanceContrast', label: 'Realçar contraste automaticamente', type: 'boolean', defaultValue: true }
    ],
    resourceIds: ['tesseract-por-traineddata', 'tesseract-eng-traineddata'],
    distribution: makeDist('catocr'),
    statusNotes: {
      implemented: ['OCR real de imagens e PDFs reutilizando ocrEngine.ts', 'Integração com Notas e IA Local'],
      pending: ['OCR em lote multi-arquivos com fila persistente']
    }
  },
  {
    id: 'catpdf',
    name: 'CatPDF',
    shortName: 'CatPDF',
    tagline: 'PDF.js e pdf-lib offline: visualizar, extrair texto, mesclar e dividir',
    description:
      'Ferramenta completa de PDFs 100% offline: visualize páginas com PDF.js, extraia texto para Notas/IA, mescle múltiplos PDFs, rotacione e extraia intervalos de páginas com pdf-lib.',
    category: 'media',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'file-text',
    route: '#/plugins/catpdf',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'Apache-2.0 / MIT',
      name: 'PDF.js Apache-2.0 · pdf-lib MIT',
      redistributionNotes: 'Processamento 100% local, nenhum documento é enviado a servidores externos.'
    },
    dependencies: [
      { name: 'pdfjs-dist (CatHub core)', version: '^6.5.438', kind: 'npm', license: 'Apache-2.0', optional: false, status: 'bundled' },
      { name: 'pdf-lib', version: '^1.17', kind: 'npm', license: 'MIT', optional: false, status: 'bundled' }
    ],
    permissions: ['filesystem', 'storage', 'notes:write', 'ai:knowledge'],
    capabilities: [
      'Visualização de páginas e extração de texto reutilizando loadPdfDocument (PDF.js)',
      'Mesclagem real de múltiplos PDFs, extração de intervalo de páginas e rotação via pdf-lib',
      'Criação de PDF a partir de texto e envio de conteúdo extraído para Notas ou IA Local'
    ],
    integrations: ['notes', 'local-ai', 'attachments'],
    settingsSchema: [
      { key: 'renderScale', label: 'Escala de renderização padrão', type: 'number', defaultValue: 1.5 }
    ],
    resourceIds: [],
    distribution: makeDist('catpdf'),
    statusNotes: {
      implemented: ['Visualização PDF.js + extração de texto', 'Merge, split e rotação reais com pdf-lib', 'Envio para Notas e RAG'],
      pending: ['Anotações livres desenhadas sobre páginas do PDF']
    }
  },
  {
    id: 'catreader',
    name: 'CatReader',
    shortName: 'Leitor EPUB',
    tagline: 'EPUB.js offline com sumário, tipografia e envio de trechos para notas',
    description:
      'Abra e leia livros digitais .epub localmente com EPUB.js: navegação por capítulos (TOC), ajuste de fonte, adaptação ao tema claro/escuro do CatHub e captura de citações para notas e flashcards.',
    category: 'media',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'book-open-text',
    route: '#/plugins/catreader',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'BSD-2-Clause',
      name: 'EPUB.js BSD-2-Clause',
      redistributionNotes: 'Leitura 100% local de arquivos .epub do usuário.'
    },
    dependencies: [
      { name: 'epubjs', version: '^0.3', kind: 'npm', license: 'BSD-2-Clause', optional: false, status: 'bundled' }
    ],
    permissions: ['filesystem', 'storage', 'notes:write', 'flashcards:write'],
    capabilities: [
      'Renderização real de livros .epub locais via EPUB.js',
      'Sumário (TOC) navegável, paginação anterior/próximo e controle de tamanho de fonte',
      'Envio de citações e anotações de leitura para a Biblioteca de Notas ou Flashcards'
    ],
    integrations: ['notes', 'flashcards'],
    settingsSchema: [
      { key: 'fontSizePct', label: 'Tamanho da fonte (%)', type: 'number', defaultValue: 105 }
    ],
    resourceIds: [],
    distribution: makeDist('catreader'),
    statusNotes: {
      implemented: ['Leitor real EPUB.js com TOC, paginação e captura de anotações'],
      pending: ['Persistência automática da posição CFI por livro no SQLite']
    }
  },
  {
    id: 'cataudio',
    name: 'CatAudio',
    shortName: 'Áudio',
    tagline: 'Gravação local de aulas e reuniões (mic + áudio interno) com transcrição offline via whisper.cpp',
    description:
      'Grave microfone, áudio interno do computador ou ambos simultaneamente com escrita incremental em disco (Opus), marcadores com timestamps, gravação em segundo plano, biblioteca local com controle de velocidade e transcrição offline opcional via whisper.cpp integrada às Notas Markdown do CatHub.',
    category: 'media',
    version: '1.0.0',
    lifecycle: 'experimental',
    icon: 'audio-waveform',
    route: '#/plugins/cataudio',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: {
      windows: 'full',
      linux: 'full',
      web: 'partial',
      android: 'limited',
      notes: 'Linux (PipeWire/PulseAudio) e Windows (DirectShow/Loopback e áudio do sistema via navegador) suportam gravação longa incremental em disco e transcrição local com whisper.cpp.'
    },
    license: {
      spdx: 'MIT',
      name: 'CatHub MIT · whisper.cpp MIT (opcional) · FFmpeg LGPL/GPL (opcional)',
      redistributionNotes: 'Gravação e biblioteca funcionam 100% offline. Modelos Whisper e binários externos são opcionais e nunca embutidos no instalador principal.'
    },
    dependencies: [
      { name: 'ffmpeg (sistema)', version: 'opcional', kind: 'binary', license: 'LGPL/GPL', optional: true, status: 'external', notes: 'Necessário para captura nativa de áudio interno no SO e preparação de áudio para transcrição.' },
      { name: 'whisper.cpp (whisper-cli)', version: 'opcional', kind: 'binary', license: 'MIT', optional: true, status: 'external', notes: 'Motor offline de transcrição local por CPU ou GPU.' }
    ],
    permissions: ['microphone', 'filesystem', 'storage', 'process', 'network', 'notes:write'],
    capabilities: [
      'Captura de microfone, áudio interno do sistema ou ambos simultaneamente com volumes independentes',
      'Escrita incremental em disco (Opus) otimizada para aulas de 2 a 4 horas com recuperação após interrupção',
      'Gravação em segundo plano com indicador persistente e marcadores com timestamps',
      'Biblioteca local com reprodução por streaming, velocidade (0.5x–2x), renomeação, importação e exportação',
      'Transcrição offline opcional com whisper.cpp (PT-BR e multilíngue, CPU/GPU, cancelável, edição e anonimização)',
      'Gerenciador opcional de modelos Whisper (Tiny, Base, Small, Medium, Large v3 Turbo) com validação de integridade',
      'Conversão direta para Nota Markdown do CatHub e exportação em MD, TXT, SRT, VTT e áudio'
    ],
    integrations: ['notes'],
    settingsSchema: [
      {
        key: 'defaultSource',
        label: 'Fonte de áudio padrão',
        type: 'select',
        defaultValue: 'mic',
        options: [
          { value: 'mic', label: 'Microfone' },
          { value: 'system', label: 'Áudio interno' },
          { value: 'both', label: 'Microfone + Áudio interno' }
        ]
      },
      { key: 'bitrateKbps', label: 'Taxa de bits Opus (kbps)', type: 'number', defaultValue: 64 },
      { key: 'defaultPlaybackRate', label: 'Velocidade inicial de reprodução', type: 'number', defaultValue: 1 },
      {
        key: 'defaultLanguage',
        label: 'Idioma padrão da transcrição',
        type: 'select',
        defaultValue: 'pt',
        options: [
          { value: 'pt', label: 'Português (Brasil)' },
          { value: 'auto', label: 'Detecção automática' },
          { value: 'en', label: 'Inglês' },
          { value: 'es', label: 'Espanhol' }
        ]
      },
      { key: 'defaultModelId', label: 'Modelo Whisper padrão', type: 'string', defaultValue: '' },
      { key: 'threads', label: 'Limite de threads CPU (0 = automático)', type: 'number', defaultValue: 0 },
      { key: 'useGpu', label: 'Usar aceleração GPU quando disponível', type: 'boolean', defaultValue: true },
      { key: 'whisperBinaryPath', label: 'Caminho opcional do binário whisper.cpp', type: 'string', defaultValue: '' },
      { key: 'privacyNoticeDismissed', label: 'Ocultar aviso inicial de privacidade', type: 'boolean', defaultValue: false }
    ],
    resourceIds: [
      'cataudio-whisper-tiny',
      'cataudio-whisper-base',
      'cataudio-whisper-small',
      'cataudio-whisper-medium',
      'cataudio-whisper-large-v3-turbo'
    ],
    distribution: makeDist('cataudio'),
    statusNotes: {
      implemented: [
        'Gravador local incremental (mic, áudio interno e ambos) com segundo plano e indicador persistente',
        'Biblioteca local com reprodução por streaming, velocidade, marcadores, importação e recuperação',
        'Transcrição offline via whisper.cpp com gerenciador de modelos, edição, anonimização e exportação MD/TXT/SRT/VTT'
      ],
      pending: ['Transcrição em tempo real (planejada para versão futura)']
    }
  },
  {
    id: 'catvideo',
    name: 'CatVideo',
    shortName: 'Vídeos',
    tagline: 'Baixe vídeos de pesquisa (YouTube, Vimeo, links diretos e arquivos locais) e embuta no meio do texto',
    description:
      'Central de vídeos para pesquisa: baixe vídeos via yt-dlp ou links diretos (.mp4/.webm), envie arquivos locais para o armazenamento offline do CatHub e insira o player de vídeo diretamente onde quiser no texto das notas (via barra do editor, comando /video ou pela tela do plugin).',
    category: 'media',
    version: '1.0.0',
    lifecycle: 'experimental',
    icon: 'film',
    route: '#/plugins/catvideo',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: {
      windows: 'full',
      linux: 'full',
      web: 'partial',
      android: 'partial'
    },
    license: {
      spdx: 'MIT',
      name: 'CatHub MIT · yt-dlp Unlicense (binário opcional do usuário)',
      redistributionNotes:
        'Links diretos (.mp4/.webm) e upload local funcionam sem dependências externas. Para sites como YouTube/Vimeo, utiliza yt-dlp instalado pelo usuário no sistema.'
    },
    dependencies: [
      { name: 'yt-dlp (sistema)', version: 'opcional', kind: 'binary', license: 'Unlicense', optional: true, status: 'external' },
      { name: 'ffmpeg (sistema)', version: 'opcional', kind: 'binary', license: 'LGPL/GPL', optional: true, status: 'external' }
    ],
    permissions: ['network', 'process', 'storage', 'attachments:write', 'notes:read', 'notes:write'],
    capabilities: [
      'Download de vídeos por URL via yt-dlp (YouTube, Vimeo e centenas de sites) com escolha de qualidade (480p/720p/1080p)',
      'Download direto de links .mp4/.webm/.mov e upload local com streaming HTTP Range',
      'Desbloqueia botão de vídeo e comando /video no editor de notas para embutir o player exatamente onde está o cursor',
      'Biblioteca local de vídeos pesquisável com opção de inserir em qualquer nota existente ou criar nova nota com o vídeo'
    ],
    integrations: ['notes', 'attachments'],
    settingsSchema: [
      {
        key: 'defaultQuality',
        label: 'Qualidade padrão de download',
        type: 'select',
        defaultValue: '720',
        options: [
          { value: '480', label: '480p (leve)' },
          { value: '720', label: '720p (HD)' },
          { value: '1080', label: '1080p (Full HD)' },
          { value: 'best', label: 'Melhor disponível' }
        ]
      }
    ],
    resourceIds: [],
    distribution: makeDist('catvideo'),
    statusNotes: {
      implemented: [
        'Download via yt-dlp e links diretos (.mp4/.webm/.mov) com armazenamento local em streaming',
        'Upload de vídeos locais e biblioteca pesquisável com preview',
        'Player de vídeo inline nas notas (barra do editor, /video e inserção a partir do plugin)'
      ],
      pending: ['Transcrição automática de áudio do vídeo para notas via Whisper']
    }
  },
  {
    id: 'catchess',
    name: 'CatChess',
    shortName: 'Xadrez',
    tagline: 'Estudo prático de xadrez offline + Treinador/Adversário opcional com IA Local (Ollama) e Google Gemini',
    description:
      'Academia completa de xadrez no CatHub: treine 22 táticas clássicas com rating ELO, pratique aberturas e finais essenciais, jogue contra o motor tático offline (4 níveis), contra sua IA Local (Ollama/LM Studio) ou Google Gemini com explicação lance a lance, analise posições em FEN/PGN e salve direto como Notas ou Flashcards SM-2.',
    category: 'productivity',
    version: '1.1.0',
    lifecycle: 'stable',
    icon: 'crown',
    route: '#/plugins/catchess',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT',
      name: 'CatHub MIT',
      redistributionNotes: 'Motor de regras, IA alfa-beta e acervo didático de táticas/aberturas/finais implementados nativamente sem dependências externas.'
    },
    dependencies: [],
    permissions: ['storage', 'notes:write', 'flashcards:write'],
    capabilities: [
      'Tabuleiro interativo completo com arrastar/soltar, clique, setas de dica, promoção e regras FIDE completas (roque, en passant, 50 lances, repetição)',
      'Treinador de Táticas com rating ELO, sequência de acertos, filtros por motivo tático (garfo, cravada, espeto, sacrifício, descoberto, mates em 1-3) e explicação de cada lance',
      'Repertório de Aberturas interativo (Italiana, Ruy Lopez, Siciliana, Gambito da Dama, Francesa, Londres, Caro-Kann, Índia do Rei) com explicação estratégica lance a lance',
      'Treino de Finais Essenciais (Lucena, Philidor, Oposição, Mate de Torre/Dama/Dois Bispos) contra motor IA local',
      'Partida contra IA (4 níveis) ou 2 jogadores com relógio (Bullet/Blitz/Rápida/Clássico), barra de avaliação em tempo real, dicas de melhor lance e análise PGN/FEN',
      'Exportação direta de posições, partidas e táticas para Notas Markdown e Flashcards SM-2 do CatHub'
    ],
    integrations: ['notes', 'flashcards'],
    settingsSchema: [
      {
        key: 'defaultAiLevel',
        label: 'Nível padrão da IA',
        type: 'select',
        defaultValue: 'club',
        options: [
          { value: 'beginner', label: 'Iniciante (~800)' },
          { value: 'casual', label: 'Intermediário (~1200)' },
          { value: 'club', label: 'Clube (~1550)' },
          { value: 'master', label: 'Mestre (~1900)' }
        ]
      },
      {
        key: 'boardTheme',
        label: 'Tema do tabuleiro',
        type: 'select',
        defaultValue: 'classic',
        options: [
          { value: 'classic', label: 'Madeira Clássica' },
          { value: 'tournament', label: 'Torneio Verde' },
          { value: 'slate', label: 'Ardósia Escura' }
        ]
      },
      {
        key: 'soundEnabled',
        label: 'Sons do tabuleiro (lances, capturas e xeque)',
        type: 'boolean',
        defaultValue: true
      }
    ],
    resourceIds: [],
    distribution: makeDist('catchess'),
    statusNotes: {
      implemented: [
        'Motor completo de regras FIDE, parser/exportador FEN e SAN/PGN, IA local alfa-beta com avaliação em tempo real',
        'Treinador de Táticas por motivo com ELO, Repertório de Aberturas, Finais Essenciais, Jogar vs IA/2P com relógio e Análise FEN/PGN',
        'Integração direta com Notas Markdown e Flashcards SM-2 do CatHub'
      ],
      pending: []
    }
  },

  // ======================== 7. DADOS E ECONOMIA ========================
  {
    id: 'cateconomy',
    name: 'CatEconomy',
    shortName: 'Economia',
    tagline: 'APIs públicas do IBGE e Banco Central do Brasil (SGS)',
    description:
      'Acompanhe séries econômicas oficiais brasileiras diretamente das APIs abertas do Banco Central (Selic, IPCA, CDI, PTAX Dólar, IGP-M) e localidades/indicadores do IBGE sem chave de API.',
    category: 'data',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'landmark',
    route: '#/plugins/cateconomy',
    defaultEnabled: false,
    connectivity: 'online',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT / Dados Abertos BR',
      name: 'MIT · Dados Públicos IBGE & BCB',
      redistributionNotes: 'Dados governamentais abertos sem exigência de chave.'
    },
    dependencies: [
      { name: 'Banco Central do Brasil SGS API', kind: 'api', license: 'Dados Abertos', optional: false, status: 'available' },
      { name: 'IBGE Localidades / Agregados API', kind: 'api', license: 'Dados Abertos', optional: false, status: 'available' }
    ],
    permissions: ['network', 'storage', 'notes:write'],
    capabilities: [
      'Consulta real às séries temporais do BCB SGS (Selic 432, IPCA 433, CDI 12, Dólar PTAX 1, IGP-M 189)',
      'Consulta de estados e municípios na API oficial de Localidades do IBGE',
      'Gráfico de tendência SVG + cache local e exportação de relatório para Notas'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'defaultSeriesCode', label: 'Série BCB SGS padrão', type: 'string', defaultValue: '432' }
    ],
    resourceIds: [],
    distribution: makeDist('cateconomy'),
    statusNotes: {
      implemented: ['Consultas reais BCB SGS e IBGE Localidades via proxy seguro', 'Gráfico de série + exportação para Notas'],
      pending: ['Comparador multi-séries com deflação automática pelo IPCA']
    }
  },
  {
    id: 'catcurrency',
    name: 'CatCurrency',
    shortName: 'Câmbio',
    tagline: 'Frankfurter (Banco Central Europeu) com histórico e conversão múltipla',
    description:
      'Converta moedas com taxas oficiais de referência via API aberta Frankfurter (zero chave de API), visualize histórico de 30 dias e mantenha cache offline das últimas cotações.',
    category: 'data',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'coins',
    route: '#/plugins/catcurrency',
    defaultEnabled: false,
    connectivity: 'hybrid',
    platforms: ALL_FULL,
    license: {
      spdx: 'MIT',
      name: 'Frankfurter MIT · Taxas BCE',
      redistributionNotes: 'API open source gratuita sem limites comerciais restritivos.'
    },
    dependencies: [
      { name: 'Frankfurter API', kind: 'api', license: 'MIT', optional: false, status: 'available' }
    ],
    permissions: ['network', 'storage', 'notes:write'],
    capabilities: [
      'Conversão real entre moedas (BRL, USD, EUR, GBP, JPY, CAD, CHF, etc.) via Frankfurter',
      'Série histórica de 30 dias com variação percentual e gráfico SVG',
      'Cache local da última tabela de câmbio para uso offline'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'baseCurrency', label: 'Moeda base padrão', type: 'string', defaultValue: 'BRL' }
    ],
    resourceIds: [],
    distribution: makeDist('catcurrency'),
    statusNotes: {
      implemented: ['Conversor ao vivo + histórico 30d Frankfurter + cache offline'],
      pending: ['Sincronização opcional com o plugin Gestão Financeira para contas multimoeda']
    }
  },
  {
    id: 'catdata',
    name: 'CatData',
    shortName: 'CatData',
    tagline: 'Análise tabular SQL (DuckDB-ready / SQL.js), CSV/JSON e Apache Arrow',
    description:
      'Importe arquivos CSV, TSV ou JSON, inspecione esquemas colunares (metadados Apache Arrow IPC), execute consultas analíticas SQL localmente via WASM e exporte tabelas para Notas.',
    category: 'data',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'table-2',
    route: '#/plugins/catdata',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: WEB_DESKTOP_ANDROID_PARTIAL,
    license: {
      spdx: 'MIT / Apache-2.0',
      name: 'MIT · DuckDB MIT · Apache Arrow Apache-2.0',
      redistributionNotes: 'Usa motor SQL WASM embutido e catálogo opcional para bundle DuckDB-WASM.'
    },
    dependencies: [
      { name: 'sql.js (SQL WASM Engine)', version: '^1.13', kind: 'wasm', license: 'MIT', optional: false, status: 'bundled' },
      { name: 'DuckDB-WASM (opcional)', kind: 'wasm', license: 'MIT', optional: true, status: 'external' },
      { name: 'Apache Arrow IPC Inspector', kind: 'npm', license: 'Apache-2.0', optional: false, status: 'bundled' }
    ],
    permissions: ['filesystem', 'storage', 'notes:write'],
    capabilities: [
      'Carregamento offline de CSV/TSV/JSON com inferência automática de tipos de colunas',
      'Execução real de SQL analítico (GROUP BY, AVG, SUM, COUNT, JOIN) sobre os dados importados via WASM',
      'Inspetor de cabeçalho binário Apache Arrow IPC / Parquet + exportação CSV/JSON/Markdown para Notas'
    ],
    integrations: ['notes'],
    settingsSchema: [
      { key: 'previewLimit', label: 'Limite de linhas na prévia', type: 'number', defaultValue: 100 }
    ],
    resourceIds: ['duckdb-wasm-eh-bundle'],
    distribution: makeDist('catdata'),
    statusNotes: {
      implemented: ['Importação CSV/JSON + inferência de schema + SQL analítico real via WASM + exportação Markdown'],
      pending: ['Execução direta de arquivos Parquet multi-GB via DuckDB-WASM sob demanda']
    }
  },
  {
    id: 'catcharts',
    name: 'CatCharts',
    shortName: 'Gráficos',
    tagline: 'Apache ECharts interativo para criar e exportar visualizações de dados',
    description:
      'Crie gráficos interativos profissionais com Apache ECharts (Barras, Linhas, Área, Pizza, Dispersão e Radar) a partir de CSV ou JSON, exporte em PNG e salve relatórios em Notas.',
    category: 'data',
    version: '0.1.0-alpha.1',
    lifecycle: 'experimental',
    icon: 'pie-chart',
    route: '#/plugins/catcharts',
    defaultEnabled: false,
    connectivity: 'offline',
    platforms: ALL_FULL,
    license: {
      spdx: 'Apache-2.0',
      name: 'Apache ECharts Apache-2.0',
      redistributionNotes: '100% local e redistribuível.'
    },
    dependencies: [
      { name: 'echarts', version: '^5', kind: 'npm', license: 'Apache-2.0', optional: false, status: 'bundled' }
    ],
    permissions: ['storage', 'notes:write', 'attachments:write'],
    capabilities: [
      'Renderização interativa real com Apache ECharts (Bar, Line, Area, Pie, Scatter, Radar)',
      'Entrada rápida em CSV ou JSON com detecção automática de eixos e séries',
      'Exportação em imagem PNG de alta resolução e envio dos dados/gráfico para Notas'
    ],
    integrations: ['notes', 'attachments'],
    settingsSchema: [
      {
        key: 'defaultChartType',
        label: 'Tipo de gráfico padrão',
        type: 'select',
        defaultValue: 'bar',
        options: [
          { value: 'bar', label: 'Barras' },
          { value: 'line', label: 'Linhas' },
          { value: 'pie', label: 'Pizza' },
          { value: 'scatter', label: 'Dispersão' },
          { value: 'radar', label: 'Radar' }
        ]
      }
    ],
    resourceIds: [],
    distribution: makeDist('catcharts'),
    statusNotes: {
      implemented: ['Estúdio Apache ECharts completo com 6 tipos de gráfico, parser CSV/JSON e exportação PNG'],
      pending: ['Editor avançado de opções JSON ECharts com templates temáticos']
    }
  }
] as const

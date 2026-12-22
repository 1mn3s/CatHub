import { ECOSYSTEM_PLUGINS } from './catalog.js'
import { APP_VERSION } from '../../version.js'
import type {
  PluginCategory,
  PluginConnectivity,
  PluginDependency,
  PluginIntegrationTarget,
  PluginManifest,
  PluginPermission,
  PluginPlatformMatrix,
  PluginSettingField,
  PlatformSupport
} from './types.js'

type SuiteDefinition = {
  id: string
  name: string
  shortName: string
  tagline: string
  description: string
  category: PluginCategory
  tier: 'featured' | 'specialized'
  icon: string
  memberIds: readonly string[]
}

const SUITE_DEFINITIONS: readonly SuiteDefinition[] = [
  // ==================== TOP 7 DESTAQUES ====================
  {
    id: 'catknowledge',
    name: 'CatKnowledge',
    shortName: 'Conhecimento',
    tagline: 'Wikipedia/ZIM (Kiwix), Project Gutenberg, Open Library, OpenStax e artigos científicos (OpenAlex/arXiv/Crossref)',
    description:
      'Hub unificado de pesquisa e conhecimento aberto: consulte Wikipedia e pacotes ZIM offline, explore livros gratuitos (Gutenberg/Open Library/OpenStax) e busque artigos científicos com citações ABNT/APA/BibTeX integradas às Notas e à IA local.',
    category: 'knowledge',
    tier: 'featured',
    icon: 'book-open',
    memberIds: ['catpedia', 'catbooks', 'catresearch']
  },
  {
    id: 'catlingua',
    name: 'CatLingua',
    shortName: 'Idiomas',
    tagline: 'Dicionário offline/Wiktionary, Tradutor Argos/LibreTranslate, Tatoeba/JMdict/KanjiVG e Revisão LanguageTool/Hunspell',
    description:
      'Suíte completa para leitura, escrita e estudo de idiomas: consulte definições, traduza parágrafos, estude frases Tatoeba/KanjiVG, revise ortografia e gramática e gere Flashcards SM-2 direto do editor.',
    category: 'languages',
    tier: 'featured',
    icon: 'languages',
    memberIds: ['catdictionary', 'cattranslate', 'catlanguages', 'catgrammar']
  },
  {
    id: 'catdocs',
    name: 'CatDocs',
    shortName: 'Documentos',
    tagline: 'Leitura e edição de PDFs (PDF.js + pdf-lib), OCR local (Tesseract.js) e Leitor EPUB (EPUB.js)',
    description:
      'Central de documentos 100% local: visualize, mescle, divida e extraia texto de PDFs, reconheça texto de imagens/PDFs reutilizando o motor OCR do CatHub e leia livros .epub enviando citações para Notas, Flashcards e IA Local.',
    category: 'media',
    tier: 'featured',
    icon: 'file-text',
    memberIds: ['catpdf', 'catocr', 'catreader']
  },
  {
    id: 'catstem',
    name: 'CatSTEM',
    shortName: 'Matemática',
    tagline: 'Calculadora científica (Math.js), Plotter de funções/Cálculo, Estatística (Simple Statistics) e Conversor de Unidades',
    description:
      'Caixa de ferramentas exatas 100% offline: calculadora simbólica e matricial, gráficos de funções com derivadas/integrais/raízes, análise estatística com regressão linear e conversor em 12 domínios físicos.',
    category: 'science',
    tier: 'featured',
    icon: 'calculator',
    memberIds: ['catcalculator', 'catmath', 'catstatistics', 'catconverter']
  },
  {
    id: 'catsciencelab',
    name: 'CatScienceLab',
    shortName: 'Ciências',
    tagline: 'Tabela Periódica interativa (118 elementos + Massa Molar) e Laboratório de Física 2D (Matter.js)',
    description:
      'Laboratório interativo de ciências naturais 100% offline: explore todos os 118 elementos IUPAC, calcule massas molares com composição percentual e execute simulações de mecânica clássica em tempo real com Matter.js.',
    category: 'science',
    tier: 'featured',
    icon: 'flask-conical',
    memberIds: ['catchemistry', 'catphysics']
  },
  {
    id: 'catdatastudio',
    name: 'CatDataStudio',
    shortName: 'Dados & BI',
    tagline: 'SQLite WASM (SQL.js), SQL Analítico em CSV/Arrow/DuckDB-ready e Gráficos interativos (Apache ECharts)',
    description:
      'Fluxo completo de análise de dados offline: abra bancos .sqlite ou importe CSV/Arrow, execute consultas SQL analíticas via WebAssembly e visualize imediatamente em gráficos interativos Apache ECharts prontos para PNG e Notas.',
    category: 'data',
    tier: 'featured',
    icon: 'pie-chart',
    memberIds: ['catdata', 'catdatabase', 'catcharts']
  },
  {
    id: 'catdevtools',
    name: 'CatDevTools',
    shortName: 'DevTools',
    tagline: 'Docs (MDN/Cheat.sh), IT-Tools, Regex Workbench, Cliente HTTP REST, Git offline (isomorphic-git) e Terminal (Xterm.js)',
    description:
      'Estação de desenvolvimento integrada ao CatHub: consulte documentação técnica, use utilitários CIDR/UUID/Cron, teste Regex, dispare requisições REST sem CORS, pratique Git offline e use terminal Xterm.js seguro.',
    category: 'tech',
    tier: 'featured',
    icon: 'code-2',
    memberIds: ['catdev', 'catit', 'catregex', 'catapi', 'catgit', 'catterminal']
  },

  // ==================== 5 SUÍTES ESPECIALIZADAS ====================
  {
    id: 'catsecnet',
    name: 'CatSecNet',
    shortName: 'Sec & Redes',
    tagline: 'Pipeline criptográfico estilo CyberChef + Diagnóstico local de DNS, portas TCP e interfaces de rede',
    description:
      'Ferramentas defensivas de segurança cibernética e redes: encadeie transformações Base64/Hex/JWT/SHA-256/Entropia offline e execute diagnósticos reais de DNS, conectividade TCP e interfaces locais.',
    category: 'tech',
    tier: 'specialized',
    icon: 'shield',
    memberIds: ['catcyber', 'catnetwork']
  },
  {
    id: 'catmediastudio',
    name: 'CatMediaStudio',
    shortName: 'Multimídia',
    tagline: 'Voz TTS/STT (Whisper/Vosk/Piper), Processamento de Imagens e Vídeo/FFmpeg',
    description:
      'Estúdio local de voz, imagem e vídeo: sintetize/transcreva voz, aplique filtros/Sobel em imagens e inspecione vídeos com extração de frames PNG e gerador FFmpeg.',
    category: 'media',
    tier: 'specialized',
    icon: 'film',
    memberIds: ['catvoice', 'catimage', 'catmedia']
  },
  {
    id: 'cataudio',
    name: 'CatAudio',
    shortName: 'Áudio',
    tagline: 'Grave aulas, reuniões e anotações (mic + áudio interno) e transcreva localmente com whisper.cpp',
    description:
      'Plugin completo para gravação local de áudio e transcrição offline: captura microfone, áudio interno do computador ou ambos com escrita incremental em disco (Opus), gravação em segundo plano com indicador persistente, marcadores com timestamps, biblioteca local e transcrição opcional via whisper.cpp integrada às notas Markdown do CatHub.',
    category: 'media',
    tier: 'featured',
    icon: 'audio-waveform',
    memberIds: ['cataudio']
  },
  {
    id: 'catvideo',
    name: 'CatVideo',
    shortName: 'Vídeos',
    tagline: 'Baixe vídeos de pesquisa (yt-dlp, links diretos e upload local) e embuta o player no meio do texto das notas',
    description:
      'Plugin dedicado para pesquisa com vídeos: baixe vídeos do YouTube/Vimeo via yt-dlp ou links diretos (.mp4/.webm), mantenha sua biblioteca offline no CatHub e insira o player de vídeo exatamente onde quiser no texto da nota via /video, barra do editor ou pela própria tela do plugin.',
    category: 'media',
    tier: 'featured',
    icon: 'film',
    memberIds: ['catvideo']
  },
  {
    id: 'catchess',
    name: 'CatChess',
    shortName: 'Xadrez',
    tagline: 'Estudo prático de xadrez offline + Treinador e Adversário opcional com IA Local (Ollama) e Google Gemini',
    description:
      'Academia completa de xadrez no CatHub: treine táticas clássicas com ELO, aberturas e finais essenciais, jogue contra o motor offline ou contra sua IA Local (Ollama/LM Studio) / Google Gemini com explicações em português, analise em FEN/PGN e exporte para Notas e Flashcards SM-2.',
    category: 'productivity',
    tier: 'featured',
    icon: 'crown',
    memberIds: ['catchess']
  },
  {
    id: 'catatlas',
    name: 'CatAtlas',
    shortName: 'Atlas & Clima',
    tagline: 'MapLibre GL / OpenStreetMap, Rotas Valhalla/OSRM/GPX, Países (REST Countries) e Previsão Open-Meteo',
    description:
      'Suíte geográfica completa: mapas interativos OSM, planejamento de rotas geodésicas/viárias com exportação GPX, enciclopédia de países com flashcards e previsão meteorológica de 7 dias sem chave de API.',
    category: 'geography',
    tier: 'specialized',
    icon: 'map',
    memberIds: ['catmaps', 'catnavigation', 'catcountries', 'catweather']
  },
  {
    id: 'catcosmos',
    name: 'CatCosmos',
    shortName: 'Cosmos',
    tagline: 'Efemérides offline (Astronomy Engine + Mapa Celeste Polar) e NASA APIs (APOD e Acervo Espacial)',
    description:
      'Astronomia e exploração espacial no CatHub: calcule posições planetárias, fases lunares e eclipses 100% offline e explore a Foto Astronômica do Dia e o acervo público da NASA.',
    category: 'geography',
    tier: 'specialized',
    icon: 'rocket',
    memberIds: ['catastronomy', 'catspace']
  },
  {
    id: 'catmarkets',
    name: 'CatMarkets',
    shortName: 'Economia',
    tagline: 'Indicadores oficiais IBGE e Banco Central SGS (Selic, IPCA, CDI, PTAX) + Câmbio Frankfurter (BCE)',
    description:
      'Acompanhe séries econômicas oficiais brasileiras e taxas internacionais de câmbio em tempo real sem chave de API, com cache local e exportação de tabelas para Notas.',
    category: 'data',
    tier: 'specialized',
    icon: 'landmark',
    memberIds: ['cateconomy', 'catcurrency']
  }
] as const

const ecosystemById = new Map(ECOSYSTEM_PLUGINS.map((p) => [p.id, p]))

const SUPPORT_RANK: Record<PlatformSupport, number> = {
  full: 3,
  partial: 2,
  limited: 1,
  unsupported: 0
}

function mergePlatformSupport(values: PlatformSupport[]): PlatformSupport {
  let minRank = 3
  for (const v of values) {
    if (SUPPORT_RANK[v] < minRank) minRank = SUPPORT_RANK[v]
  }
  return (['unsupported', 'limited', 'partial', 'full'] as PlatformSupport[])[minRank]
}

function mergeConnectivity(members: PluginManifest[]): PluginConnectivity {
  if (members.every((m) => m.connectivity === 'offline')) return 'offline'
  if (members.every((m) => m.connectivity === 'online')) return 'online'
  return 'hybrid'
}

export const MODULE_TO_SUITE: Record<string, string> = {}

export const SUITE_PLUGINS: readonly PluginManifest[] = SUITE_DEFINITIONS.map((def) => {
  const members = def.memberIds
    .map((id) => ecosystemById.get(id))
    .filter((m): m is PluginManifest => Boolean(m))

  for (const m of members) {
    MODULE_TO_SUITE[m.id] = def.id
  }

  const depsMap = new Map<string, PluginDependency>()
  for (const m of members) {
    for (const d of m.dependencies) {
      if (!depsMap.has(d.name)) depsMap.set(d.name, d)
    }
  }

  const perms = Array.from(new Set(members.flatMap((m) => m.permissions))) as PluginPermission[]
  const integrations = Array.from(new Set(members.flatMap((m) => m.integrations))) as PluginIntegrationTarget[]
  const resourceIds = Array.from(new Set(members.flatMap((m) => m.resourceIds)))
  const settingsSchema: PluginSettingField[] = members.flatMap((m) =>
    m.settingsSchema.map((f) => ({
      ...f,
      key: `${m.id}.${f.key}`,
      label: `${m.shortName} · ${f.label}`
    }))
  )

  const platforms: PluginPlatformMatrix = {
    windows: mergePlatformSupport(members.map((m) => m.platforms.windows)),
    linux: mergePlatformSupport(members.map((m) => m.platforms.linux)),
    web: mergePlatformSupport(members.map((m) => m.platforms.web)),
    android: mergePlatformSupport(members.map((m) => m.platforms.android)),
    notes: members.map((m) => m.platforms.notes).filter(Boolean).join(' ') || undefined
  }

  const spdxList = Array.from(new Set(members.map((m) => m.license.spdx.split('/')[0].trim()))).slice(0, 3)

  return {
    id: def.id,
    name: def.name,
    shortName: def.shortName,
    tagline: def.tagline,
    description: def.description,
    category: def.category,
    version: def.id === 'catvideo' ? '0.3.1' : def.id === 'cataudio' ? '1.0.0' : '0.3.0',
    lifecycle: 'experimental',
    tier: def.tier,
    modules: members.map((m) => ({
      id: m.id,
      name: m.name,
      shortName: m.shortName,
      icon: m.icon,
      tagline: m.tagline,
      connectivity: m.connectivity
    })),
    icon: def.icon,
    route: `#/plugins/${def.id}`,
    defaultEnabled: false,
    connectivity: mergeConnectivity(members),
    platforms,
    license: {
      spdx: spdxList.join(' / '),
      name: `Suíte Open Source (${members.map((m) => m.name).join(', ')})`,
      redistributionNotes: 'Cada submódulo preserva sua licença open source original e é extraível separadamente.'
    },
    dependencies: Array.from(depsMap.values()),
    permissions: perms,
    capabilities: members.map((m) => `${m.name}: ${m.tagline}`),
    integrations,
    settingsSchema,
    resourceIds,
    distribution: {
      packageName: `@cathub/suite-${def.id}`,
      extractable: true,
      minCoreVersion: APP_VERSION,
      sha256: null,
      catalogUrl: null
    },
    statusNotes: {
      implemented: members.flatMap((m) => m.statusNotes.implemented.slice(0, 2)),
      pending: members.flatMap((m) => m.statusNotes.pending.slice(0, 1)),
      blockers: members.flatMap((m) => m.statusNotes.blockers ?? [])
    }
  }
})

export function getSuiteMemberIds(pluginId: string): string[] {
  const suite = SUITE_PLUGINS.find((s) => s.id === pluginId)
  if (!suite?.modules) return [pluginId]
  return [pluginId, ...suite.modules.map((m) => m.id)]
}

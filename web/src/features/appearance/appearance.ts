export type ThemePolarity = 'light' | 'dark'

export type CustomColors = Partial<{
  accent: string
  bg: string
  sidebar: string
  surface: string
  text: string
  muted: string
  border: string
  codeBg: string
  codeText: string
}>

export type UiFontId = 'system' | 'modern' | 'serif' | 'mono' | 'rounded'
export type EditorFontId = 'inherit' | 'serif' | 'sans' | 'mono'
export type RadiusStyleId = 'sharp' | 'subtle' | 'default' | 'soft' | 'pill'
export type DensityId = 'compact' | 'comfortable' | 'spacious'
export type BgPatternId = 'none' | 'dots' | 'grid' | 'aurora'
export type IconStrokeWidth = 1.35 | 1.75 | 2.2
export type IconStyleId = 'clean' | 'framed' | 'duotone'
export type BrandModeId = 'mascot' | 'compact-cat' | 'icon' | 'emoji' | 'monogram'

export type ThemePreset = {
  id: string
  name: string
  description: string
  polarity: ThemePolarity
  palette: {
    bg: string
    sidebar: string
    surface: string
    surface2: string
    surface3: string
    text: string
    muted: string
    subtle: string
    border: string
    accent: string
    codeBg: string
    codeText: string
    orange: string
    danger: string
  }
}

export type AppearanceSettings = {
  presetId: string
  lastLightPresetId: string
  lastDarkPresetId: string
  customColors: CustomColors
  uiFont: UiFontId
  editorFont: EditorFontId
  uiScale: 13 | 14 | 15 | 16
  radiusStyle: RadiusStyleId
  density: DensityId
  bgPattern: BgPatternId
  reduceMotion: boolean
  iconStroke: IconStrokeWidth
  iconStyle: IconStyleId
  brandName: string
  brandTagline: string
  brandMode: BrandModeId
  brandIcon: string
  brandEmoji: string
}

export const APPEARANCE_STORAGE_KEY = 'cathub.appearance.v1'
export const LEGACY_THEME_KEY = 'lm-study-theme'

export const ACCENT_SWATCHES: Array<{ name: string; hex: string }> = [
  { name: 'Esmeralda', hex: '#277966' },
  { name: 'Menta Clara', hex: '#7fc8a9' },
  { name: 'Azul Royal', hex: '#2563eb' },
  { name: 'Ciano', hex: '#0891b2' },
  { name: 'Violeta', hex: '#7c3aed' },
  { name: 'Rosa', hex: '#db2777' },
  { name: 'Coral', hex: '#ea580c' },
  { name: 'Âmbar', hex: '#d97706' },
  { name: 'Lima', hex: '#65a30d' },
  { name: 'Grafite', hex: '#475569' }
]

export const BRAND_ICON_IDS = [
  'cat',
  'book',
  'sparkles',
  'brain',
  'terminal',
  'rocket',
  'compass',
  'flame',
  'crown',
  'atom',
  'feather',
  'coffee'
] as const

export const UI_FONT_STACKS: Record<UiFontId, { label: string; sample: string; stack: string }> = {
  system: {
    label: 'Padrão (Inter / Sistema)',
    sample: 'Limpa e equilibrada',
    stack:
      "Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
  },
  modern: {
    label: 'Geométrica Moderna',
    sample: 'Visual contemporâneo',
    stack:
      "'Segoe UI Variable', 'Segoe UI', 'SF Pro Display', 'Avenir Next', 'Helvetica Neue', system-ui, sans-serif"
  },
  serif: {
    label: 'Editorial (Serifa)',
    sample: 'Clima de livro e revista',
    stack: "Charter, 'Iowan Old Style', Georgia, Cambria, 'Times New Roman', serif"
  },
  mono: {
    label: 'Técnica (Monoespaçada)',
    sample: 'Estilo terminal / dev',
    stack:
      "'Cascadia Code', 'JetBrains Mono', 'Fira Code', ui-monospace, SFMono-Regular, Consolas, monospace"
  },
  rounded: {
    label: 'Suave / Arredondada',
    sample: 'Leve e amigável',
    stack: "ui-rounded, 'SF Pro Rounded', 'Trebuchet MS', 'Segoe UI', system-ui, sans-serif"
  }
}

export const EDITOR_FONT_STACKS: Record<EditorFontId, { label: string; stack: string }> = {
  inherit: { label: 'Seguir fonte da interface', stack: 'inherit' },
  serif: {
    label: 'Editorial Clássica (Serifa)',
    stack: "Charter, Georgia, Cambria, 'Times New Roman', serif"
  },
  sans: {
    label: 'Moderna Limpa (Sans-serif)',
    stack: "Inter, 'Segoe UI', system-ui, -apple-system, sans-serif"
  },
  mono: {
    label: 'Caderno Técnico (Mono)',
    stack: "'Cascadia Code', 'JetBrains Mono', ui-monospace, Consolas, monospace"
  }
}

export const THEME_PRESETS: ThemePreset[] = [
  {
    id: 'classic-light',
    name: 'CatHub Clássico',
    description: 'Claro limpo e focado (padrão)',
    polarity: 'light',
    palette: {
      bg: '#f7f8fa',
      sidebar: '#ffffff',
      surface: '#ffffff',
      surface2: '#f3f5f7',
      surface3: '#eaf0f2',
      text: '#202b36',
      muted: '#5e6c7b',
      subtle: '#6c7b8b',
      border: '#e3e8ed',
      accent: '#277966',
      codeBg: '#eff3f6',
      codeText: '#263d50',
      orange: '#9d631a',
      danger: '#b53348'
    }
  },
  {
    id: 'paper-ink',
    name: 'Papel & Tinta',
    description: 'Sépia quente de leitura longa',
    polarity: 'light',
    palette: {
      bg: '#f6f1e7',
      sidebar: '#efe8da',
      surface: '#fbf8f2',
      surface2: '#eee6d6',
      surface3: '#e5dac5',
      text: '#2d251e',
      muted: '#6b5c4d',
      subtle: '#847463',
      border: '#ddd1bd',
      accent: '#9a4f2b',
      codeBg: '#ede4d4',
      codeText: '#3a2d21',
      orange: '#b45309',
      danger: '#b42336'
    }
  },
  {
    id: 'nord-light',
    name: 'Nórdico Claro',
    description: 'Gelo ártico com azul sereno',
    polarity: 'light',
    palette: {
      bg: '#eceff4',
      sidebar: '#e5e9f0',
      surface: '#f8fafc',
      surface2: '#e5e9f0',
      surface3: '#d8dee9',
      text: '#2e3440',
      muted: '#4c566a',
      subtle: '#67748b',
      border: '#d0d7e3',
      accent: '#3b6ea5',
      codeBg: '#e5e9f0',
      codeText: '#2e3440',
      orange: '#c26d27',
      danger: '#bf4350'
    }
  },
  {
    id: 'lavender-study',
    name: 'Lavanda Estudo',
    description: 'Branco lilás suave e criativo',
    polarity: 'light',
    palette: {
      bg: '#f6f4fb',
      sidebar: '#ffffff',
      surface: '#ffffff',
      surface2: '#efebf8',
      surface3: '#e4ddf3',
      text: '#261f38',
      muted: '#62577a',
      subtle: '#7a6e94',
      border: '#dfd8ee',
      accent: '#6d4aff',
      codeBg: '#efeaf8',
      codeText: '#312452',
      orange: '#b96518',
      danger: '#c02d58'
    }
  },
  {
    id: 'mint-sand',
    name: 'Menta & Areia',
    description: 'Verde botânico com fundo areia',
    polarity: 'light',
    palette: {
      bg: '#f3f6f2',
      sidebar: '#f9fbf8',
      surface: '#ffffff',
      surface2: '#eaf0e8',
      surface3: '#dde7da',
      text: '#1c2b22',
      muted: '#52685b',
      subtle: '#6a8072',
      border: '#d5e0d3',
      accent: '#1f7a53',
      codeBg: '#e9f0e7',
      codeText: '#20382a',
      orange: '#a16207',
      danger: '#be3448'
    }
  },
  {
    id: 'forest-dark',
    name: 'CatHub Floresta',
    description: 'Escuro orgânico verde-musgo (padrão)',
    polarity: 'dark',
    palette: {
      bg: '#141716',
      sidebar: '#191d1b',
      surface: '#1e2320',
      surface2: '#252b27',
      surface3: '#303832',
      text: '#edf1ee',
      muted: '#adb9b0',
      subtle: '#94a298',
      border: '#364039',
      accent: '#a4c8ad',
      codeBg: '#111414',
      codeText: '#d7e3dc',
      orange: '#dfbb82',
      danger: '#f29a9d'
    }
  },
  {
    id: 'tokyo-night',
    name: 'Meia-Noite (Tokyo)',
    description: 'Índigo profundo com azul elétrico',
    polarity: 'dark',
    palette: {
      bg: '#141622',
      sidebar: '#181b2a',
      surface: '#1d2133',
      surface2: '#242940',
      surface3: '#2e3552',
      text: '#e6ecff',
      muted: '#9aa5ce',
      subtle: '#7884ad',
      border: '#313957',
      accent: '#7aa2f7',
      codeBg: '#10121c',
      codeText: '#c0caf5',
      orange: '#e0af68',
      danger: '#f7768e'
    }
  },
  {
    id: 'dracula-synth',
    name: 'Drácula / Synth',
    description: 'Roxo grafite com destaque vibrante',
    polarity: 'dark',
    palette: {
      bg: '#1b1a24',
      sidebar: '#21202d',
      surface: '#262536',
      surface2: '#302e44',
      surface3: '#3b3954',
      text: '#f5f4fa',
      muted: '#b4b0ce',
      subtle: '#908ba8',
      border: '#403d5c',
      accent: '#bd93f9',
      codeBg: '#15141e',
      codeText: '#e6e1ff',
      orange: '#ffb86c',
      danger: '#ff6e8a'
    }
  },
  {
    id: 'espresso-dark',
    name: 'Café Expresso',
    description: 'Escuro quente com âmbar dourado',
    polarity: 'dark',
    palette: {
      bg: '#171412',
      sidebar: '#1d1916',
      surface: '#241f1b',
      surface2: '#2d2621',
      surface3: '#393029',
      text: '#f4ede4',
      muted: '#bfafa0',
      subtle: '#99897a',
      border: '#3f352d',
      accent: '#e3a857',
      codeBg: '#120f0d',
      codeText: '#eadbc8',
      orange: '#f0b86e',
      danger: '#ef7b7b'
    }
  },
  {
    id: 'oled-pure',
    name: 'OLED Puro',
    description: 'Preto absoluto com alto contraste',
    polarity: 'dark',
    palette: {
      bg: '#000000',
      sidebar: '#08090b',
      surface: '#101216',
      surface2: '#171a20',
      surface3: '#21252e',
      text: '#f5f7fa',
      muted: '#a4adb9',
      subtle: '#7d8794',
      border: '#262b35',
      accent: '#34d399',
      codeBg: '#07080a',
      codeText: '#d6f5e8',
      orange: '#fbbf24',
      danger: '#fb7185'
    }
  },
  {
    id: 'nord-dark',
    name: 'Nord Escuro',
    description: 'Ardósia nórdica suave aos olhos',
    polarity: 'dark',
    palette: {
      bg: '#242933',
      sidebar: '#292f3b',
      surface: '#2e3440',
      surface2: '#373e4d',
      surface3: '#434c5e',
      text: '#eceff4',
      muted: '#b8c2d1',
      subtle: '#929eb0',
      border: '#434c5e',
      accent: '#88c0d0',
      codeBg: '#1e222b',
      codeText: '#d8dee9',
      orange: '#ebcb8b',
      danger: '#bf616a'
    }
  },
  {
    id: 'rose-pine',
    name: 'Rosé Pine',
    description: 'Ameixa noturna com ouro rosado',
    polarity: 'dark',
    palette: {
      bg: '#191724',
      sidebar: '#1f1d2e',
      surface: '#26233a',
      surface2: '#2e2a45',
      surface3: '#393552',
      text: '#e0def4',
      muted: '#9f9ab8',
      subtle: '#7e7899',
      border: '#3e3a57',
      accent: '#ebbcba',
      codeBg: '#14121e',
      codeText: '#e0def4',
      orange: '#f6c177',
      danger: '#eb6f92'
    }
  }
]

const PRESET_MAP = new Map(THEME_PRESETS.map((p) => [p.id, p]))

export function getPreset(id: string): ThemePreset {
  return PRESET_MAP.get(id) || THEME_PRESETS[0]
}

export function defaultAppearance(polarity: ThemePolarity = 'light'): AppearanceSettings {
  return {
    presetId: polarity === 'dark' ? 'forest-dark' : 'classic-light',
    lastLightPresetId: 'classic-light',
    lastDarkPresetId: 'forest-dark',
    customColors: {},
    uiFont: 'system',
    editorFont: 'inherit',
    uiScale: 14,
    radiusStyle: 'default',
    density: 'comfortable',
    bgPattern: 'none',
    reduceMotion: false,
    iconStroke: 1.75,
    iconStyle: 'clean',
    brandName: 'CatHub',
    brandTagline: '',
    brandMode: 'mascot',
    brandIcon: 'cat',
    brandEmoji: '🐱'
  }
}

export function normalizeHex(value: string): string | null {
  const cleaned = value.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(cleaned)) return cleaned.toLowerCase()
  if (/^#[0-9a-fA-F]{3}$/.test(cleaned)) {
    const [, r, g, b] = cleaned
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  return null
}

function hexToRgb(hex: string): [number, number, number] {
  const norm = normalizeHex(hex) || '#000000'
  return [
    parseInt(norm.slice(1, 3), 16),
    parseInt(norm.slice(3, 5), 16),
    parseInt(norm.slice(5, 7), 16)
  ]
}

export function hexToRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

export function mixHex(hexA: string, hexB: string, weightB: number): string {
  const [r1, g1, b1] = hexToRgb(hexA)
  const [r2, g2, b2] = hexToRgb(hexB)
  const w = Math.max(0, Math.min(1, weightB))
  const toHex = (n: number) => Math.round(n).toString(16).padStart(2, '0')
  return `#${toHex(r1 + (r2 - r1) * w)}${toHex(g1 + (g2 - g1) * w)}${toHex(b1 + (b2 - b1) * w)}`
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA)
  const l2 = relativeLuminance(hexB)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return Number(((lighter + 0.05) / (darker + 0.05)).toFixed(2))
}

export function resolveEffectivePalette(settings: AppearanceSettings) {
  const preset = getPreset(settings.presetId)
  const base = preset.palette
  const c = settings.customColors
  const accent = (c.accent && normalizeHex(c.accent)) || base.accent
  const bg = (c.bg && normalizeHex(c.bg)) || base.bg
  const sidebar = (c.sidebar && normalizeHex(c.sidebar)) || base.sidebar
  const surface = (c.surface && normalizeHex(c.surface)) || base.surface
  const text = (c.text && normalizeHex(c.text)) || base.text
  const muted = (c.muted && normalizeHex(c.muted)) || base.muted
  const border = (c.border && normalizeHex(c.border)) || base.border
  const codeBg = (c.codeBg && normalizeHex(c.codeBg)) || base.codeBg
  const codeText = (c.codeText && normalizeHex(c.codeText)) || base.codeText

  const surface2 = c.surface
    ? mixHex(surface, preset.polarity === 'dark' ? '#ffffff' : '#000000', preset.polarity === 'dark' ? 0.05 : 0.04)
    : base.surface2
  const surface3 = c.surface
    ? mixHex(surface, preset.polarity === 'dark' ? '#ffffff' : '#000000', preset.polarity === 'dark' ? 0.11 : 0.08)
    : base.surface3
  const subtle = c.muted ? mixHex(muted, bg, 0.2) : base.subtle
  const accentDim = hexToRgba(accent, preset.polarity === 'dark' ? 0.15 : 0.1)

  return {
    polarity: preset.polarity,
    bg,
    sidebar,
    surface,
    surface2,
    surface3,
    text,
    muted,
    subtle,
    border,
    accent,
    accentDim,
    codeBg,
    codeText,
    orange: base.orange,
    danger: base.danger
  }
}

export function sanitizeAppearance(input: unknown, fallbackPolarity: ThemePolarity = 'light'): AppearanceSettings {
  const base = defaultAppearance(fallbackPolarity)
  if (!input || typeof input !== 'object') return base
  const raw = input as Record<string, unknown>

  const presetId =
    typeof raw.presetId === 'string' && PRESET_MAP.has(raw.presetId) ? raw.presetId : base.presetId
  const lastLightPresetId =
    typeof raw.lastLightPresetId === 'string' && getPreset(raw.lastLightPresetId).polarity === 'light'
      ? raw.lastLightPresetId
      : 'classic-light'
  const lastDarkPresetId =
    typeof raw.lastDarkPresetId === 'string' && getPreset(raw.lastDarkPresetId).polarity === 'dark'
      ? raw.lastDarkPresetId
      : 'forest-dark'

  const customColors: CustomColors = {}
  if (raw.customColors && typeof raw.customColors === 'object') {
    const cc = raw.customColors as Record<string, unknown>
    for (const key of [
      'accent',
      'bg',
      'sidebar',
      'surface',
      'text',
      'muted',
      'border',
      'codeBg',
      'codeText'
    ] as const) {
      if (typeof cc[key] === 'string') {
        const hex = normalizeHex(cc[key] as string)
        if (hex) customColors[key] = hex
      }
    }
  }

  const uiFont: UiFontId =
    typeof raw.uiFont === 'string' && raw.uiFont in UI_FONT_STACKS ? (raw.uiFont as UiFontId) : base.uiFont
  const editorFont: EditorFontId =
    typeof raw.editorFont === 'string' && raw.editorFont in EDITOR_FONT_STACKS
      ? (raw.editorFont as EditorFontId)
      : base.editorFont
  const uiScale: 13 | 14 | 15 | 16 =
    raw.uiScale === 13 || raw.uiScale === 14 || raw.uiScale === 15 || raw.uiScale === 16
      ? raw.uiScale
      : base.uiScale
  const radiusStyle: RadiusStyleId = ['sharp', 'subtle', 'default', 'soft', 'pill'].includes(
    String(raw.radiusStyle)
  )
    ? (raw.radiusStyle as RadiusStyleId)
    : base.radiusStyle
  const density: DensityId = ['compact', 'comfortable', 'spacious'].includes(String(raw.density))
    ? (raw.density as DensityId)
    : base.density
  const bgPattern: BgPatternId = ['none', 'dots', 'grid', 'aurora'].includes(String(raw.bgPattern))
    ? (raw.bgPattern as BgPatternId)
    : base.bgPattern
  const reduceMotion = Boolean(raw.reduceMotion)
  const iconStroke: IconStrokeWidth =
    raw.iconStroke === 1.35 || raw.iconStroke === 1.75 || raw.iconStroke === 2.2
      ? raw.iconStroke
      : base.iconStroke
  const iconStyle: IconStyleId = ['clean', 'framed', 'duotone'].includes(String(raw.iconStyle))
    ? (raw.iconStyle as IconStyleId)
    : base.iconStyle
  const brandName =
    typeof raw.brandName === 'string' && raw.brandName.trim()
      ? raw.brandName.trim().slice(0, 32)
      : base.brandName
  const brandTagline =
    typeof raw.brandTagline === 'string' ? raw.brandTagline.trim().slice(0, 32) : ''
  const brandMode: BrandModeId = ['mascot', 'compact-cat', 'icon', 'emoji', 'monogram'].includes(
    String(raw.brandMode)
  )
    ? (raw.brandMode as BrandModeId)
    : base.brandMode
  const brandIcon =
    typeof raw.brandIcon === 'string' &&
    (BRAND_ICON_IDS as readonly string[]).includes(raw.brandIcon)
      ? raw.brandIcon
      : base.brandIcon
  const brandEmoji =
    typeof raw.brandEmoji === 'string' && raw.brandEmoji.trim()
      ? Array.from(raw.brandEmoji.trim()).slice(0, 2).join('')
      : base.brandEmoji

  return {
    presetId,
    lastLightPresetId,
    lastDarkPresetId,
    customColors,
    uiFont,
    editorFont,
    uiScale,
    radiusStyle,
    density,
    bgPattern,
    reduceMotion,
    iconStroke,
    iconStyle,
    brandName,
    brandTagline,
    brandMode,
    brandIcon,
    brandEmoji
  }
}

export function loadAppearance(): AppearanceSettings {
  try {
    const legacy = localStorage.getItem(LEGACY_THEME_KEY)
    const legacyPolarity: ThemePolarity = legacy === 'dark' ? 'dark' : 'light'
    const raw = localStorage.getItem(APPEARANCE_STORAGE_KEY)
    if (!raw) return defaultAppearance(legacyPolarity)
    const parsed = sanitizeAppearance(JSON.parse(raw), legacyPolarity)
    // Respect explicit legacy theme override if it differs from preset polarity
    if (legacy === 'dark' || legacy === 'light') {
      const preset = getPreset(parsed.presetId)
      if (preset.polarity !== legacy) {
        return {
          ...parsed,
          presetId: legacy === 'dark' ? parsed.lastDarkPresetId : parsed.lastLightPresetId
        }
      }
    }
    return parsed
  } catch {
    return defaultAppearance('light')
  }
}

export function saveAppearance(settings: AppearanceSettings) {
  try {
    const polarity = getPreset(settings.presetId).polarity
    localStorage.setItem(APPEARANCE_STORAGE_KEY, JSON.stringify(settings))
    localStorage.setItem(LEGACY_THEME_KEY, polarity)
  } catch {
    /* ignore storage quota/privacy errors */
  }
}

const COLOR_CSS_VARS = [
  '--bg',
  '--sidebar',
  '--surface',
  '--surface2',
  '--surface3',
  '--text',
  '--muted',
  '--subtle',
  '--border',
  '--accent',
  '--accent-dim',
  '--code-bg',
  '--code-text',
  '--orange',
  '--danger'
] as const

export function applyAppearanceToDom(settings: AppearanceSettings) {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  const palette = resolveEffectivePalette(settings)
  const isBuiltinDefault =
    (settings.presetId === 'classic-light' || settings.presetId === 'forest-dark') &&
    Object.keys(settings.customColors).length === 0

  root.dataset.theme = palette.polarity
  root.dataset.preset = settings.presetId
  root.dataset.radius = settings.radiusStyle
  root.dataset.density = settings.density
  root.dataset.bgPattern = settings.bgPattern
  root.dataset.iconStyle = settings.iconStyle
  root.dataset.reduceMotion = settings.reduceMotion ? 'true' : 'false'

  if (isBuiltinDefault) {
    for (const key of COLOR_CSS_VARS) root.style.removeProperty(key)
  } else {
    root.style.setProperty('--bg', palette.bg)
    root.style.setProperty('--sidebar', palette.sidebar)
    root.style.setProperty('--surface', palette.surface)
    root.style.setProperty('--surface2', palette.surface2)
    root.style.setProperty('--surface3', palette.surface3)
    root.style.setProperty('--text', palette.text)
    root.style.setProperty('--muted', palette.muted)
    root.style.setProperty('--subtle', palette.subtle)
    root.style.setProperty('--border', palette.border)
    root.style.setProperty('--accent', palette.accent)
    root.style.setProperty('--accent-dim', palette.accentDim)
    root.style.setProperty('--code-bg', palette.codeBg)
    root.style.setProperty('--code-text', palette.codeText)
    root.style.setProperty('--orange', palette.orange)
    root.style.setProperty('--danger', palette.danger)
  }

  root.style.setProperty('--ui-font', UI_FONT_STACKS[settings.uiFont].stack)
  if (settings.editorFont === 'inherit') {
    root.style.removeProperty('--editor-font')
  } else {
    root.style.setProperty('--editor-font', EDITOR_FONT_STACKS[settings.editorFont].stack)
  }
  root.style.setProperty('--ui-scale', `${settings.uiScale}px`)
  root.style.setProperty('--icon-stroke-width', String(settings.iconStroke))

  if (settings.brandName && document.title !== settings.brandName) {
    document.title = settings.brandName
  }
}

export function exportAppearanceJson(settings: AppearanceSettings): string {
  return JSON.stringify(
    {
      format: 'cathub-appearance-v1',
      exportedAt: new Date().toISOString(),
      settings
    },
    null,
    2
  )
}

export function parseImportedAppearanceJson(text: string): AppearanceSettings {
  const parsed = JSON.parse(text)
  if (!parsed || typeof parsed !== 'object') throw new Error('Arquivo de tema inválido.')
  const payload =
    'settings' in parsed && parsed.settings && typeof parsed.settings === 'object'
      ? parsed.settings
      : parsed
  return sanitizeAppearance(payload)
}

import { useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import { Check, Download, RotateCcw, Upload } from 'lucide-react'
import { BRAND_ICONS, Logo } from '../../components/Logo'
import { useAppearance } from '../appearance/AppearanceContext'
import {
  ACCENT_SWATCHES,
  BRAND_ICON_IDS,
  contrastRatio,
  EDITOR_FONT_STACKS,
  exportAppearanceJson,
  parseImportedAppearanceJson,
  THEME_PRESETS,
  UI_FONT_STACKS
} from '../appearance/appearance'
import type {
  BgPatternId,
  BrandModeId,
  CustomColors,
  DensityId,
  EditorFontId,
  IconStrokeWidth,
  IconStyleId,
  RadiusStyleId,
  ThemePreset,
  UiFontId
} from '../appearance/appearance'

const QUICK_EMOJIS = ['🐱', '📚', '🧠', '🚀', '⚡', '✨', '🎯', '🦉', '🌿', '💻', '🔮', '☕']

const COLOR_FIELDS: Array<{
  key: keyof CustomColors
  label: string
  hint: string
}> = [
  { key: 'accent', label: 'Cor de destaque', hint: 'Botões ativos, links, ícones e foco' },
  { key: 'bg', label: 'Fundo principal', hint: 'Fundo geral da área de trabalho' },
  { key: 'sidebar', label: 'Barra lateral', hint: 'Menu esquerdo e árvore de notas' },
  { key: 'surface', label: 'Cards e superfícies', hint: 'Painéis, modais e cartões' },
  { key: 'text', label: 'Texto principal', hint: 'Títulos, parágrafos e leitura' },
  { key: 'muted', label: 'Texto secundário', hint: 'Legendas, datas e rótulos sutis' },
  { key: 'border', label: 'Bordas e divisórias', hint: 'Linhas entre painéis e botões' },
  { key: 'codeBg', label: 'Fundo de código', hint: 'Blocos de código e fórmulas' },
  { key: 'codeText', label: 'Texto de código', hint: 'Cor do código fonte' }
]

function PresetGrid({
  presets,
  activeId,
  onSelect
}: {
  presets: ThemePreset[]
  activeId: string
  onSelect: (id: string) => void
}) {
  return (
    <div className="usm-theme-grid">
      {presets.map((preset) => {
        const active = activeId === preset.id
        return (
          <button
            key={preset.id}
            type="button"
            className={`usm-theme-card ${active ? 'active' : ''}`}
            onClick={() => onSelect(preset.id)}
          >
            <div
              className="usm-theme-preview"
              style={{
                background: preset.palette.bg,
                borderColor: preset.palette.border
              }}
            >
              <span
                className="usm-prev-side"
                style={{
                  background: preset.palette.sidebar,
                  borderColor: preset.palette.border
                }}
              />
              <span className="usm-prev-body">
                <i style={{ background: preset.palette.accent, width: '44%' }} />
                <i style={{ background: preset.palette.text, opacity: 0.78, width: '78%' }} />
                <i style={{ background: preset.palette.muted, opacity: 0.5, width: '60%' }} />
              </span>
            </div>
            <div className="usm-theme-meta">
              <strong>
                {preset.name} {active && <Check size={13} />}
              </strong>
              <small>{preset.description}</small>
            </div>
          </button>
        )
      })}
    </div>
  )
}

export function SettingsAppearancePanels({
  section
}: {
  section: 'appearance' | 'colors' | 'brand'
}) {
  const appearance = useAppearance()
  const importThemeRef = useRef<HTMLInputElement>(null)
  const [themeFeedback, setThemeFeedback] = useState('')

  const handleExportTheme = () => {
    const json = exportAppearanceJson(appearance.settings)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `cathub-tema-${appearance.settings.presetId}.json`
    a.click()
    URL.revokeObjectURL(url)
    setThemeFeedback('Tema exportado como arquivo JSON.')
  }

  const handleImportTheme = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      const parsed = parseImportedAppearanceJson(text)
      appearance.importSettings(parsed)
      setThemeFeedback('Tema importado e aplicado com sucesso!')
    } catch (err) {
      setThemeFeedback(err instanceof Error ? err.message : 'Falha ao importar arquivo de tema.')
    }
  }

  if (section === 'appearance') {
    const lightPresets = THEME_PRESETS.filter((p) => p.polarity === 'light')
    const darkPresets = THEME_PRESETS.filter((p) => p.polarity === 'dark')
    return (
      <div className="usm-stack">
        <section className="usm-card">
          <div className="usm-row-between">
            <h4>Temas claros</h4>
            <span className="usm-hint">Mude toda a paleta em 1 clique</span>
          </div>
          <PresetGrid
            presets={lightPresets}
            activeId={appearance.settings.presetId}
            onSelect={appearance.selectPreset}
          />
          <h4 style={{ marginTop: 18 }}>Temas escuros</h4>
          <PresetGrid
            presets={darkPresets}
            activeId={appearance.settings.presetId}
            onSelect={appearance.selectPreset}
          />
        </section>

        <section className="usm-card">
          <h4>Tipografia (100% local)</h4>
          <div className="usm-form-grid">
            <label>
              Fonte da interface
              <select
                value={appearance.settings.uiFont}
                onChange={(e) =>
                  appearance.updateSettings({ uiFont: e.target.value as UiFontId })
                }
              >
                {(Object.entries(UI_FONT_STACKS) as Array<[UiFontId, { label: string }]>).map(
                  ([id, info]) => (
                    <option key={id} value={id}>
                      {info.label}
                    </option>
                  )
                )}
              </select>
            </label>
            <label>
              Fonte das notas / editor
              <select
                value={appearance.settings.editorFont}
                onChange={(e) =>
                  appearance.updateSettings({
                    editorFont: e.target.value as EditorFontId
                  })
                }
              >
                {(
                  Object.entries(EDITOR_FONT_STACKS) as Array<[EditorFontId, { label: string }]>
                ).map(([id, info]) => (
                  <option key={id} value={id}>
                    {info.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="usm-field-row">
            <span className="usm-field-label">Tamanho base da interface</span>
            <div className="usm-segmented">
              {([13, 14, 15, 16] as const).map((sz) => (
                <button
                  key={sz}
                  type="button"
                  className={appearance.settings.uiScale === sz ? 'active' : ''}
                  onClick={() => appearance.updateSettings({ uiScale: sz })}
                >
                  {sz}px
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="usm-card">
          <h4>Estilo de interface & textura</h4>
          <div className="usm-field-row">
            <span className="usm-field-label">Arredondamento de bordas</span>
            <div className="usm-segmented">
              {(
                [
                  ['sharp', 'Reto'],
                  ['subtle', 'Sutil'],
                  ['default', 'Padrão'],
                  ['soft', 'Suave'],
                  ['pill', 'Pílula']
                ] as Array<[RadiusStyleId, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={appearance.settings.radiusStyle === id ? 'active' : ''}
                  onClick={() => appearance.updateSettings({ radiusStyle: id })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="usm-field-row">
            <span className="usm-field-label">Textura de fundo</span>
            <div className="usm-segmented">
              {(
                [
                  ['none', 'Liso'],
                  ['dots', 'Pontilhado'],
                  ['grid', 'Quadriculado'],
                  ['aurora', 'Halo Ambiente']
                ] as Array<[BgPatternId, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={appearance.settings.bgPattern === id ? 'active' : ''}
                  onClick={() => appearance.updateSettings({ bgPattern: id })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="usm-field-row">
            <span className="usm-field-label">Densidade</span>
            <div className="usm-segmented">
              {(
                [
                  ['compact', 'Compacta'],
                  ['comfortable', 'Padrão'],
                  ['spacious', 'Espaçosa']
                ] as Array<[DensityId, string]>
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  className={appearance.settings.density === id ? 'active' : ''}
                  onClick={() => appearance.updateSettings({ density: id })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <label className="usm-check">
            <input
              type="checkbox"
              checked={appearance.settings.reduceMotion}
              onChange={(e) => appearance.updateSettings({ reduceMotion: e.target.checked })}
            />
            <span>Reduzir animações e transições do sistema</span>
          </label>
        </section>
      </div>
    )
  }

  if (section === 'colors') {
    const ratio = contrastRatio(appearance.palette.text, appearance.palette.bg)
    const contrastLabel =
      ratio >= 7 ? 'AAA · Excelente' : ratio >= 4.5 ? 'AA · Boa leitura' : 'Baixo contraste'
    const contrastClass = ratio >= 4.5 ? 'is-good' : 'is-warn'

    return (
      <div className="usm-stack">
        <section className="usm-card">
          <div className="usm-row-between">
            <h4>Cor de destaque rápida</h4>
            <span className={`usm-contrast-badge ${contrastClass}`}>
              Contraste texto/fundo: {ratio}:1 ({contrastLabel})
            </span>
          </div>
          <div className="usm-swatches">
            {ACCENT_SWATCHES.map((swatch) => {
              const active = appearance.palette.accent.toLowerCase() === swatch.hex
              return (
                <button
                  key={swatch.hex}
                  type="button"
                  title={`${swatch.name} (${swatch.hex})`}
                  aria-label={`Cor de destaque ${swatch.name}`}
                  className={`usm-swatch ${active ? 'active' : ''}`}
                  style={{ background: swatch.hex }}
                  onClick={() => appearance.setCustomColor('accent', swatch.hex)}
                >
                  {active && <Check size={14} color="#fff" />}
                </button>
              )
            })}
          </div>
        </section>

        <section className="usm-card">
          <div className="usm-row-between">
            <h4>Editor fino de cores e textos</h4>
            {Object.keys(appearance.settings.customColors).length > 0 && (
              <button
                type="button"
                className="btn secondary"
                onClick={appearance.resetCustomColors}
              >
                <RotateCcw size={14} /> Resetar cores customizadas
              </button>
            )}
          </div>
          <div className="usm-color-list">
            {COLOR_FIELDS.map(({ key, label, hint }) => {
              const effective = appearance.palette[key]
              const isOverridden = Boolean(appearance.settings.customColors[key])
              return (
                <div key={key} className="usm-color-row">
                  <div className="usm-color-info">
                    <strong>{label}</strong>
                    <small>{hint}</small>
                  </div>
                  <div className="usm-color-controls">
                    <input
                      type="color"
                      aria-label={label}
                      value={effective}
                      onChange={(e) => appearance.setCustomColor(key, e.target.value)}
                    />
                    <input
                      type="text"
                      className="usm-hex-input"
                      aria-label={`Código HEX de ${label}`}
                      value={effective}
                      maxLength={7}
                      onChange={(e) => {
                        const val = e.target.value
                        if (/^#[0-9a-fA-F]{6}$/.test(val)) {
                          appearance.setCustomColor(key, val)
                        }
                      }}
                    />
                    {isOverridden && (
                      <button
                        type="button"
                        className="icon-btn sm"
                        title="Restaurar esta cor"
                        aria-label={`Restaurar ${label}`}
                        onClick={() => appearance.setCustomColor(key, null)}
                      >
                        <RotateCcw size={14} />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="usm-stack">
      <section className="usm-card">
        <div className="usm-row-between">
          <h4>Identidade da barra lateral</h4>
          <div className="usm-brand-preview">
            <Logo />
          </div>
        </div>
        <div className="usm-form-grid">
          <label>
            Nome do sistema
            <input
              value={appearance.settings.brandName}
              maxLength={32}
              placeholder="CatHub"
              onChange={(e) =>
                appearance.updateSettings({ brandName: e.target.value || 'CatHub' })
              }
            />
          </label>
          <label>
            Subtítulo (opcional)
            <input
              value={appearance.settings.brandTagline}
              maxLength={32}
              placeholder="Ex.: PERSONAL HUB"
              onChange={(e) => appearance.updateSettings({ brandTagline: e.target.value })}
            />
          </label>
        </div>

        <div className="usm-field-row">
          <span className="usm-field-label">Logo / Mascote</span>
          <div className="usm-segmented">
            {(
              [
                ['mascot', 'Mascote CatHub'],
                ['compact-cat', 'Gato Compacto'],
                ['icon', 'Ícone'],
                ['emoji', 'Emoji'],
                ['monogram', 'Monograma']
              ] as Array<[BrandModeId, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={appearance.settings.brandMode === id ? 'active' : ''}
                onClick={() => appearance.updateSettings({ brandMode: id })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {appearance.settings.brandMode === 'icon' && (
          <div className="library-icon-grid" role="group" aria-label="Ícone da marca">
            {BRAND_ICON_IDS.map((id) => {
              const IconComp = BRAND_ICONS[id]
              const active = appearance.settings.brandIcon === id
              return (
                <button
                  key={id}
                  type="button"
                  className={`library-icon-choice ${active ? 'active' : ''}`}
                  aria-label={`Ícone de marca ${id}`}
                  aria-pressed={active}
                  onClick={() => appearance.updateSettings({ brandIcon: id })}
                >
                  <IconComp size={18} />
                </button>
              )
            })}
          </div>
        )}

        {appearance.settings.brandMode === 'emoji' && (
          <div className="usm-emoji-picker">
            <div className="usm-emoji-row">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  className={`library-icon-choice ${
                    appearance.settings.brandEmoji === em ? 'active' : ''
                  }`}
                  onClick={() => appearance.updateSettings({ brandEmoji: em })}
                >
                  {em}
                </button>
              ))}
            </div>
            <label>
              Ou digite qualquer emoji / símbolo
              <input
                value={appearance.settings.brandEmoji}
                maxLength={4}
                onChange={(e) => appearance.updateSettings({ brandEmoji: e.target.value })}
              />
            </label>
          </div>
        )}
      </section>

      <section className="usm-card">
        <h4>Estilo global de ícones</h4>
        <div className="usm-field-row">
          <span className="usm-field-label">Espessura do traço</span>
          <div className="usm-segmented">
            {(
              [
                [1.35, 'Fino'],
                [1.75, 'Padrão'],
                [2.2, 'Marcante']
              ] as Array<[IconStrokeWidth, string]>
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={appearance.settings.iconStroke === val ? 'active' : ''}
                onClick={() => appearance.updateSettings({ iconStroke: val })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="usm-field-row">
          <span className="usm-field-label">Visual dos ícones na interface</span>
          <div className="usm-segmented">
            {(
              [
                ['clean', 'Limpo'],
                ['framed', 'Emoldurado'],
                ['duotone', 'Duotone']
              ] as Array<[IconStyleId, string]>
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={appearance.settings.iconStyle === id ? 'active' : ''}
                onClick={() => appearance.updateSettings({ iconStyle: id })}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <p className="usm-hint">
          Dica: você também pode escolher entre 27 ícones individuais para cada pasta ou nota na
          Biblioteca clicando em <strong>Personalizar documento</strong>.
        </p>
      </section>

      <section className="usm-card">
        <h4>Exportar, importar ou restaurar visual</h4>
        {themeFeedback && (
          <p role="status" className="settings-feedback">
            {themeFeedback}
          </p>
        )}
        <div className="theme-choices">
          <button type="button" className="btn secondary" onClick={handleExportTheme}>
            <Download size={15} /> Exportar tema (.json)
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => importThemeRef.current?.click()}
          >
            <Upload size={15} /> Importar tema (.json)
          </button>
          <button
            type="button"
            className="btn secondary"
            onClick={() => {
              appearance.resetAll()
              setThemeFeedback('Aparência restaurada para o padrão original.')
            }}
          >
            <RotateCcw size={15} /> Restaurar tudo ao padrão
          </button>
          <input
            ref={importThemeRef}
            hidden
            type="file"
            accept="application/json,.json"
            onChange={(e) => void handleImportTheme(e)}
          />
        </div>
      </section>
    </div>
  )
}

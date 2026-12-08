import test from 'node:test'
import assert from 'node:assert/strict'
import {
  contrastRatio,
  accentForegroundColor,
  defaultAppearance,
  exportAppearanceJson,
  normalizeHex,
  parseImportedAppearanceJson,
  resolveEffectivePalette,
  sanitizeAppearance,
  THEME_PRESETS
} from './appearance.ts'

test('primary button text stays readable across themes and custom accents', () => {
  for (const accent of [...THEME_PRESETS.map(p => p.palette.accent), '#777777', '#eeeeee', '#c5a572', '#000000'])
    assert.ok(contrastRatio(accent, accentForegroundColor(accent)) >= 4.5)
})

test('appearance presets cover light and dark polarities with readable contrast', () => {
  const lights = THEME_PRESETS.filter((p) => p.polarity === 'light')
  const darks = THEME_PRESETS.filter((p) => p.polarity === 'dark')
  assert.ok(lights.length >= 5)
  assert.ok(darks.length >= 6)
  for (const preset of THEME_PRESETS) {
    const ratio = contrastRatio(preset.palette.text, preset.palette.bg)
    assert.ok(ratio >= 7, `Preset ${preset.id} text/bg contrast too low: ${ratio}`)
  }
})

test('custom colors derive accentDim and surface steps accurately', () => {
  assert.equal(normalizeHex('#abc'), '#aabbcc')
  assert.equal(normalizeHex('invalid'), null)
  const settings = {
    ...defaultAppearance('light'),
    customColors: { accent: '#7c3aed', surface: '#ffffff' }
  }
  const palette = resolveEffectivePalette(settings)
  assert.equal(palette.accent, '#7c3aed')
  assert.equal(palette.accentDim, 'rgba(124, 58, 237, 0.1)')
  assert.notEqual(palette.surface2, palette.surface)
  assert.notEqual(palette.surface3, palette.surface2)
})

test('appearance export/import sanitizes invalid values safely', () => {
  const custom = {
    ...defaultAppearance('dark'),
    presetId: 'tokyo-night',
    customColors: { accent: '#38bdf8' },
    uiFont: 'mono' as const,
    radiusStyle: 'soft' as const,
    bgPattern: 'dots' as const,
    iconStroke: 2.2 as const,
    iconStyle: 'duotone' as const,
    brandName: 'Meu Hub',
    brandTagline: 'ESTUDOS',
    brandMode: 'emoji' as const,
    brandEmoji: '🚀'
  }
  const json = exportAppearanceJson(custom)
  const restored = parseImportedAppearanceJson(json)
  assert.equal(restored.presetId, 'tokyo-night')
  assert.equal(restored.customColors.accent, '#38bdf8')
  assert.equal(restored.uiFont, 'mono')
  assert.equal(restored.bgPattern, 'dots')
  assert.equal(restored.iconStyle, 'duotone')
  assert.equal(restored.brandName, 'Meu Hub')
  assert.equal(restored.brandEmoji, '🚀')

  const bad = sanitizeAppearance({
    presetId: 'non-existent',
    customColors: { accent: 'javascript:alert(1)', bg: '#112233' },
    uiScale: 999,
    iconStroke: 50
  })
  assert.equal(bad.presetId, 'classic-light')
  assert.equal(bad.customColors.accent, undefined)
  assert.equal(bad.customColors.bg, '#112233')
  assert.equal(bad.uiScale, 14)
  assert.equal(bad.iconStroke, 1.75)
})

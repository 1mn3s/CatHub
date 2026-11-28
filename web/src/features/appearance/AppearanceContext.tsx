import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  applyAppearanceToDom,
  defaultAppearance,
  getPreset,
  loadAppearance,
  normalizeHex,
  resolveEffectivePalette,
  sanitizeAppearance,
  saveAppearance
} from './appearance'
import type { AppearanceSettings, CustomColors, ThemePolarity } from './appearance'

type AppearanceContextValue = {
  settings: AppearanceSettings
  theme: ThemePolarity
  palette: ReturnType<typeof resolveEffectivePalette>
  setLightDark: (polarity: ThemePolarity) => void
  toggleLightDark: () => void
  selectPreset: (presetId: string) => void
  setCustomColor: (key: keyof CustomColors, value: string | null) => void
  resetCustomColors: () => void
  updateSettings: (patch: Partial<AppearanceSettings>) => void
  importSettings: (next: AppearanceSettings) => void
  resetAll: () => void
}

const AppearanceContext = createContext<AppearanceContextValue | null>(null)

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppearanceSettings>(() => loadAppearance())

  useEffect(() => {
    applyAppearanceToDom(settings)
    saveAppearance(settings)
  }, [settings])

  const setLightDark = useCallback((polarity: ThemePolarity) => {
    setSettings((prev) => {
      const targetPreset = polarity === 'dark' ? prev.lastDarkPresetId : prev.lastLightPresetId
      if (getPreset(prev.presetId).polarity === polarity) return prev
      return {
        ...prev,
        presetId: targetPreset,
        // Drop custom background/surface/text overrides that belong to the opposite polarity
        customColors: prev.customColors.accent ? { accent: prev.customColors.accent } : {}
      }
    })
  }, [])

  const toggleLightDark = useCallback(() => {
    setSettings((prev) => {
      const currentPolarity = getPreset(prev.presetId).polarity
      const nextPolarity: ThemePolarity = currentPolarity === 'dark' ? 'light' : 'dark'
      const targetPreset = nextPolarity === 'dark' ? prev.lastDarkPresetId : prev.lastLightPresetId
      return {
        ...prev,
        presetId: targetPreset,
        customColors: prev.customColors.accent ? { accent: prev.customColors.accent } : {}
      }
    })
  }, [])

  const selectPreset = useCallback((presetId: string) => {
    const preset = getPreset(presetId)
    setSettings((prev) => ({
      ...prev,
      presetId: preset.id,
      lastLightPresetId: preset.polarity === 'light' ? preset.id : prev.lastLightPresetId,
      lastDarkPresetId: preset.polarity === 'dark' ? preset.id : prev.lastDarkPresetId,
      customColors: {}
    }))
  }, [])

  const setCustomColor = useCallback((key: keyof CustomColors, value: string | null) => {
    setSettings((prev) => {
      const nextColors: CustomColors = { ...prev.customColors }
      if (!value) {
        delete nextColors[key]
      } else {
        const hex = normalizeHex(value)
        if (!hex) return prev
        nextColors[key] = hex
      }
      return { ...prev, customColors: nextColors }
    })
  }, [])

  const resetCustomColors = useCallback(() => {
    setSettings((prev) => ({ ...prev, customColors: {} }))
  }, [])

  const updateSettings = useCallback((patch: Partial<AppearanceSettings>) => {
    setSettings((prev) => sanitizeAppearance({ ...prev, ...patch }))
  }, [])

  const importSettings = useCallback((next: AppearanceSettings) => {
    setSettings(sanitizeAppearance(next))
  }, [])

  const resetAll = useCallback(() => {
    setSettings(defaultAppearance('light'))
  }, [])

  const palette = useMemo(() => resolveEffectivePalette(settings), [settings])
  const value = useMemo<AppearanceContextValue>(
    () => ({
      settings,
      theme: palette.polarity,
      palette,
      setLightDark,
      toggleLightDark,
      selectPreset,
      setCustomColor,
      resetCustomColors,
      updateSettings,
      importSettings,
      resetAll
    }),
    [
      settings,
      palette,
      setLightDark,
      toggleLightDark,
      selectPreset,
      setCustomColor,
      resetCustomColors,
      updateSettings,
      importSettings,
      resetAll
    ]
  )

  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>
}

export function useAppearance(): AppearanceContextValue {
  const ctx = useContext(AppearanceContext)
  if (!ctx) {
    const fallback = defaultAppearance('light')
    const palette = resolveEffectivePalette(fallback)
    return {
      settings: fallback,
      theme: palette.polarity,
      palette,
      setLightDark: () => {},
      toggleLightDark: () => {},
      selectPreset: () => {},
      setCustomColor: () => {},
      resetCustomColors: () => {},
      updateSettings: () => {},
      importSettings: () => {},
      resetAll: () => {}
    }
  }
  return ctx
}

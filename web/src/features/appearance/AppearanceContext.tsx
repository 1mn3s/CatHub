import { fetchWithProfile } from '../../api'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  applyAppearanceToDom,
  defaultAppearance,
  getPreset,
  hasStoredAppearance,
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
  syncFromServer: (userId: string | null) => Promise<void>
}

const HAD_STORED_APPEARANCE_AT_BOOT = hasStoredAppearance()

const AppearanceContext = createContext<AppearanceContextValue | null>(null)

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<AppearanceSettings>(() => loadAppearance())
  const userModifiedRef = useRef(false)
  const serverReadyRef = useRef(false)
  const syncedUserRef = useRef<string | null>(null)
  const lastSavedJsonRef = useRef<string | null>(null)
  const pendingSaveRef = useRef<AppearanceSettings | null>(null)
  const saveTimerRef = useRef<number | null>(null)
  const latestSettingsRef = useRef(settings)
  latestSettingsRef.current = settings

  const flushServerSave = useCallback((next: AppearanceSettings, keepalive = false) => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
    pendingSaveRef.current = null
    const serialized = JSON.stringify(next)
    if (lastSavedJsonRef.current === serialized) return
    lastSavedJsonRef.current = serialized
    void fetchWithProfile('/api/workspace/appearance', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      keepalive,
      body: JSON.stringify({ settings: next })
    })
      .then((res) => {
        if (!res.ok && lastSavedJsonRef.current === serialized) {
          lastSavedJsonRef.current = null
        }
      })
      .catch(() => {
        if (lastSavedJsonRef.current === serialized) {
          lastSavedJsonRef.current = null
        }
      })
  }, [])

  const scheduleServerSave = useCallback(
    (next: AppearanceSettings) => {
      pendingSaveRef.current = next
      if (!serverReadyRef.current) return
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
      }
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null
        const toSave = pendingSaveRef.current
        if (toSave) flushServerSave(toSave)
      }, 150)
    },
    [flushServerSave]
  )

  useEffect(() => {
    const onPageHide = () => {
      if (serverReadyRef.current && pendingSaveRef.current) {
        flushServerSave(pendingSaveRef.current, true)
      }
    }
    window.addEventListener('pagehide', onPageHide)
    return () => {
      window.removeEventListener('pagehide', onPageHide)
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current)
        saveTimerRef.current = null
      }
    }
  }, [flushServerSave])

  useEffect(() => {
    applyAppearanceToDom(settings)
    saveAppearance(settings)
    if (userModifiedRef.current) {
      scheduleServerSave(settings)
    }
  }, [settings, scheduleServerSave])

  const syncFromServer = useCallback(
    async (userId: string | null) => {
      if (!userId) {
        syncedUserRef.current = null
        serverReadyRef.current = false
        return
      }
      if (syncedUserRef.current === userId) return
      syncedUserRef.current = userId
      try {
        const res = await fetchWithProfile('/api/workspace/appearance', {
          credentials: 'same-origin'
        })
        if (!res.ok) {
          syncedUserRef.current = null
          return
        }
        const data = (await res.json().catch(() => null)) as { settings?: unknown } | null
        serverReadyRef.current = true
        if (userModifiedRef.current) {
          flushServerSave(latestSettingsRef.current)
          return
        }
        if (data?.settings && typeof data.settings === 'object') {
          const hydrated = sanitizeAppearance(data.settings)
          const serialized = JSON.stringify(hydrated)
          lastSavedJsonRef.current = serialized
          if (serialized !== JSON.stringify(latestSettingsRef.current)) {
            setSettings(hydrated)
          }
          return
        }
        if (HAD_STORED_APPEARANCE_AT_BOOT) {
          flushServerSave(latestSettingsRef.current)
        }
      } catch {
        syncedUserRef.current = null
      }
    },
    [flushServerSave]
  )

  const setLightDark = useCallback((polarity: ThemePolarity) => {
    userModifiedRef.current = true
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
    userModifiedRef.current = true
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
    userModifiedRef.current = true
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
    userModifiedRef.current = true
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
    userModifiedRef.current = true
    setSettings((prev) => ({ ...prev, customColors: {} }))
  }, [])

  const updateSettings = useCallback((patch: Partial<AppearanceSettings>) => {
    userModifiedRef.current = true
    setSettings((prev) => sanitizeAppearance({ ...prev, ...patch }))
  }, [])

  const importSettings = useCallback((next: AppearanceSettings) => {
    userModifiedRef.current = true
    setSettings(sanitizeAppearance(next))
  }, [])

  const resetAll = useCallback(() => {
    userModifiedRef.current = true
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
      resetAll,
      syncFromServer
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
      resetAll,
      syncFromServer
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
      resetAll: () => {},
      syncFromServer: async () => {}
    }
  }
  return ctx
}

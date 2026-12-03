import { useEffect, useState } from 'react'

export type EditorPreferences = { mode: 'full' | 'reading' | 'focus'; fontSize: number }
const defaults: EditorPreferences = { mode: 'reading', fontSize: 18 }
export function useEditorPreferences() {
  const [preferences, setPreferences] = useState<EditorPreferences>(() => {
    try {
      const value = JSON.parse(localStorage.getItem('cathub.editor.v1') || 'null')
      return {
        mode: ['full', 'reading', 'focus'].includes(value?.mode) ? value.mode : defaults.mode,
        fontSize: Number.isInteger(value?.fontSize)
          ? Math.max(14, Math.min(28, value.fontSize))
          : defaults.fontSize
      }
    } catch {
      return defaults
    }
  })
  useEffect(() => {
    try {
      localStorage.setItem('cathub.editor.v1', JSON.stringify(preferences))
    } catch {
      /* optional */
    }
  }, [preferences])
  useEffect(() => {
    const onExternal = (event: Event) => {
      const detail = (event as CustomEvent<EditorPreferences>).detail
      if (!detail) return
      setPreferences((prev) =>
        prev.mode === detail.mode && prev.fontSize === detail.fontSize ? prev : detail
      )
    }
    window.addEventListener('cathub:editor-prefs-changed', onExternal)
    return () => window.removeEventListener('cathub:editor-prefs-changed', onExternal)
  }, [])
  return [preferences, setPreferences] as const
}

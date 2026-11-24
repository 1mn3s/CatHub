import { useEffect, useState } from 'react'

export type EditorPreferences = { mode: 'full' | 'reading' | 'focus'; fontSize: number }
const defaults: EditorPreferences = { mode: 'full', fontSize: 18 }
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
  return [preferences, setPreferences] as const
}

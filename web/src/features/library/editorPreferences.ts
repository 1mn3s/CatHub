import { useEffect, useState } from 'react'

export type EditorPreferences = {
  mode: 'full' | 'reading' | 'focus'
  fontSize: number
  spellcheck: boolean
  autoImageLayout: boolean
}
const defaults: EditorPreferences = {
  mode: 'reading',
  fontSize: 18,
  spellcheck: true,
  autoImageLayout: true
}
export function readAutoImageLayout(): boolean {
  try {
    const value = JSON.parse(localStorage.getItem('cathub.editor.v1') || 'null')
    return value?.autoImageLayout !== false
  } catch {
    return true
  }
}
export function setAutoImageLayoutPref(enabled: boolean): void {
  try {
    const raw = JSON.parse(localStorage.getItem('cathub.editor.v1') || 'null') || {}
    const next = {
      mode: ['full', 'reading', 'focus'].includes(raw?.mode) ? raw.mode : defaults.mode,
      fontSize: Number.isInteger(raw?.fontSize)
        ? Math.max(14, Math.min(28, raw.fontSize))
        : defaults.fontSize,
      spellcheck: raw?.spellcheck !== false,
      autoImageLayout: enabled
    }
    localStorage.setItem('cathub.editor.v1', JSON.stringify(next))
    window.dispatchEvent(new CustomEvent('cathub:editor-prefs-changed', { detail: next }))
  } catch {
    /* optional */
  }
}
export function useEditorPreferences() {
  const [preferences, setPreferences] = useState<EditorPreferences>(() => {
    try {
      const value = JSON.parse(localStorage.getItem('cathub.editor.v1') || 'null')
      return {
        mode: ['full', 'reading', 'focus'].includes(value?.mode) ? value.mode : defaults.mode,
        fontSize: Number.isInteger(value?.fontSize)
          ? Math.max(14, Math.min(28, value.fontSize))
          : defaults.fontSize,
        spellcheck: value?.spellcheck !== false,
        autoImageLayout: value?.autoImageLayout !== false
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
      const detail = (event as CustomEvent<Partial<EditorPreferences>>).detail
      if (!detail) return
      setPreferences((prev) => {
        const next: EditorPreferences = {
          mode: detail.mode ?? prev.mode,
          fontSize: detail.fontSize ?? prev.fontSize,
          spellcheck: detail.spellcheck !== undefined ? detail.spellcheck !== false : prev.spellcheck,
          autoImageLayout:
            detail.autoImageLayout !== undefined
              ? detail.autoImageLayout !== false
              : prev.autoImageLayout
        }
        return prev.mode === next.mode &&
          prev.fontSize === next.fontSize &&
          prev.spellcheck === next.spellcheck &&
          prev.autoImageLayout === next.autoImageLayout
          ? prev
          : next
      })
    }
    window.addEventListener('cathub:editor-prefs-changed', onExternal)
    return () => window.removeEventListener('cathub:editor-prefs-changed', onExternal)
  }, [])
  return [preferences, setPreferences] as const
}

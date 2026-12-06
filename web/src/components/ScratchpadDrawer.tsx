import { readPrivateText, writePrivateText } from '../features/security/browserVault'
import { useEffect, useRef, useState } from 'react'
import { Check, Copy, FilePlus2, NotebookPen, RotateCcw, Trash2, X } from 'lucide-react'

const STORAGE_KEY = 'cathub.scratchpad.v1'

export function ScratchpadDrawer({
  open,
  onClose,
  onCreateNote
}: {
  open: boolean
  onClose: () => void
  onCreateNote: (title: string, text: string) => Promise<void>
}) {
  const [text, setText] = useState(() => {
    try {
      return readPrivateText(STORAGE_KEY) || ''
    } catch {
      return ''
    }
  })
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [clearedBackup, setClearedBackup] = useState<string | null>(null)
  const undoTimerRef = useRef<number | undefined>(undefined)
  const areaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    return () => window.clearTimeout(undoTimerRef.current)
  }, [])

  useEffect(() => {
    try {
      void writePrivateText(STORAGE_KEY, text).catch(() => setError('Não foi possível guardar o rascunho.'))
    } catch {
      /* optional */
    }
  }, [text])

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => areaRef.current?.focus())
    }
  }, [open])

  if (!open) return null

  const trimmed = text.trim()
  const words = trimmed ? trimmed.split(/\s+/).length : 0

  const handleCopy = () => {
    if (!trimmed) return
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    })
  }

  const handleConvert = async () => {
    if (!trimmed || saving) return
    setSaving(true)
    setError('')
    try {
      const firstLine = trimmed.split('\n')[0].replace(/^#+\s*/, '').slice(0, 72)
      const title = firstLine || 'Rascunho rápido'
      await onCreateNote(title, trimmed)
      setText('')
      setClearedBackup(null)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar o rascunho como nota.')
    } finally {
      setSaving(false)
    }
  }

  const handleClear = () => {
    if (!trimmed) return
    setClearedBackup(text)
    setText('')
    window.clearTimeout(undoTimerRef.current)
    undoTimerRef.current = window.setTimeout(() => setClearedBackup(null), 6000)
  }

  const handleUndoClear = () => {
    if (!clearedBackup) return
    window.clearTimeout(undoTimerRef.current)
    setText(clearedBackup)
    setClearedBackup(null)
  }

  return (
    <section
      className="scratchpad-drawer"
      role="region"
      aria-label="Rascunho rápido"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onClose()
        }
      }}
    >
      <header className="scratchpad-head">
        <div className="scratchpad-title">
          <NotebookPen size={15} />
          <span>Rascunho rápido</span>
          <kbd>Alt+N</kbd>
        </div>
        <button
          type="button"
          className="icon-btn sm"
          aria-label="Fechar rascunho rápido"
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </header>
      <textarea
        ref={areaRef}
        className="scratchpad-textarea"
        aria-label="Texto do rascunho rápido"
        placeholder="Anotações rápidas…"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== 'Tab' || e.ctrlKey || e.metaKey || e.altKey) return
          e.preventDefault()
          const el = e.currentTarget
          const start = el.selectionStart
          const end = el.selectionEnd
          if (!e.shiftKey) {
            const next = text.slice(0, start) + '\t' + text.slice(end)
            setText(next)
            requestAnimationFrame(() => {
              el.selectionStart = el.selectionEnd = start + 1
            })
          } else {
            const lineStart = text.lastIndexOf('\n', start - 1) + 1
            const linePrefix = text.slice(lineStart, start)
            const remove = linePrefix.startsWith('\t')
              ? 1
              : linePrefix.startsWith('  ')
                ? 2
                : linePrefix.startsWith(' ')
                  ? 1
                  : 0
            if (remove > 0) {
              const next = text.slice(0, lineStart) + text.slice(lineStart + remove)
              setText(next)
              requestAnimationFrame(() => {
                el.selectionStart = Math.max(lineStart, start - remove)
                el.selectionEnd = Math.max(lineStart, end - remove)
              })
            }
          }
        }}
      />
      {error && (
        <p role="alert" className="scratchpad-alert">
          {error}
        </p>
      )}
      {clearedBackup && !text && (
        <div role="status" className="scratchpad-undo-bar">
          <span>Rascunho limpo.</span>
          <button type="button" className="btn quiet sm" onClick={handleUndoClear}>
            <RotateCcw size={13} /> Desfazer
          </button>
        </div>
      )}
      <footer className="scratchpad-foot">
        <span className="scratchpad-meta">
          {words} {words === 1 ? 'palavra' : 'palavras'} · {text.length} car.
        </span>
        <div className="scratchpad-actions">
          <button
            type="button"
            className="btn quiet sm"
            disabled={!trimmed}
            title="Copiar rascunho"
            onClick={handleCopy}
          >
            {copied ? <Check size={13} /> : <Copy size={13} />} {copied ? 'Copiado' : 'Copiar'}
          </button>
          <button
            type="button"
            className="btn quiet sm"
            disabled={!trimmed}
            title="Limpar rascunho"
            aria-label="Limpar rascunho"
            onClick={handleClear}
          >
            <Trash2 size={13} />
          </button>
          <button
            type="button"
            className="btn primary sm"
            disabled={!trimmed || saving}
            onClick={() => void handleConvert()}
          >
            <FilePlus2 size={13} /> {saving ? 'Salvando…' : 'Virar nota'}
          </button>
        </div>
      </footer>
    </section>
  )
}

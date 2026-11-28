import { useEffect, useRef, useState } from 'react'
import { Check, Copy, FilePlus2, NotebookPen, Trash2, X } from 'lucide-react'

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
      return localStorage.getItem(STORAGE_KEY) || ''
    } catch {
      return ''
    }
  })
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)
  const areaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, text)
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
    try {
      const firstLine = trimmed.split('\n')[0].replace(/^#+\s*/, '').slice(0, 72)
      const title = firstLine || 'Rascunho rápido'
      await onCreateNote(title, trimmed)
      setText('')
      onClose()
    } finally {
      setSaving(false)
    }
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
        placeholder="Anote uma ideia, link, fórmula ou trecho rápido de qualquer tela… (salvo automaticamente neste navegador)"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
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
            onClick={() => setText('')}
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

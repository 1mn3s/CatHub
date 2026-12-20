import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'

type Props = {
  label: string
  value: string
  hint?: string
  mono?: boolean
}

export function CopyableField({ label, value, hint, mono = false }: Props) {
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    }
  }, [])

  const handleCopy = useCallback(async () => {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => setCopied(false), 1800)
    } catch {
      /* Clipboard permission unavailable; user can select manually. */
    }
  }, [value])

  return (
    <div className="ghs-copy-row">
      <div className="ghs-copy-meta">
        <span className="ghs-copy-label">{label}</span>
        {hint && <span className="ghs-copy-hint">{hint}</span>}
        <span className={`ghs-copy-value ${mono ? 'is-mono' : ''}`}>{value}</span>
      </div>
      <button
        type="button"
        className="btn secondary sm ghs-copy-btn"
        onClick={() => void handleCopy()}
        aria-label={`Copiar ${label}`}
      >
        {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
        <span>{copied ? 'Copiado' : 'Copiar'}</span>
      </button>
    </div>
  )
}

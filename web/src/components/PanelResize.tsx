import { useEffect, useRef, useState } from 'react'

// Preferences are optional: denied/full browser storage must never prevent editing.
export function usePanelWidth(key: string, fallback: number, min: number, max: number) {
  const [width, setWidth] = useState(() => {
    try {
      const stored = localStorage.getItem(key)
      const value = stored === null ? fallback : Number(stored)
      return Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback
    } catch {
      return fallback
    }
  })
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(key, String(width))
      } catch {
        /* Layout persistence is best effort. */
      }
    }, 250)
    return () => window.clearTimeout(timer)
  }, [key, width])
  return [width, setWidth] as const
}

export function PanelResize({
  label,
  controls,
  width,
  onChange,
  min,
  max,
  direction = 1
}: {
  label: string
  controls: string
  width: number
  onChange: (width: number) => void
  min: number
  max: number
  direction?: 1 | -1
}) {
  const drag = useRef<{ x: number; width: number } | null>(null)
  const raf = useRef<number | null>(null)
  const pending = useRef<number | null>(null)
  const update = (value: number) => onChange(Math.max(min, Math.min(max, Math.round(value))))
  const flush = () => {
    if (raf.current !== null) {
      cancelAnimationFrame(raf.current)
      raf.current = null
    }
    if (pending.current !== null) {
      const next = pending.current
      pending.current = null
      update(next)
    }
  }
  useEffect(() => () => flush(), [])
  return (
    <div
      className="panel-resize"
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-controls={controls}
      aria-orientation="vertical"
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.currentTarget.focus()
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { x: event.clientX, width }
      }}
      onPointerMove={(event) => {
        if (!drag.current) return
        pending.current = drag.current.width + (event.clientX - drag.current.x) * direction
        if (raf.current === null) {
          raf.current = requestAnimationFrame(() => {
            raf.current = null
            if (pending.current !== null) {
              const next = pending.current
              pending.current = null
              update(next)
            }
          })
        }
      }}
      onPointerUp={(event) => {
        drag.current = null
        flush()
        if (event.currentTarget.hasPointerCapture(event.pointerId))
          event.currentTarget.releasePointerCapture(event.pointerId)
      }}
      onLostPointerCapture={() => {
        drag.current = null
        flush()
      }}
      onPointerCancel={() => {
        drag.current = null
        flush()
      }}
      onKeyDown={(event) => {
        const delta = { ArrowLeft: -16, ArrowRight: 16 }[event.key]
        if (delta !== undefined) {
          event.preventDefault()
          update(width + delta * direction)
        } else if (event.key === 'Home' || event.key === 'End') {
          event.preventDefault()
          update(event.key === 'Home' ? min : max)
        }
      }}
    />
  )
}

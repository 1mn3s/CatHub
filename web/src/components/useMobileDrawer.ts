import { useEffect, useRef, useState } from 'react'

const focusable =
  'button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],summary,[tabindex="0"]'

/** Apply only below the shared mobile breakpoint; desktop remains normal navigation. */
export function useMobileDrawer(
  open: boolean,
  onClose: () => void,
  backgroundSelector = '.workspace,.dash-workspace',
  desktopCollapsed = false
) {
  const ref = useRef<HTMLElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 840px)').matches)
  useEffect(() => {
    const query = window.matchMedia('(max-width: 840px)')
    const change = () => {
      setMobile(query.matches)
      if (!query.matches) closeRef.current()
    }
    query.addEventListener('change', change)
    return () => query.removeEventListener('change', change)
  }, [])
  useEffect(() => {
    const element = ref.current
    if (!element) return
    element.inert = mobile ? !open : desktopCollapsed
    if (!mobile || !open) return
    const previous = document.activeElement as HTMLElement | null
    const backgrounds = [...document.querySelectorAll<HTMLElement>(backgroundSelector)]
    const states = backgrounds.map((node) => node.inert)
    backgrounds.forEach((node) => {
      node.inert = true
    })
    const nodes = () =>
      [...element.querySelectorAll<HTMLElement>(focusable)].filter(
        (node) => node.getClientRects().length && !node.closest('[hidden],dialog:not([open])')
      )
    nodes()[0]?.focus()
    const keyboard = (event: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (event.key === 'Escape') {
        event.preventDefault()
        closeRef.current()
      }
      if (event.key !== 'Tab') return
      const targets = nodes(),
        first = targets[0],
        last = targets.at(-1)
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
    document.addEventListener('keydown', keyboard)
    return () => {
      document.removeEventListener('keydown', keyboard)
      backgrounds.forEach((node, index) => {
        node.inert = states[index]
      })
      // Layout effects may still have the closed drawer marked inert when this runs.
      if (previous?.isConnected) previous.focus()
    }
  }, [mobile, open, backgroundSelector, desktopCollapsed])
  return { ref, mobile }
}

import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'

/** Follow new output only while the reader is already at the end. */
export function useChatAutoScroll(
  viewport: RefObject<HTMLDivElement | null>,
  messageCount: number,
  answer: string,
  busy: boolean,
  paused = false
) {
  const following = useRef(true)
  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const onScroll = () => {
      following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 96
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [viewport, paused])

  useEffect(() => {
    if (paused || !following.current) return
    const frame = requestAnimationFrame(() => {
      const el = viewport.current
      if (el && following.current) el.scrollTop = el.scrollHeight
    })
    return () => cancelAnimationFrame(frame)
  }, [viewport, messageCount, answer, busy, paused])
}

import { useCallback, useEffect, useRef, useState } from 'react'

const MAX_OPEN_TABS = 20

export function useDocumentTabs(userId: string | undefined) {
  const [openTabs, setOpenTabs] = useState<string[]>([])
  const tabsLoadedFor = useRef<string | null>(null)

  useEffect(() => {
    if (!userId) return
    if (tabsLoadedFor.current !== userId) {
      tabsLoadedFor.current = userId
      try {
        const raw = localStorage.getItem(`cathub.tabs.v1.${userId}`)
        if (raw) {
          const parsed = JSON.parse(raw)
          if (Array.isArray(parsed)) {
            setOpenTabs(parsed.filter((x): x is string => typeof x === 'string').slice(-MAX_OPEN_TABS))
          }
        }
      } catch {
        // ignore storage errors
      }
    }
  }, [userId])

  useEffect(() => {
    if (!userId || tabsLoadedFor.current !== userId) return
    try {
      localStorage.setItem(`cathub.tabs.v1.${userId}`, JSON.stringify(openTabs))
    } catch {
      // ignore storage errors
    }
  }, [openTabs, userId])

  const ensureTab = useCallback((id: string) => {
    setOpenTabs((tabs) => {
      if (tabs.includes(id)) return tabs
      const next = [...tabs, id]
      return next.length > MAX_OPEN_TABS ? next.slice(next.length - MAX_OPEN_TABS) : next
    })
  }, [])

  const pruneTabs = useCallback((existingIds: Set<string>) => {
    setOpenTabs((tabs) => {
      const next = tabs.filter((id) => existingIds.has(id))
      return next.length === tabs.length ? tabs : next
    })
  }, [])

  return { openTabs, setOpenTabs, ensureTab, pruneTabs }
}

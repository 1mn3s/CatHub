import { useCallback, useEffect, useState } from 'react'

const MAX_OPEN_TABS = 20

export function useDocumentTabs(userId: string | undefined) {
  const [openTabs, setOpenTabs] = useState<string[]>([])
  const [owner, setOwner] = useState<string>()

  useEffect(() => {
    let next: string[] = []
    if (userId) {
      try {
        const parsed: unknown = JSON.parse(localStorage.getItem(`cathub.tabs.v1.${userId}`) ?? '[]')
        if (Array.isArray(parsed))
          next = [...new Set(parsed.filter((x): x is string => typeof x === 'string'))].slice(-MAX_OPEN_TABS)
      } catch { /* Ignore unreadable preferences. */ }
    }
    setOpenTabs(next)
    setOwner(userId)
  }, [userId])

  useEffect(() => {
    if (!userId || owner !== userId) return
    try {
      localStorage.setItem(`cathub.tabs.v1.${userId}`, JSON.stringify(openTabs))
    } catch {
      // ignore storage errors
    }
  }, [openTabs, userId, owner])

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

  return { openTabs: owner === userId ? openTabs : [], setOpenTabs, ensureTab, pruneTabs }
}

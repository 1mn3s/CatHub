import { useCallback, useRef } from 'react'
import { api } from '../../api'
import type { Page, PageMeta } from '../../types'
import { PageCache } from './pageCache'

export function usePageCache() {
  const pageCache = useRef(new PageCache())
  const prefetching = useRef<Set<string>>(new Set())
  const pageVersionsRef = useRef<Map<string, number>>(new Map())

  const setCachedPage = useCallback((page: Page) => {
    pageCache.current.set(page.id, page)
    if (typeof page.version === 'number') {
      pageVersionsRef.current.set(page.id, page.version)
    }
  }, [])

  const pruneCache = useCallback((existingIds: Set<string>) => {
    for (const cachedId of pageCache.current.keys()) {
      if (!existingIds.has(cachedId)) {
        pageCache.current.delete(cachedId)
        pageVersionsRef.current.delete(cachedId)
      }
    }
    for (const id of pageVersionsRef.current.keys()) {
      if (!existingIds.has(id)) pageVersionsRef.current.delete(id)
    }
  }, [])

  const syncListVersions = useCallback(
    (items: PageMeta[], hasPending: (id: string) => boolean) => {
      for (const item of items) {
        // A list refresh does not load document content. Advancing a cached
        // document's base version here would conceal another device's edits.
        if (typeof item.version === 'number' && !hasPending(item.id) && !pageVersionsRef.current.has(item.id)) {
          pageVersionsRef.current.set(item.id, item.version)
        }
      }
    },
    []
  )

  const prefetchPage = useCallback((id: string, isFolder: boolean) => {
    if (isFolder || pageCache.current.has(id) || prefetching.current.has(id) || prefetching.current.size >= 2) return
    prefetching.current.add(id)
    void api<{ page: Page }>(`/pages/${id}`)
      .then((res) => {
        if (pageCache.current.has(id)) return
        setCachedPage(res.page)
      })
      .catch(() => {})
      .finally(() => {
        prefetching.current.delete(id)
      })
  }, [setCachedPage])

  return {
    pageCache,
    pageVersionsRef,
    setCachedPage,
    pruneCache,
    syncListVersions,
    prefetchPage
  }
}

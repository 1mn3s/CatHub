import { useCallback, useEffect, useRef } from 'react'
import { api } from '../../api'
import type { Page, PageMeta } from '../../types'
import { acceptsPage, PageCache } from './pageCache'

export function usePageCache(isOpenOrPending: (id: string) => boolean) {
  const pageCache = useRef(new PageCache())
  const prefetching = useRef(new Map<string, AbortController>())
  const pageVersionsRef = useRef<Map<string, number>>(new Map())

  const setCachedPage = useCallback((page: Page) => {
    pageCache.current.set(page.id, page)
    if (typeof page.version === 'number') {
      pageVersionsRef.current.set(page.id, page.version)
    }
  }, [])

  const invalidateCache = useCallback(() => {
    for (const request of prefetching.current.values()) request.abort()
    prefetching.current.clear()
    pageCache.current.clear()
  }, [])
  useEffect(() => invalidateCache, [invalidateCache])

  const pruneCache = useCallback((existingIds: Set<string>) => {
    for (const [id, request] of prefetching.current) {
      if (!existingIds.has(id)) request.abort()
    }
    for (const cachedId of pageCache.current.keys()) {
      if (!existingIds.has(cachedId) && !isOpenOrPending(cachedId)) {
        pageCache.current.delete(cachedId)
        pageVersionsRef.current.delete(cachedId)
      }
    }
    for (const id of pageVersionsRef.current.keys()) {
      if (!existingIds.has(id) && !isOpenOrPending(id)) pageVersionsRef.current.delete(id)
    }
  }, [isOpenOrPending])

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
    if (isFolder || isOpenOrPending(id) || pageCache.current.has(id) || prefetching.current.has(id) || prefetching.current.size >= 2) return
    const controller = new AbortController()
    prefetching.current.set(id, controller)
    void api<{ page: Page }>(`/pages/${id}`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted || res.page.id !== id || pageCache.current.has(id) ||
            !acceptsPage(res.page, pageVersionsRef.current.get(id), isOpenOrPending(id))) return
        setCachedPage(res.page)
      })
      .catch(() => {})
      .finally(() => {
        if (prefetching.current.get(id) === controller) prefetching.current.delete(id)
      })
  }, [setCachedPage, isOpenOrPending])

  return {
    pageCache,
    pageVersionsRef,
    setCachedPage,
    pruneCache,
    invalidateCache,
    syncListVersions,
    prefetchPage
  }
}

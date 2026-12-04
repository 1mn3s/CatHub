export type StoredDraft<T> = {
  id: string
  patch: Partial<T>
  savedAt: number
}

export interface DraftStorage<T extends object> {
  saveDraft(id: string, patch: Partial<T>): Promise<void> | void
  loadDraft(id: string): Promise<StoredDraft<T> | null>
  listDrafts(): Promise<Array<StoredDraft<T>>>
  deleteDraft(id: string): Promise<void> | void
}

const DB_NAME = 'cathub-unsaved-drafts-v1'
const STORE_NAME = 'drafts'
const DB_VERSION = 1

function openDraftDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export function createIndexedDbDraftStore<T extends object>(): DraftStorage<T> {
  let dbPromise: Promise<IDBDatabase | null> | null = null
  const getDb = () => {
    if (!dbPromise) dbPromise = openDraftDb()
    return dbPromise
  }

  return {
    async saveDraft(id: string, patch: Partial<T>) {
      const db = await getDb()
      if (!db) return
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite')
          const store = tx.objectStore(STORE_NAME)
          const getReq = store.get(id)
          getReq.onsuccess = () => {
            const existing = getReq.result as StoredDraft<T> | undefined
            const merged: StoredDraft<T> = {
              id,
              patch: { ...(existing?.patch || {}), ...patch },
              savedAt: Date.now()
            }
            store.put(merged)
          }
          tx.oncomplete = () => resolve()
          tx.onerror = () => resolve()
          tx.onabort = () => resolve()
        } catch {
          resolve()
        }
      })
    },

    async loadDraft(id: string): Promise<StoredDraft<T> | null> {
      const db = await getDb()
      if (!db) return null
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readonly')
          const req = tx.objectStore(STORE_NAME).get(id)
          req.onsuccess = () => resolve((req.result as StoredDraft<T> | undefined) ?? null)
          req.onerror = () => resolve(null)
        } catch {
          resolve(null)
        }
      })
    },

    async listDrafts(): Promise<Array<StoredDraft<T>>> {
      const db = await getDb()
      if (!db) return []
      return new Promise((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readonly')
          const req = tx.objectStore(STORE_NAME).getAll()
          req.onsuccess = () => {
            const items = (req.result as Array<StoredDraft<T>> | undefined) ?? []
            resolve(items.sort((a, b) => b.savedAt - a.savedAt))
          }
          req.onerror = () => resolve([])
        } catch {
          resolve([])
        }
      })
    },

    async deleteDraft(id: string) {
      const db = await getDb()
      if (!db) return
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(STORE_NAME, 'readwrite')
          tx.objectStore(STORE_NAME).delete(id)
          tx.oncomplete = () => resolve()
          tx.onerror = () => resolve()
          tx.onabort = () => resolve()
        } catch {
          resolve()
        }
      })
    }
  }
}

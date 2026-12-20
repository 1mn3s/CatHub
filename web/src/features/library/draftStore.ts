import { protectBrowserValue, revealBrowserValue } from '../security/browserVault'
import { browserDraftScope } from '../../api'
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

function openDraftDb(name: string): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(name, DB_VERSION)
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

export function createIndexedDbDraftStore<T extends object>(databaseName?: string): DraftStorage<T> & { close?: () => void } {
  let dbPromise: Promise<IDBDatabase | null> | null = null
  let queue: Promise<unknown> = Promise.resolve()
  const getDb = () =>
    (dbPromise ??= openDraftDb(databaseName || (browserDraftScope() ? `${DB_NAME}.${browserDraftScope()}` : DB_NAME)).then((db) => {
      if (db) {
        db.onversionchange = () => {
          db.close()
          dbPromise = null
        }
      }
      return db
    }))
  const read = async (id?: string): Promise<unknown> => {
    const db = await getDb()
    if (!db) return id ? null : []
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const req = id ? tx.objectStore(STORE_NAME).get(id) : tx.objectStore(STORE_NAME).getAll()
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
  }
  const decode = async (record: any): Promise<StoredDraft<T> | null> => record
    ? record.protected ? revealBrowserValue<StoredDraft<T>>(record.protected) : record as StoredDraft<T>
    : null
  const store: DraftStorage<T> & { close?: () => void } = {
    saveDraft(id, patch) {
      const work = queue.catch(() => {}).then(async () => {
        const db = await getDb()
        if (!db) return
        const previous = await decode(await read(id))
        const merged: StoredDraft<T> = { id, patch: { ...previous?.patch, ...patch }, savedAt: Date.now() }
        const protectedValue = await protectBrowserValue(merged)
        const value = protectedValue === merged ? merged : { id, protected: protectedValue }
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite')
          tx.objectStore(STORE_NAME).put(value)
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
          tx.onabort = () => reject(tx.error)
        })
      })
      queue = work
      return work
    },
    async loadDraft(id) { await queue.catch(() => {}); return decode(await read(id)) },
    async listDrafts() {
      await queue.catch(() => {})
      const records = await read() as unknown[]
      const decoded = await Promise.all(records.map(decode))
      return decoded.filter((record): record is StoredDraft<T> => record !== null).sort((a, b) => b.savedAt - a.savedAt)
    },
    async deleteDraft(id) {
      await queue.catch(() => {})
      const db = await getDb()
      if (!db) return
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite')
        tx.objectStore(STORE_NAME).delete(id)
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
      })
    },
    close() {
      const pending = dbPromise
      dbPromise = null
      if (pending) void pending.then((db) => db?.close()).catch(() => {})
    }
  }
  return store
}
export async function encryptExistingDrafts() {
  const names = typeof indexedDB !== 'undefined' && indexedDB.databases
    ? (await indexedDB.databases()).map(db => db.name).filter((name): name is string => Boolean(name && (name === DB_NAME || name.startsWith(`${DB_NAME}.`))))
    : [undefined]
  for (const name of names) {
    const store = createIndexedDbDraftStore<Record<string, unknown>>(name)
    try {
      for (const draft of await store.listDrafts()) await store.saveDraft(draft.id, draft.patch)
    } finally {
      store.close?.()
    }
  }
}

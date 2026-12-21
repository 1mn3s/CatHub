import { protectBrowserValue, revealBrowserValue } from '../security/browserVault'
import { api, browserDraftScope, hasLocalProfile } from '../../api'
export type DraftRevision = { writer: string; revision: number; baseVersion?: number | null }
export type StoredDraft<T> = Partial<DraftRevision> & {
  id: string
  patch: Partial<T>
  savedAt: number
}

export interface DraftStorage<T extends object> {
  saveDraft(id: string, patch: Partial<T>, revision?: DraftRevision): Promise<void> | void
  loadDraft(id: string): Promise<StoredDraft<T> | null>
  deleteDraft(id: string, revision?: DraftRevision): Promise<void> | void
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
      req.onblocked = req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

export function createIndexedDbDraftStore<T extends object>(databaseName?: string): DraftStorage<T> & { close?: () => void; listDrafts(): Promise<Array<StoredDraft<T>>> } {
  let dbPromise: Promise<IDBDatabase | null> | null = null
  let queue: Promise<unknown> = Promise.resolve()
  const getDb = () =>
    (dbPromise ??= openDraftDb(databaseName || (browserDraftScope() ? `${DB_NAME}.${browserDraftScope()}` : DB_NAME)).then((db) => {
      if (!db) dbPromise = null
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
    if (!db) throw new Error('IndexedDB indisponível.')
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
  const store: DraftStorage<T> & { close?: () => void; listDrafts(): Promise<Array<StoredDraft<T>>> } = {
    saveDraft(id, patch, revision) {
      const work = queue.catch(() => {}).then(async () => {
        const db = await getDb()
        if (!db) throw new Error('IndexedDB indisponível.')
        const previous = revision ? null : await decode(await read(id))
        const merged: StoredDraft<T> = { ...previous, ...revision, id, patch: { ...previous?.patch, ...patch }, savedAt: Date.now() }
        const protectedValue = await protectBrowserValue(merged)
        const value = protectedValue === merged ? merged : { id, writer: merged.writer, revision: merged.revision, protected: protectedValue }
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, 'readwrite')
          const records = tx.objectStore(STORE_NAME)
          const request = records.get(id)
          request.onsuccess = () => {
            const row = request.result
            if (revision && row?.writer === revision.writer && row.revision >= revision.revision) {
              tx.abort()
              return
            }
            records.put(value)
          }
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
          tx.onabort = () => reject(tx.error ?? new Error('Gravação de rascunho cancelada.'))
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
    async deleteDraft(id, revision) {
      await queue.catch(() => {})
      const db = await getDb()
      if (!db) throw new Error('IndexedDB indisponível.')
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite')
        const records = tx.objectStore(STORE_NAME)
        const request = records.get(id)
        request.onsuccess = () => {
          const row = request.result
          if (!revision || (revision.writer ? row?.writer === revision.writer && row.revision <= revision.revision : !row?.writer))
            records.delete(id)
        }
        tx.onabort = () => reject(tx.error)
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

// The profile header comes from the existing local API handshake, independent of origin/port.
export function createDraftStore<T extends object>(): DraftStorage<T> {
  const browser = createIndexedDbDraftStore<T>()
  const path = (id: string) => `/pages/${encodeURIComponent(id)}/drafts`
  return {
    async saveDraft(id, patch, revision) {
      if (!hasLocalProfile()) return browser.saveDraft(id, patch, revision)
      await api(path(id), { method: 'POST', body: JSON.stringify({ ...revision, patch }) })
    },
    async loadDraft(id) {
      if (!hasLocalProfile()) return browser.loadDraft(id)
      const { draft } = await api<{ draft: StoredDraft<T> | null }>(path(id), { cache: 'no-store' })
      return draft ?? (typeof indexedDB === 'undefined' ? null : browser.loadDraft(id))
    },
    async deleteDraft(id, revision) {
      if (!hasLocalProfile() || !revision?.writer) return browser.deleteDraft(id, revision)
      await api(path(id), { method: 'POST', body: JSON.stringify({ ...revision, remove: true }) })
    }
  }
}

export function draftMatchesBase(draft: Partial<DraftRevision>, version?: number) {
  return typeof draft.baseVersion === 'number' && draft.baseVersion === version
}

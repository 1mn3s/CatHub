import type { DraftStorage } from './draftStore'

type State = 'saved' | 'saving' | 'error'
type Entry<T> = {
  pending?: Partial<T>
  lazy?: () => Partial<T>
  timer?: ReturnType<typeof setTimeout>
  draftTimer?: ReturnType<typeof setTimeout>
  running?: Promise<boolean>
  lastState?: State
}

/** One serialized queue per page. Failed batches merge underneath newer edits and persist durable drafts. */
export class SaveQueue<T extends object, R> {
  private entries = new Map<string, Entry<T>>()
  constructor(
    private options: {
      persist: (id: string, patch: Partial<T>) => Promise<R>
      saved: (id: string, result: R, newer?: Partial<T>) => void
      state: (id: string, state: State) => void
      error: (id: string, error: unknown) => void
      delay?: number
      draftStore?: DraftStorage<T>
      draftDelay?: number
    }
  ) {}
  private notifyState(id: string, entry: Entry<T>, state: State) {
    if (entry.lastState === state) return
    entry.lastState = state
    this.options.state(id, state)
  }
  private scheduleDraftWrite(id: string, entry: Entry<T>) {
    const store = this.options.draftStore
    if (!store) return
    clearTimeout(entry.draftTimer)
    entry.draftTimer = setTimeout(() => {
      const snapshot = this.snapshotEntry(entry, false)
      if (snapshot) void Promise.resolve(store.saveDraft(id, snapshot)).catch(() => {})
    }, this.options.draftDelay ?? 250)
  }
  private snapshotEntry(entry: Entry<T>, includeLazy: boolean): Partial<T> | null {
    const lazyPatch = includeLazy && entry.lazy ? entry.lazy() : undefined
    if (!entry.pending && !lazyPatch) return null
    return { ...(entry.pending || {}), ...(lazyPatch || {}) }
  }
  enqueue(id: string, patch: Partial<T>) {
    const entry = this.entries.get(id) || {}
    clearTimeout(entry.timer)
    if ('content' in patch) entry.lazy = undefined
    entry.pending = { ...entry.pending, ...patch }
    entry.timer = setTimeout(() => {
      void this.flush(id)
    }, this.options.delay ?? 750)
    this.entries.set(id, entry)
    this.scheduleDraftWrite(id, entry)
    this.notifyState(id, entry, 'saving')
  }
  enqueueLazy(id: string, resolvePatch: () => Partial<T>) {
    const entry = this.entries.get(id) || {}
    clearTimeout(entry.timer)
    entry.lazy = resolvePatch
    entry.timer = setTimeout(() => {
      void this.flush(id)
    }, this.options.delay ?? 750)
    this.entries.set(id, entry)
    this.notifyState(id, entry, 'saving')
  }
  /** Immediately serializes all pending/lazy edits into durable draft storage (e.g. on pagehide/visibilitychange). */
  persistDraftsNow() {
    const store = this.options.draftStore
    if (!store) return
    for (const [id, entry] of this.entries.entries()) {
      clearTimeout(entry.draftTimer)
      const snapshot = this.snapshotEntry(entry, true)
      if (snapshot) {
        void Promise.resolve(store.saveDraft(id, snapshot)).catch(() => {})
      }
    }
  }
  async flush(id: string): Promise<boolean> {
    const entry = this.entries.get(id)
    if (!entry) return true
    if (entry.running) {
      if (!(await entry.running)) return false
      return this.flush(id)
    }
    const lazyPatch = entry.lazy ? entry.lazy() : undefined
    entry.lazy = undefined
    if (!entry.pending && !lazyPatch) return true
    clearTimeout(entry.timer)
    clearTimeout(entry.draftTimer)
    const batch: Partial<T> = { ...(entry.pending || {}), ...(lazyPatch || {}) }
    entry.pending = undefined
    this.notifyState(id, entry, 'saving')
    const work = (async () => {
      try {
        const result = await this.options.persist(id, batch)
        const newer =
          entry.pending || entry.lazy
            ? { ...(entry.pending || {}), ...(entry.lazy ? entry.lazy() : {}) }
            : undefined
        this.options.saved(id, result, newer)
        if (!entry.pending && !entry.lazy) {
          void Promise.resolve(this.options.draftStore?.deleteDraft(id)).catch(() => {})
        }
        this.notifyState(id, entry, entry.pending || entry.lazy ? 'saving' : 'saved')
        return true
      } catch (error) {
        // Keep unsaved fields from the failed batch and the most recent value of each field.
        entry.pending = { ...batch, ...entry.pending }
        clearTimeout(entry.timer)
        clearTimeout(entry.draftTimer)
        void Promise.resolve(this.options.draftStore?.saveDraft(id, entry.pending)).catch(() => {})
        this.notifyState(id, entry, 'error')
        this.options.error(id, error)
        return false
      }
    })()
    entry.running = work
    const ok = await work
    entry.running = undefined
    if (!ok) return false
    if (!entry.pending && !entry.lazy) {
      this.entries.delete(id)
      return true
    }
    return this.flush(id)
  }
  async flushAll() {
    for (const id of this.entries.keys()) if (!(await this.flush(id))) return false
    return !this.hasUnsaved()
  }
  hasUnsaved() {
    return [...this.entries.values()].some((entry) => entry.pending || entry.lazy || entry.running)
  }
  getPending(id: string): Partial<T> | null {
    const entry = this.entries.get(id)
    if (!entry) return null
    return this.snapshotEntry(entry, true)
  }
  forget(id: string) {
    const entry = this.entries.get(id)
    clearTimeout(entry?.timer)
    clearTimeout(entry?.draftTimer)
    this.entries.delete(id)
    void Promise.resolve(this.options.draftStore?.deleteDraft(id)).catch(() => {})
  }
  dispose() {
    for (const entry of this.entries.values()) {
      clearTimeout(entry.timer)
      clearTimeout(entry.draftTimer)
    }
  }
}

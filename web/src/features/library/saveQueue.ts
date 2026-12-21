import type { DraftStorage, DraftRevision } from './draftStore'

type State = 'saved' | 'saving' | 'error'
type Entry<T> = {
  pending?: Partial<T>
  lazy?: () => Partial<T>
  batch?: Partial<T>
  timer?: ReturnType<typeof setTimeout>
  deadline?: ReturnType<typeof setTimeout>
  draftTimer?: ReturnType<typeof setTimeout>
  running?: Promise<boolean>
  lastState?: State
  dirty: boolean
  revision: DraftRevision
  recovered?: DraftRevision
  storage?: Promise<void>
  storageFailed?: boolean
}

// Different tabs can start at the same revision. Give each edit session its own key.
function writerId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),
    byte => byte.toString(16).padStart(2, '0')).join('')
}

export class SaveQueue<T extends object, R> {
  private entries = new Map<string, Entry<T>>()
  constructor(
    private options: {
      persist: (id: string, patch: Partial<T>) => Promise<R>
      saved: (id: string, result: R, newer?: Partial<T>) => void
      state: (id: string, state: State) => void
      error: (id: string, error: unknown) => void
      delay?: number
      maxWait?: number
      draftStore?: DraftStorage<T>
      draftDelay?: number
      baseVersion?: (id: string) => number | undefined
    }
  ) {}
  private notifyState(id: string, entry: Entry<T>, state: State) {
    if (entry.lastState === state) return
    entry.lastState = state
    this.options.state(id, state)
  }
  private materialize(entry: Entry<T>) {
    if (entry.lazy) {
      entry.pending = { ...entry.pending, ...entry.lazy() }
      entry.lazy = undefined
    }
    return entry.pending
  }
  private storage(id: string, entry: Entry<T>, action: () => void | Promise<void>) {
    const run = async () => {
      try {
        await action()
        entry.storageFailed = false
      } catch (error) {
        entry.storageFailed = true
        entry.dirty = true
        this.notifyState(id, entry, 'error')
        this.options.error(id, new Error('Falha no armazenamento do rascunho. ' +
          (error instanceof Error ? error.message : 'Verifique o espaço disponível.')))
      }
    }
    entry.storage = entry.storage ? entry.storage.then(run) : run()
    return entry.storage
  }
  private checkpoint(id: string, entry: Entry<T>) {
    clearTimeout(entry.draftTimer)
    entry.draftTimer = undefined
    const store = this.options.draftStore
    if (!store || !entry.dirty) return entry.storage
    let snapshot: Partial<T> | null
    try {
      snapshot = this.getPending(id)
    } catch (error) {
      this.notifyState(id, entry, 'error')
      this.options.error(id, error)
      return entry.storage
    }
    if (!snapshot) return entry.storage
    entry.dirty = false
    const revision = { ...entry.revision, revision: entry.revision.revision + 1 }
    entry.revision = revision
    return this.storage(id, entry, () => store.saveDraft(id, snapshot, revision))
  }
  private schedule(id: string) {
    let entry = this.entries.get(id)
    if (!entry) {
      entry = {
        dirty: true,
        revision: { writer: writerId(), revision: 0, baseVersion: this.options.baseVersion?.(id) }
      }
      this.entries.set(id, entry)
    }
    entry.dirty = true
    clearTimeout(entry.timer)
    const flush = () => void this.flush(id)
    entry.timer = setTimeout(flush, this.options.delay ?? 750)
    entry.deadline ??= setTimeout(flush, this.options.maxWait ?? 3000)
    // Throttle from the first edit, without postponing on each keystroke.
    if (this.options.draftStore)
      entry.draftTimer ??= setTimeout(() => this.checkpoint(id, entry), this.options.draftDelay ?? 500)
    this.notifyState(id, entry, 'saving')
    return entry
  }
  enqueue(id: string, patch: Partial<T>, recovered?: DraftRevision) {
    const entry = this.schedule(id)
    if ('content' in patch) entry.lazy = undefined
    entry.pending = { ...entry.pending, ...structuredClone(patch) }
    if (recovered) entry.recovered = recovered
  }
  /** Resolver must capture an immutable document, never the live editor. */
  enqueueLazy(id: string, resolvePatch: () => Partial<T>) {
    this.schedule(id).lazy = resolvePatch
  }
  persistDraftsNow() {
    return Promise.all([...this.entries].map(([id, entry]) => this.checkpoint(id, entry)))
  }
  private clear(entry: Entry<T>) {
    clearTimeout(entry.timer)
    clearTimeout(entry.deadline)
    clearTimeout(entry.draftTimer)
    entry.deadline = entry.draftTimer = undefined
  }
  private remove(id: string, entry: Entry<T>) {
    const store = this.options.draftStore
    if (!store) return
    const revision = entry.revision
    return this.storage(id, entry, async () => {
      if (revision.revision) await store.deleteDraft(id, revision)
      if (entry.recovered) await store.deleteDraft(id, entry.recovered)
    })
  }
  async flush(id: string): Promise<boolean> {
    const entry = this.entries.get(id)
    if (!entry) return true
    if (entry.running) {
      if (!(await entry.running)) return false
      return this.flush(id)
    }
    this.clear(entry)
    let batch: Partial<T> | undefined
    try {
      batch = this.materialize(entry)
    } catch (error) {
      this.notifyState(id, entry, 'error')
      this.options.error(id, error)
      return false
    }
    if (!batch) return true
    entry.batch = batch
    entry.pending = undefined
    this.notifyState(id, entry, 'saving')
    const work = (async () => {
      try {
        const checkpoint = this.checkpoint(id, entry)
        if (checkpoint) await checkpoint
        if (this.entries.get(id) !== entry) return true
        const result = await this.options.persist(id, batch)
        if (this.entries.get(id) !== entry) return true
        entry.batch = undefined
        this.options.saved(id, result, this.materialize(entry))
        entry.revision = { ...entry.revision, baseVersion: this.options.baseVersion?.(id) }
        if (entry.pending) {
          entry.dirty = true
        } else {
          await this.remove(id, entry)
        }
        this.notifyState(id, entry, entry.pending || entry.lazy ? 'saving' : entry.storageFailed ? 'error' : 'saved')
        return true
      } catch (error) {
        if (this.entries.get(id) !== entry) return true
        entry.pending = { ...batch, ...entry.pending }
        entry.batch = undefined
        this.clear(entry)
        await this.checkpoint(id, entry)
        this.notifyState(id, entry, 'error')
        this.options.error(id, error)
        return false
      }
    })()
    entry.running = work
    const ok = await work
    entry.running = undefined
    if (!ok || this.entries.get(id) !== entry) return ok
    if (entry.pending || entry.lazy) return this.flush(id)
    this.entries.delete(id)
    return true
  }
  async flushAll() {
    for (const id of this.entries.keys()) if (!(await this.flush(id))) return false
    return !this.hasUnsaved()
  }
  hasUnsaved(id?: string) {
    return id === undefined ? this.entries.size > 0 : this.entries.has(id)
  }
  getPending(id: string): Partial<T> | null {
    const entry = this.entries.get(id)
    if (!entry) return null
    const pending = this.materialize(entry)
    return entry.batch || pending ? { ...entry.batch, ...pending } : null
  }
  forget(id: string) {
    const entry = this.entries.get(id)
    if (!entry) return
    this.clear(entry)
    this.entries.delete(id)
    void this.remove(id, entry)
  }
  dispose() {
    void this.persistDraftsNow()
    for (const entry of this.entries.values()) this.clear(entry)
  }
}

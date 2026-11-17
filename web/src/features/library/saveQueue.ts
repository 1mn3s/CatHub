type State = 'saved' | 'saving' | 'error'
type Entry<T> = {
  pending?: Partial<T>
  timer?: ReturnType<typeof setTimeout>
  running?: Promise<boolean>
}

/** One serialized queue per page. Failed batches merge underneath newer edits. */
export class SaveQueue<T extends object, R> {
  private entries = new Map<string, Entry<T>>()
  constructor(
    private options: {
      persist: (id: string, patch: Partial<T>) => Promise<R>
      saved: (id: string, result: R, newer?: Partial<T>) => void
      state: (id: string, state: State) => void
      error: (id: string, error: unknown) => void
      delay?: number
    }
  ) {}
  enqueue(id: string, patch: Partial<T>) {
    const entry = this.entries.get(id) || {}
    clearTimeout(entry.timer)
    entry.pending = { ...entry.pending, ...patch }
    entry.timer = setTimeout(() => {
      void this.flush(id)
    }, this.options.delay ?? 750)
    this.entries.set(id, entry)
    this.options.state(id, 'saving')
  }
  async flush(id: string): Promise<boolean> {
    const entry = this.entries.get(id)
    if (!entry) return true
    if (entry.running) {
      if (!(await entry.running)) return false
      return this.flush(id)
    }
    if (!entry.pending) return true
    clearTimeout(entry.timer)
    const batch = entry.pending
    entry.pending = undefined
    this.options.state(id, 'saving')
    const work = (async () => {
      try {
        const result = await this.options.persist(id, batch)
        this.options.saved(id, result, entry.pending)
        this.options.state(id, entry.pending ? 'saving' : 'saved')
        return true
      } catch (error) {
        // Keep unsaved fields from the failed batch and the most recent value of each field.
        entry.pending = { ...batch, ...entry.pending }
        clearTimeout(entry.timer)
        this.options.state(id, 'error')
        this.options.error(id, error)
        return false
      }
    })()
    entry.running = work
    const ok = await work
    entry.running = undefined
    return ok ? this.flush(id) : false
  }
  async flushAll() {
    for (const id of this.entries.keys()) if (!(await this.flush(id))) return false
    return !this.hasUnsaved()
  }
  hasUnsaved() {
    return [...this.entries.values()].some((entry) => entry.pending || entry.running)
  }
  forget(id: string) {
    const entry = this.entries.get(id)
    clearTimeout(entry?.timer)
    this.entries.delete(id)
  }
  dispose() {
    for (const entry of this.entries.values()) clearTimeout(entry.timer)
  }
}

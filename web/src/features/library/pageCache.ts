import type { Page } from '../../types'

const MAX_PAGES = 12
const MAX_BYTES = 16 * 1024 * 1024

/** A conservative content estimate, without serializing another copy of the document. */
function estimateBytes(value: unknown, limit: number): number {
  let bytes = 0
  const pending: unknown[] = [value]
  while (pending.length && bytes <= limit) {
    const item = pending.pop()
    if (typeof item === 'string') bytes += item.length * 2
    else if (item && typeof item === 'object') {
      bytes += 96
      for (const child of Object.values(item)) pending.push(child)
    } else bytes += 8
  }
  return bytes
}

/** Evicts document copies only. SaveQueue and version tracking have their own lifetime. */
export class PageCache extends Map<string, Page> {
  private weights = new Map<string, number>()
  private bytes = 0
  constructor(private maxPages = MAX_PAGES, private maxBytes = MAX_BYTES) { super() }

  override get(id: string): Page | undefined {
    const page = super.get(id)
    if (page) {
      super.delete(id)
      super.set(id, page)
    }
    return page
  }

  override set(id: string, page: Page): this {
    this.delete(id)
    const weight = estimateBytes(page, this.maxBytes)
    // Large active documents live in the editor; do not retain an extra cached copy.
    if (weight > this.maxBytes) return this
    super.set(id, page)
    this.weights.set(id, weight)
    this.bytes += weight
    while (this.size > this.maxPages || this.bytes > this.maxBytes) {
      const oldest = this.keys().next().value
      if (oldest === undefined) break
      this.delete(oldest)
    }
    return this
  }

  override delete(id: string): boolean {
    this.bytes -= this.weights.get(id) ?? 0
    this.weights.delete(id)
    return super.delete(id)
  }

  override clear(): void {
    super.clear()
    this.weights.clear()
    this.bytes = 0
  }
}

import { deepEqual } from 'fast-equals'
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
  private contentWeights = new WeakMap<Page['content'], number>()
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
    // Metadata-only edits reuse immutable snapshots. Weak keys cannot pin evicted notes.
    const { content, ...metadata } = page
    let contentBytes = this.contentWeights.get(content)
    if (contentBytes === undefined) {
      contentBytes = estimateBytes(content, this.maxBytes)
      this.contentWeights.set(content, contentBytes)
    }
    const weight = contentBytes + estimateBytes(metadata, this.maxBytes - contentBytes)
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

// List metadata alone must never advance an open editor's optimistic base.
export function acceptsPage(page: Page, knownVersion: number | undefined, pending: boolean) {
  return !pending && (knownVersion === undefined || (page.version ?? 0) >= knownVersion)
}

export type OpenPage = Page & { editorEpoch?: number }

/** Change the mount key only for confirmed replacements, never for a local save. */
export function replaceDocument(previous: OpenPage | null, incoming: Page): OpenPage {
  if (!previous || previous.id !== incoming.id) return incoming
  const changed = !deepEqual(previous.content, incoming.content)
  return { ...incoming, editorEpoch: (previous.editorEpoch ?? 0) + Number(changed) }
}

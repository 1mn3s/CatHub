export type EpubTocEntry = {
  id: string
  label: string
  href: string
}

export function flattenToc(items: Array<{ id?: string; label?: string; href?: string; subitems?: unknown[] }>): EpubTocEntry[] {
  const out: EpubTocEntry[] = []
  const walk = (list: typeof items) => {
    for (const item of list) {
      if (item.href && item.label) {
        out.push({ id: item.id || item.href, label: item.label.trim(), href: item.href })
      }
      if (Array.isArray(item.subitems) && item.subitems.length > 0) {
        walk(item.subitems as typeof items)
      }
    }
  }
  walk(items)
  return out
}

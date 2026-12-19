import { isDocumentView } from './document-views.js'

export type RichNode = {
  type: string
  attrs?: Record<string, unknown>
  content?: RichNode[]
  text?: string
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>
}
const validNodeTypes = new Set([
  'doc',
  'paragraph',
  'heading',
  'text',
  'bulletList',
  'orderedList',
  'listItem',
  'taskList',
  'taskItem',
  'blockquote',
  'codeBlock',
  'hardBreak',
  'horizontalRule',
  'table',
  'tableRow',
  'tableCell',
  'tableHeader',
  'details',
  'detailsSummary',
  'detailsContent',
  'columns',
  'column',
  'callout',
  'inlineMath',
  'image',
  'video'
])
const validMarkTypes = new Set([
  'bold',
  'italic',
  'strike',
  'underline',
  'code',
  'link',
  'highlight',
  'subscript',
  'superscript'
])
const validAttrs = new Set([
  'documentView',
  'folderLock',
  'level',
  'start',
  'language',
  'src',
  'alt',
  'title',
  'href',
  'target',
  'rel',
  'checked',
  'open',
  'colspan',
  'rowspan',
  'colwidth',
  'width',
  'height',
  'variant',
  'formula',
  'color',
  'sourceUrl',
  'caption',
  'mimeType',
  'align',
  'frame',
  'widthPct',
  'indent'
])
const validImageAligns = new Set(['left', 'center', 'right', 'float-left', 'float-right', 'inline'])
const validImageFrames = new Set(['none', 'subtle', 'shadow', 'polaroid'])
const validCalloutVariants = new Set(['note', 'tip', 'warning', 'important', 'definition'])
const validHighlightColors = new Set(['yellow', 'green', 'blue', 'pink', 'purple'])
const safeLink = (href: string) =>
  href.length < 1800 &&
  (/^cathub-local:[a-f0-9]{64}$/i.test(href) || /^(https?:\/\/|mailto:)/i.test(href) || /^#document=[a-z0-9-]{1,100}$/i.test(href) || /^\/api\/workspace\/assets\/[a-z0-9-]{1,100}$/i.test(href) ||
    /^\/api\/notebooks\/[a-f0-9-]{36}\/sources\/[a-f0-9-]{36}\/chunks\/[a-f0-9-]{36}\?revision=\d+&start=\d+&end=\d+$/i.test(href))
function sanitizeNode(node: unknown, depth = 0): RichNode {
  if (
    depth > 35 ||
    typeof node !== 'object' ||
    node === null ||
    Array.isArray(node)
  )
    throw Error('Estrutura de documento inválida')
  const n = node as Record<string, unknown>
  if (typeof n.type !== 'string' || !validNodeTypes.has(n.type))
    throw Error('Tipo de conteúdo não permitido')
  const next: RichNode = { type: n.type }
  if (n.type === 'text') {
    if (typeof n.text !== 'string') throw Error('Texto inválido')
    next.text = n.text
  }
  if (n.attrs && typeof n.attrs === 'object' && !Array.isArray(n.attrs)) {
    const attrs: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(n.attrs)) {
      if (!validAttrs.has(key)) continue
      if (key === 'documentView' && n.type === 'doc' && isDocumentView(value)) {
        attrs.documentView = value
      } else if (
        key === 'folderLock' &&
        n.type === 'doc' &&
        value &&
        typeof value === 'object' &&
        !Array.isArray(value)
      ) {
        const rec = value as Record<string, unknown>
        if (
          rec.alg === 'scrypt-v1' &&
          typeof rec.salt === 'string' &&
          /^[0-9a-f]{32}$/i.test(rec.salt) &&
          typeof rec.hash === 'string' &&
          /^[0-9a-f]{128}$/i.test(rec.hash)
        ) {
          attrs.folderLock = { alg: 'scrypt-v1', salt: rec.salt, hash: rec.hash }
        }
      } else if (key === 'src') {
        if (
          typeof value === 'string' &&
          (/^cathub-local:[a-f0-9]{64}$/i.test(value) || (n.type === 'video'
            ? /^\/api\/workspace\/assets\/[a-z0-9_-]{1,100}(\?inline=1)?$/i.test(value)
            : /^\/api\/uploads\/[0-9a-f-]{36}$/i.test(value)))
        )
          attrs.src = value
      } else if (key === 'sourceUrl' && n.type === 'video') {
        if (typeof value === 'string' && value.length < 1800 && /^https?:\/\//i.test(value))
          attrs.sourceUrl = value
      } else if (key === 'caption' && (n.type === 'video' || n.type === 'image')) {
        if (typeof value === 'string' && value.length <= 500) attrs.caption = value
      } else if (key === 'mimeType' && n.type === 'video') {
        if (typeof value === 'string' && /^video\/[a-z0-9.+-]{1,40}$/i.test(value))
          attrs.mimeType = value
      } else if (key === 'href') {
        if (typeof value === 'string' && value.length < 1800 && safeLink(value)) attrs.href = value
      } else if (
        key === 'level' &&
        Number.isInteger(value) &&
        Number(value) >= 1 &&
        Number(value) <= 6
      )
        attrs.level = value
      else if (
        key === 'start' &&
        Number.isInteger(value) &&
        Number(value) >= 1 &&
        Number(value) <= 10000
      )
        attrs.start = value
      else if (key === 'language' && typeof value === 'string' && value.length < 40)
        attrs.language = value
      else if (['alt', 'title'].includes(key) && typeof value === 'string' && value.length < 250)
        attrs[key] = value
      else if (key === 'checked' && typeof value === 'boolean') attrs.checked = value
      else if (key === 'open' && n.type === 'details' && typeof value === 'boolean')
        attrs.open = value
      else if (
        ['width', 'height'].includes(key) &&
        n.type === 'image' &&
        Number.isInteger(value) &&
        Number(value) >= 1 &&
        Number(value) <= 4096
      )
        attrs[key] = value
      else if (
        key === 'widthPct' &&
        n.type === 'image' &&
        Number.isInteger(value) &&
        Number(value) >= 15 &&
        Number(value) <= 100
      )
        attrs.widthPct = value
      else if (
        key === 'align' &&
        n.type === 'image' &&
        typeof value === 'string' &&
        validImageAligns.has(value)
      )
        attrs.align = value
      else if (
        key === 'frame' &&
        n.type === 'image' &&
        typeof value === 'string' &&
        validImageFrames.has(value)
      )
        attrs.frame = value
      else if (
        key === 'indent' &&
        (n.type === 'paragraph' || n.type === 'heading') &&
        Number.isInteger(value) &&
        Number(value) >= 0 &&
        Number(value) <= 6
      )
        attrs.indent = value
      else if (
        key === 'width' &&
        n.type === 'video' &&
        Number.isInteger(value) &&
        Number(value) >= 25 &&
        Number(value) <= 100
      )
        attrs.width = value
      else if (
        ['colspan', 'rowspan'].includes(key) &&
        ['tableCell', 'tableHeader'].includes(n.type) &&
        Number.isInteger(value) &&
        Number(value) >= 1 &&
        Number(value) <= 100
      )
        attrs[key] = value
      else if (
        key === 'colwidth' &&
        ['tableCell', 'tableHeader'].includes(n.type) &&
        Array.isArray(value) &&
        value.length <= 100 &&
        value.every((width) => Number.isInteger(width) && width >= 1 && width <= 4096)
      )
        attrs.colwidth = value
      else if (['target', 'rel'].includes(key) && typeof value === 'string' && value.length < 80)
        attrs[key] = value
      else if (
        key === 'variant' &&
        n.type === 'callout' &&
        typeof value === 'string' &&
        validCalloutVariants.has(value)
      )
        attrs.variant = value
      else if (
        key === 'formula' &&
        n.type === 'inlineMath' &&
        typeof value === 'string' &&
        value.length <= 500
      )
        attrs.formula = value
    }
    if (Object.keys(attrs).length) next.attrs = attrs
  }
  if (Array.isArray(n.marks)) {
    next.marks = n.marks
      .filter(
        (m) =>
          m && typeof m === 'object' && typeof m.type === 'string' && validMarkTypes.has(m.type)
      )
      .slice(0, 10)
      .map((m) => {
        const o: { type: string; attrs?: Record<string, unknown> } = { type: m.type }
        if (m.type === 'link' && typeof m.attrs?.href === 'string' && safeLink(m.attrs.href))
          o.attrs = { href: m.attrs.href, target: '_blank', rel: 'noopener noreferrer nofollow' }
        else if (
          m.type === 'highlight' &&
          typeof m.attrs?.color === 'string' &&
          validHighlightColors.has(m.attrs.color)
        )
          o.attrs = { color: m.attrs.color }
        return o
      })
  }
  if (Array.isArray(n.content)) {
    next.content = n.content.map((child) => sanitizeNode(child, depth + 1))
  }
  return next
}
export function normalizeDoc(content: unknown): RichNode {
  const obj = sanitizeNode(content)
  if (obj.type !== 'doc') throw Error('A raiz do documento precisa ser doc')
  return obj
}
export function plainText(node: RichNode): string {
  const parts: string[] = []
  const pending = [node]
  while (pending.length) {
    const current = pending.pop()!
    if (current.text) parts.push(current.text)
    if (current.type === 'inlineMath' && typeof current.attrs?.formula === 'string' && current.attrs.formula)
      parts.push(current.attrs.formula)
      if (current.type === 'image' && typeof current.attrs?.alt === 'string' && current.attrs.alt) parts.push(current.attrs.alt)
      if (current.type === 'video' || current.type === 'image') {
      if (typeof current.attrs?.title === 'string' && current.attrs.title) parts.push(current.attrs.title)
      if (typeof current.attrs?.caption === 'string' && current.attrs.caption) parts.push(current.attrs.caption)
    }
    const children = current.content || []
    for (let i = children.length - 1; i >= 0; i--) pending.push(children[i])
  }
  return parts.join(' ')
}
const escapeMd = (s: string) => s.replace(/([\\*_[\]`])/g, '\\$1')
function inline(node: RichNode): string {
  if (node.type === 'inlineMath') {
    const f = typeof node.attrs?.formula === 'string' ? node.attrs.formula.trim() : ''
    return f ? `$${f}$` : ''
  }
  let text =
    node.type === 'text' ? escapeMd(node.text || '') : (node.content || []).map(inline).join('')
  for (const mark of node.marks || []) {
    if (mark.type === 'bold') text = `**${text}**`
    if (mark.type === 'italic') text = `*${text}*`
    if (mark.type === 'strike') text = `~~${text}~~`
    if (mark.type === 'highlight') text = `==${text}==`
    if (mark.type === 'code') text = '`' + (node.text || '') + '`'
    if (mark.type === 'link' && mark.attrs?.href) text = `[${text}](${mark.attrs.href})`
  }
  if (node.type === 'image')
    return `![${escapeMd(String(node.attrs?.alt || 'imagem'))}](${node.attrs?.src || ''})`
  if (node.type === 'hardBreak') return '  \n'
  return text
}
export function toMarkdown(node: RichNode, depth = 0): string {
  const children = node.content || []
  const body = () => children.map((n) => toMarkdown(n, depth)).join('')
  if (node.type === 'doc') return body().trim() + '\n'
  if (node.type === 'text') return inline(node)
  if (node.type === 'columns' || node.type === 'details')
    return '```cathub-layout\n' + JSON.stringify(node, null, 2) + '\n```\n\n'
  if (node.type === 'table') {
    if (
      children.some((row) =>
        row.content?.some(
          (cell) => Number(cell.attrs?.colspan || 1) > 1 || Number(cell.attrs?.rowspan || 1) > 1
        )
      )
    )
      return '```cathub-table\n' + JSON.stringify(node, null, 2) + '\n```\n\n'
    const rows = children.map(
      (row) =>
        '| ' +
        (row.content || [])
          .map((cell) =>
            (cell.content || [])
              .map((part) => toMarkdown(part))
              .join(' ')
              .trim()
              .replace(/\|/g, '\\|')
              .replace(/\n/g, ' ')
          )
          .join(' | ') +
        ' |'
    )
    if (!rows.length) return ''
    return (
      [
        rows[0],
        '| ' + (children[0].content || []).map(() => '---').join(' | ') + ' |',
        ...rows.slice(1)
      ].join('\n') + '\n\n'
    )
  }
  if (node.type === 'paragraph') return children.map(inline).join('') + '\n\n'
  if (node.type === 'heading')
    return '#'.repeat(Number(node.attrs?.level) || 2) + ' ' + children.map(inline).join('') + '\n\n'
  if (node.type === 'codeBlock')
    return (
      '```' +
      String(node.attrs?.language || '') +
      '\n' +
      children.map((n) => n.text || '').join('') +
      '\n```\n\n'
    )
  if (node.type === 'blockquote')
    return (
      body()
        .trim()
        .split('\n')
        .map((s) => '> ' + s)
        .join('\n') + '\n\n'
    )
  if (node.type === 'callout') {
    const tag = String(node.attrs?.variant || 'note').toUpperCase()
    const lines = body().trim().split('\n')
    return [`> [!${tag}]`, ...lines.map((s) => '> ' + s)].join('\n') + '\n\n'
  }
  if (node.type === 'horizontalRule') return '---\n\n'
    if (node.type === 'image') {
      const caption = typeof node.attrs?.caption === 'string' ? node.attrs.caption.trim() : ''
      return inline(node) + (caption ? `\n\n${escapeMd(caption)}` : '') + '\n\n'
    }
  if (node.type === 'video') {
    const title = escapeMd(String(node.attrs?.title || 'Vídeo'))
    const src = String(node.attrs?.src || '')
    const sourceUrl = typeof node.attrs?.sourceUrl === 'string' ? node.attrs.sourceUrl : ''
    const caption = typeof node.attrs?.caption === 'string' ? node.attrs.caption.trim() : ''
    const parts = [`[Vídeo: ${title}](${src})`]
    if (sourceUrl) parts.push(`([fonte](${sourceUrl}))`)
    if (caption) parts.push(`— ${escapeMd(caption)}`)
    return parts.join(' ') + '\n\n'
  }
  if (node.type === 'bulletList' || node.type === 'orderedList') {
    return (
      children
        .map(
          (li, i) =>
            `${node.type === 'bulletList' ? '-' : (Number(node.attrs?.start) || 1) + i + '.'} ${li.content?.map((k) => (k.type === 'paragraph' ? (k.content || []).map(inline).join('') : toMarkdown(k, depth + 1).trim())).join('\n') || ''}\n`
        )
        .join('') + '\n'
    )
  }
  if (node.type === 'taskList')
    return (
      children
        .map(
          (li) =>
            `- [${li.attrs?.checked ? 'x' : ' '}] ${(li.content || []).map((k) => (k.type === 'paragraph' ? (k.content || []).map(inline).join('') : toMarkdown(k, depth + 1))).join('')}\n`
        )
        .join('') + '\n'
    )
  return body()
}
export const cleanTags = (tags: unknown): string[] =>
  Array.isArray(tags)
    ? [
        ...new Set(
          tags
            .filter((t) => typeof t === 'string')
            .map((t: string) => t.trim())
            .filter((t: string) => t.length > 0 && t.length <= 40)
        )
      ].slice(0, 16)
    : []
export const cleanTitle = (x: unknown) => (typeof x === 'string' ? x.trim().slice(0, 160) : '')

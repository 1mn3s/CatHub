export type TipTapNode = {
  type?: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: Array<{ type?: string; attrs?: Record<string, unknown> }>
  content?: TipTapNode[]
}

export type SlideItem = {
  id: string
  html: string
  speakerNotes: string
  isCover?: boolean
}

export type SlideColumn = {
  sourceId: string
  sourceTitle: string
  slides: SlideItem[]
}

export type SourceNote = {
  id: string
  title: string
  tags?: string[]
  content: TipTapNode
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function safeHref(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('mailto:') ||
    trimmed.startsWith('/api/') ||
    trimmed.startsWith('#/')
  ) {
    return trimmed
  }
  return null
}

function extractPlainText(node: TipTapNode | undefined): string {
  if (!node) return ''
  if (node.type === 'text' && typeof node.text === 'string') return node.text
  if (node.type === 'hardBreak') return '\n'
  if (Array.isArray(node.content)) {
    return node.content.map(extractPlainText).join(node.type === 'paragraph' ? '' : '\n')
  }
  return ''
}

function isSpeakerNoteBlock(node: TipTapNode): string | null {
  if (node.type === 'blockquote') {
    const text = extractPlainText(node).trim()
    const match = /^(?:\[!note\]\s*)?(?:nota|fala|speaker|apresentador)\s*:\s*([\s\S]+)$/i.exec(text)
    if (match) return match[1].trim()
  }
  return null
}

function renderInline(nodes?: TipTapNode[]): string {
  if (!Array.isArray(nodes)) return ''
  return nodes
    .map((node) => {
      if (node.type === 'hardBreak') return '<br />'
      if (node.type === 'inlineMath' && typeof node.attrs?.latex === 'string') {
        return `<span class="cathub-slide-math" data-latex="${escapeHtml(node.attrs.latex)}">${escapeHtml(node.attrs.latex)}</span>`
      }
      if (node.type !== 'text' || typeof node.text !== 'string') {
        return renderNode(node)
      }
      let out = escapeHtml(node.text)
      for (const mark of node.marks || []) {
        if (mark.type === 'bold' || mark.type === 'strong') out = `<strong>${out}</strong>`
        else if (mark.type === 'italic' || mark.type === 'em') out = `<em>${out}</em>`
        else if (mark.type === 'code') out = `<code>${out}</code>`
        else if (mark.type === 'strike') out = `<s>${out}</s>`
        else if (mark.type === 'underline') out = `<u>${out}</u>`
        else if (mark.type === 'highlight') out = `<mark>${out}</mark>`
        else if (mark.type === 'link') {
          const href = safeHref(mark.attrs?.href)
          if (href) {
            out = `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${out}</a>`
          }
        }
      }
      return out
    })
    .join('')
}

function renderNode(node: TipTapNode): string {
  switch (node.type) {
    case 'paragraph': {
      const inner = renderInline(node.content)
      return inner ? `<p>${inner}</p>` : ''
    }
    case 'heading': {
      const level = Math.max(1, Math.min(4, Number(node.attrs?.level) || 2))
      return `<h${level}>${renderInline(node.content)}</h${level}>`
    }
    case 'bulletList':
      return `<ul>${(node.content || []).map(renderNode).join('')}</ul>`
    case 'orderedList':
      return `<ol>${(node.content || []).map(renderNode).join('')}</ol>`
    case 'taskList':
      return `<ul class="cathub-slide-tasks">${(node.content || []).map(renderNode).join('')}</ul>`
    case 'listItem':
      return `<li>${(node.content || []).map(renderNode).join('')}</li>`
    case 'taskItem': {
      const checked = Boolean(node.attrs?.checked)
      return `<li class="${checked ? 'is-done' : ''}"><span class="task-box">${checked ? '☑' : '☐'}</span><div>${(node.content || []).map(renderNode).join('')}</div></li>`
    }
    case 'blockquote':
      return `<blockquote>${(node.content || []).map(renderNode).join('')}</blockquote>`
    case 'callout': {
      const kind = typeof node.attrs?.kind === 'string' ? escapeHtml(node.attrs.kind) : 'info'
      return `<div class="cathub-slide-callout is-${kind}">${(node.content || []).map(renderNode).join('')}</div>`
    }
    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' ? node.attrs.language.trim() : ''
      const code = extractPlainText(node)
      if (lang === 'mermaid') {
        return `<div class="cathub-slide-mermaid" data-mermaid="${escapeHtml(code)}"><pre><code>${escapeHtml(code)}</code></pre></div>`
      }
      const cls = lang ? ` class="language-${escapeHtml(lang)}"` : ''
      return `<pre><code${cls}>${escapeHtml(code)}</code></pre>`
    }
    case 'image': {
      const src = safeHref(node.attrs?.src)
      if (!src) return ''
      const alt = typeof node.attrs?.alt === 'string' ? escapeHtml(node.attrs.alt) : ''
      return `<figure class="cathub-slide-figure"><img src="${escapeHtml(src)}" alt="${alt}" />${alt ? `<figcaption>${alt}</figcaption>` : ''}</figure>`
    }
    case 'table':
      return `<div class="cathub-slide-table-wrap"><table>${(node.content || []).map(renderNode).join('')}</table></div>`
    case 'tableRow':
      return `<tr>${(node.content || []).map(renderNode).join('')}</tr>`
    case 'tableHeader':
      return `<th>${(node.content || []).map(renderNode).join('')}</th>`
    case 'tableCell':
      return `<td>${(node.content || []).map(renderNode).join('')}</td>`
    case 'details':
      return `<div class="cathub-slide-details">${(node.content || []).map(renderNode).join('')}</div>`
    case 'detailsSummary':
      return `<h4>${renderInline(node.content)}</h4>`
    case 'detailsContent':
      return `<div>${(node.content || []).map(renderNode).join('')}</div>`
    default:
      if (Array.isArray(node.content)) return node.content.map(renderNode).join('')
      return ''
  }
}

function buildCoverHtml(title: string, tags?: string[]): string {
  const cleanTags = (tags || []).filter((t) => t && t.trim())
  const tagsHtml = cleanTags.length
    ? `<div class="cathub-slide-tags">${cleanTags.map((t) => `<span>#${escapeHtml(t)}</span>`).join('')}</div>`
    : ''
  return `<div class="cathub-slide-cover"><h1>${escapeHtml(title || 'Apresentação')}</h1>${tagsHtml}</div>`
}

export function buildSlidesForNote(note: SourceNote, includeCover = true): SlideItem[] {
  const blocks = Array.isArray(note.content?.content) ? note.content.content : []
  const hasExplicitBreaks = blocks.some((b) => b.type === 'horizontalRule')
  const hasTopHeadings = blocks.some(
    (b) => b.type === 'heading' && ((Number(b.attrs?.level) || 2) <= 2)
  )

  const rawGroups: TipTapNode[][] = []
  let current: TipTapNode[] = []

  for (const block of blocks) {
    if (hasExplicitBreaks) {
      if (block.type === 'horizontalRule') {
        if (current.length > 0) {
          rawGroups.push(current)
          current = []
        }
        continue
      }
      current.push(block)
    } else if (hasTopHeadings) {
      const level = Number(block.attrs?.level) || 2
      if (block.type === 'heading' && level <= 2 && current.length > 0) {
        rawGroups.push(current)
        current = [block]
      } else {
        current.push(block)
      }
    } else {
      current.push(block)
    }
  }
  if (current.length > 0) rawGroups.push(current)

  const slides: SlideItem[] = []
  const firstStartsWithH1 =
    rawGroups.length > 0 &&
    rawGroups[0][0]?.type === 'heading' &&
    (Number(rawGroups[0][0]?.attrs?.level) || 2) === 1

  if (includeCover && (!firstStartsWithH1 || rawGroups.length === 0)) {
    slides.push({
      id: `${note.id}-cover`,
      html: buildCoverHtml(note.title, note.tags),
      speakerNotes: '',
      isCover: true
    })
  }

  rawGroups.forEach((group, idx) => {
    const htmlParts: string[] = []
    const notesParts: string[] = []
    for (const node of group) {
      const speaker = isSpeakerNoteBlock(node)
      if (speaker !== null) {
        notesParts.push(speaker)
        continue
      }
      const rendered = renderNode(node)
      if (rendered) htmlParts.push(rendered)
    }
    const html = htmlParts.join('\n').trim()
    if (!html && notesParts.length === 0) return
    slides.push({
      id: `${note.id}-${idx}`,
      html: html || buildCoverHtml(note.title, note.tags),
      speakerNotes: notesParts.join('\n\n')
    })
  })

  if (slides.length === 0) {
    slides.push({
      id: `${note.id}-empty`,
      html: buildCoverHtml(note.title, note.tags),
      speakerNotes: '',
      isCover: true
    })
  }
  return slides
}

/**
 * Builds a 2D Reveal.js deck from a root note and optional child notes (Trilium tree style).
 * - Without children: each slide in the root note becomes a horizontal column.
 * - With children: the root note slides come first, and each child note becomes its own
 *   horizontal column (with vertical sub-slides if the child note has multiple slides).
 */
export function buildPresentationDeck(root: SourceNote, children: SourceNote[] = []): SlideColumn[] {
  if (children.length === 0) {
    const slides = buildSlidesForNote(root, true)
    return slides.map((slide, idx) => ({
      sourceId: root.id,
      sourceTitle: idx === 0 ? root.title : `${root.title} (${idx + 1})`,
      slides: [slide]
    }))
  }

  const columns: SlideColumn[] = [
    {
      sourceId: root.id,
      sourceTitle: root.title,
      slides: buildSlidesForNote(root, true)
    }
  ]

  for (const child of children) {
    columns.push({
      sourceId: child.id,
      sourceTitle: child.title,
      slides: buildSlidesForNote(child, true)
    })
  }

  return columns
}

import { api, download, uploadImage } from '../../api'
import type { NoteDoc, Page } from '../../types'

export type DroppedNode =
  | { kind: 'file'; name: string; file: File }
  | { kind: 'folder'; name: string; children: DroppedNode[] }

export type ImportSummary = {
  importedFiles: number
  createdFolders: number
  errors: string[]
}

const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024

export async function uploadWorkspaceAsset(file: File): Promise<{ id: string; href: string }> {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(`${file.name}: limite de 20 MB por arquivo`)
  }
  const body = new FormData()
  body.append('file', file)
  const attachment = await api<{ id: string }>('/workspace/assets', {
    method: 'POST',
    body
  })
  return { id: attachment.id, href: `/api/workspace/assets/${attachment.id}` }
}

function paragraphNode(text: string): NoteDoc {
  return text ? { type: 'paragraph', content: [{ type: 'text', text }] } : { type: 'paragraph' }
}

/** Converts imported plain text or Markdown into structured Tiptap JSON nodes. */
export function textToNoteDoc(raw: string, isMarkdown: boolean): NoteDoc {
  const normalized = raw.replace(/\r\n?/g, '\n').slice(0, 250_000)
  if (!normalized.trim()) {
    return { type: 'doc', content: [{ type: 'paragraph' }] }
  }
  if (!isMarkdown) {
    const blocks = normalized.split(/\n{2,}/)
    const content: NoteDoc[] = blocks.map((block) => {
      const lines = block.split('\n')
      const inline: NoteDoc[] = []
      lines.forEach((line, index) => {
        if (line) inline.push({ type: 'text', text: line })
        if (index < lines.length - 1) inline.push({ type: 'hardBreak' })
      })
      return inline.length ? { type: 'paragraph', content: inline } : { type: 'paragraph' }
    })
    return { type: 'doc', content: content.slice(0, 4000) }
  }

  const lines = normalized.split('\n')
  const content: NoteDoc[] = []
  let i = 0

  while (i < lines.length && content.length < 4000) {
    const line = lines[i]

    // Fenced code block
    const fence = line.match(/^```([a-zA-Z0-9_+-]{0,30})\s*$/)
    if (fence) {
      const language = fence[1] || ''
      const codeLines: string[] = []
      i++
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      const codeText = codeLines.join('\n')
      content.push({
        type: 'codeBlock',
        ...(language ? { attrs: { language } } : {}),
        content: codeText ? [{ type: 'text', text: codeText }] : []
      })
      continue
    }

    // Blank line
    if (!line.trim()) {
      i++
      continue
    }

    // Horizontal rule
    if (/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(line)) {
      content.push({ type: 'horizontalRule' })
      i++
      continue
    }

    // Heading
    const heading = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/)
    if (heading) {
      content.push({
        type: 'heading',
        attrs: { level: heading[1].length },
        content: [{ type: 'text', text: heading[2] }]
      })
      i++
      continue
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      const quoteParagraphs: NoteDoc[] = []
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        const text = lines[i].replace(/^>\s?/, '')
        quoteParagraphs.push(paragraphNode(text))
        i++
      }
      content.push({ type: 'blockquote', content: quoteParagraphs })
      continue
    }

    // Task list
    if (/^\s*[-*]\s+\[([ xX])\]\s+/.test(line)) {
      const items: NoteDoc[] = []
      while (i < lines.length) {
        const match = lines[i].match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)$/)
        if (!match) break
        items.push({
          type: 'taskItem',
          attrs: { checked: match[1].toLowerCase() === 'x' },
          content: [paragraphNode(match[2])]
        })
        i++
      }
      content.push({ type: 'taskList', content: items })
      continue
    }

    // Bullet list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: NoteDoc[] = []
      while (i < lines.length) {
        const match = lines[i].match(/^\s*[-*+]\s+(.*)$/)
        if (!match) break
        items.push({ type: 'listItem', content: [paragraphNode(match[1])] })
        i++
      }
      content.push({ type: 'bulletList', content: items })
      continue
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: NoteDoc[] = []
      while (i < lines.length) {
        const match = lines[i].match(/^\s*\d+\.\s+(.*)$/)
        if (!match) break
        items.push({ type: 'listItem', content: [paragraphNode(match[1])] })
        i++
      }
      content.push({ type: 'orderedList', content: items })
      continue
    }

    // Regular paragraph (group consecutive plain lines)
    const paraLines: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^```/.test(lines[i]) &&
      !/^#{1,6}\s+/.test(lines[i]) &&
      !/^>\s?/.test(lines[i]) &&
      !/^\s*[-*+]\s+/.test(lines[i]) &&
      !/^\s*\d+\.\s+/.test(lines[i]) &&
      !/^\s*(?:---+|___+|\*\*\*+)\s*$/.test(lines[i])
    ) {
      paraLines.push(lines[i])
      i++
    }
    const inline: NoteDoc[] = []
    paraLines.forEach((textLine, index) => {
      inline.push({ type: 'text', text: textLine })
      if (index < paraLines.length - 1) inline.push({ type: 'hardBreak' })
    })
    content.push({ type: 'paragraph', content: inline })
  }

  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph' }] }
}

type WebkitEntry = {
  isFile: boolean
  isDirectory: boolean
  name: string
  file?: (success: (file: File) => void, error?: (err: unknown) => void) => void
  createReader?: () => {
    readEntries: (success: (entries: WebkitEntry[]) => void, error?: (err: unknown) => void) => void
  }
}

async function readEntry(entry: WebkitEntry, depth = 0): Promise<DroppedNode | null> {
  if (depth > 12) return null
  if (entry.isFile && entry.file) {
    const file = await new Promise<File>((resolve, reject) => entry.file!(resolve, reject))
    return { kind: 'file', name: file.name || entry.name, file }
  }
  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader()
    const entries: WebkitEntry[] = []
    while (true) {
      const batch = await new Promise<WebkitEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject)
      )
      if (!batch.length) break
      entries.push(...batch)
      if (entries.length >= 1000) break
    }
    const children: DroppedNode[] = []
    for (const child of entries) {
      const parsed = await readEntry(child, depth + 1)
      if (parsed) children.push(parsed)
    }
    return { kind: 'folder', name: entry.name || 'Pasta', children }
  }
  return null
}

/** Collects files and nested directories from a DragEvent DataTransfer. */
export async function collectDroppedTree(transfer: DataTransfer): Promise<DroppedNode[]> {
  const items = Array.from(transfer.items || [])
  const hasEntries = items.some(
    (item) => typeof (item as unknown as { webkitGetAsEntry?: () => unknown }).webkitGetAsEntry === 'function'
  )
  if (hasEntries) {
    const entries: WebkitEntry[] = []
    for (const item of items) {
      const raw = (
        item as unknown as { webkitGetAsEntry?: () => WebkitEntry | null }
      ).webkitGetAsEntry?.()
      if (raw) entries.push(raw)
    }
    if (entries.length) {
      const nodes: DroppedNode[] = []
      for (const entry of entries) {
        const parsed = await readEntry(entry)
        if (parsed) nodes.push(parsed)
      }
      if (nodes.length) return nodes
    }
  }
  return Array.from(transfer.files || []).map((file) => ({ kind: 'file', name: file.name, file }))
}

/** Builds a nested folder/file tree from <input type="file" webkitdirectory /> or flat files. */
export function collectInputTree(files: FileList | File[]): DroppedNode[] {
  const list = Array.from(files)
  const hasRelativePath = list.some(
    (file) => typeof (file as File & { webkitRelativePath?: string }).webkitRelativePath === 'string' &&
      (file as File & { webkitRelativePath?: string }).webkitRelativePath!.includes('/')
  )
  if (!hasRelativePath) {
    return list.map((file) => ({ kind: 'file', name: file.name, file }))
  }
  const rootChildren: DroppedNode[] = []
  const ensureFolder = (container: DroppedNode[], folderName: string) => {
    let existing = container.find(
      (node): node is Extract<DroppedNode, { kind: 'folder' }> =>
        node.kind === 'folder' && node.name === folderName
    )
    if (!existing) {
      existing = { kind: 'folder', name: folderName, children: [] }
      container.push(existing)
    }
    return existing.children
  }
  for (const file of list) {
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
    const segments = rel.split('/').filter(Boolean)
    if (segments.length <= 1) {
      rootChildren.push({ kind: 'file', name: file.name, file })
      continue
    }
    let cursor = rootChildren
    for (const segment of segments.slice(0, -1)) {
      cursor = ensureFolder(cursor, segment)
    }
    cursor.push({ kind: 'file', name: segments[segments.length - 1], file })
  }
  return rootChildren
}

function countFiles(nodes: DroppedNode[]): number {
  let total = 0
  for (const node of nodes) {
    if (node.kind === 'file') total++
    else total += countFiles(node.children)
  }
  return total
}

async function importSingleFile(file: File, parentId: string | null) {
  if (file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error(`${file.name}: limite de 20 MB por arquivo`)
  }
  let content: NoteDoc
  if (/\.(txt|md|markdown)$/i.test(file.name)) {
    const text = await file.text()
    content = textToNoteDoc(text, /\.(md|markdown)$/i.test(file.name))
  } else if (file.type.startsWith('image/')) {
    const src = await uploadImage(file)
    content = {
      type: 'doc',
      content: [{ type: 'image', attrs: { src, alt: file.name } }, { type: 'paragraph' }]
    }
  } else {
    const attachment = await uploadWorkspaceAsset(file)
    content = {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: file.name,
              marks: [{ type: 'link', attrs: { href: attachment.href } }]
            }
          ]
        }
      ]
    }
  }
  await api('/pages', {
    method: 'POST',
    body: JSON.stringify({
      title: file.name.replace(/\.(md|markdown|txt)$/i, '') || file.name,
      parentId,
      content
    })
  })
}

export async function uploadLibraryTree(
  nodes: DroppedNode[],
  targetParentId: string | null,
  onProgress?: (current: number, total: number, label: string) => void
): Promise<ImportSummary> {
  const totalFiles = countFiles(nodes)
  let processedFiles = 0
  let importedFiles = 0
  let createdFolders = 0
  const errors: string[] = []

  const walk = async (items: DroppedNode[], parentId: string | null) => {
    for (const node of items) {
      if (node.kind === 'folder') {
        try {
          onProgress?.(processedFiles, totalFiles, `Criando pasta ${node.name}…`)
          const created = await api<{ page: Page }>('/pages', {
            method: 'POST',
            body: JSON.stringify({ title: node.name.slice(0, 160) || 'Pasta', parentId })
          })
          await api('/workspace/library', {
            method: 'PATCH',
            body: JSON.stringify({ id: created.page.id, kind: 'folder', icon: 'folder' })
          })
          createdFolders++
          await walk(node.children, created.page.id)
        } catch (error) {
          errors.push(
            `${node.name}: ${error instanceof Error ? error.message : 'não foi possível criar pasta'}`
          )
        }
      } else {
        processedFiles++
        onProgress?.(processedFiles, totalFiles, `Importando ${processedFiles} de ${totalFiles}: ${node.name}`)
        try {
          await importSingleFile(node.file, parentId)
          importedFiles++
        } catch (error) {
          errors.push(
            error instanceof Error ? error.message : `${node.name}: falha ao importar`
          )
        }
      }
    }
  }

  await walk(nodes, targetParentId)
  return { importedFiles, createdFolders, errors }
}

/** Extracts single-attachment link if a page wraps a workspace asset file. */
export function extractSingleAssetLink(doc: NoteDoc | null | undefined): { href: string; name: string } | null {
  if (!doc || !Array.isArray(doc.content) || doc.content.length !== 1) return null
  const para = doc.content[0] as { type?: string; content?: Array<{ type?: string; text?: string; marks?: Array<{ type?: string; attrs?: { href?: string } }> }> }
  if (para?.type !== 'paragraph' || !Array.isArray(para.content) || para.content.length !== 1)
    return null
  const textNode = para.content[0]
  const linkMark = textNode?.marks?.find(
    (m) => m.type === 'link' && typeof m.attrs?.href === 'string' && m.attrs.href.startsWith('/api/workspace/assets/')
  )
  if (!linkMark?.attrs?.href) return null
  return { href: linkMark.attrs.href, name: textNode.text || 'anexo' }
}

export async function downloadLibraryItem(id: string, fallbackTitle: string) {
  const { page } = await api<{ page: Page }>(`/pages/${id}`)
  const asset = extractSingleAssetLink(page.content)
  if (asset) {
    await download(asset.href.slice(4), asset.name)
    return
  }
  const safeName = (page.title || fallbackTitle).replace(/[\\/*?:"<>|\r\n]+/g, '-').slice(0, 75) || 'nota'
  await download(`/pages/${id}/markdown`, `${safeName}.md`)
}

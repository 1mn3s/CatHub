import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  extractSingleAssetLink,
  parseInlineMarkdown,
  parseMarkdownFrontmatter,
  textToNoteDoc,
  uploadWorkspaceAsset
} from './fileImport.ts'
import { attachmentBadge, countDescendants } from './organization.ts'
import type { PageMeta } from '../../types.ts'

test('saved study notes retain canonical local evidence links and reject arbitrary local links', () => {
  const id = '11111111-1111-4111-8111-111111111111'
  const url = `/api/notebooks/${id}/sources/${id}/chunks/${id}?revision=1&start=0&end=100`
  const valid = parseInlineMarkdown(`[1](${url})`)
  assert.equal(valid[0].marks?.[0].attrs?.href, url)
  assert.equal(parseInlineMarkdown('[bad](/api/auth/logout)')[0].marks, undefined)
})

test('TXT e Markdown importam livros completos, incluindo o último bloco', () => {
  const paragraphs = Array.from({ length: 16000 }, (_, i) => `Parágrafo ${i}: ${'texto de OCR '.repeat(25)}`)
  paragraphs.push('FIM_INTEGRAL_DO_LIVRO')
  for (const markdown of [false, true]) {
    const doc = textToNoteDoc(paragraphs.join('\n\n'), markdown)
    assert.equal(doc.content?.length, paragraphs.length)
    const restored = doc.content!.map(block => block.content?.map(node => node.text || '').join('') || '')
    assert.deepEqual(restored, paragraphs)
  }
})

test('livros acima de 20 MB são enviados diretamente como arquivo, sem limite no navegador', async (t) => {
  const file = new File([new Uint8Array(21 * 1024 * 1024)], 'Livro antigo.pdf', { type: 'application/pdf' })
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
    assert.equal(url, '/api/workspace/assets')
    assert.equal(init?.method, 'POST')
    assert.equal(init?.body, file)
    const headers = new Headers(init?.headers)
    assert.equal(headers.get('content-type'), 'application/octet-stream')
    assert.equal(decodeURIComponent(headers.get('x-file-name')!), file.name)
    return Response.json({ id: 'large-book' }, { status: 201 })
  })
  assert.deepEqual(await uploadWorkspaceAsset(file), {
    id: 'large-book', href: '/api/workspace/assets/large-book'
  })
})

test('textToNoteDoc preserva parágrafos e quebras de linha em TXT', () => {
  const doc = textToNoteDoc('Linha 1\nLinha 2\n\nSegundo parágrafo', false)
  assert.equal(doc.type, 'doc')
  assert.equal((doc.content as unknown[]).length, 2)
  const first = (doc.content as Array<{ type: string; content: Array<{ type: string }> }>)[0]
  assert.equal(first.type, 'paragraph')
  assert.equal(first.content.some((node) => node.type === 'hardBreak'), true)
})

test('textToNoteDoc converte Markdown em títulos, listas, checklist, citação e código', () => {
  const md = [
    '# Título Principal',
    '',
    '> Uma citação importante',
    '',
    '- [x] Concluída',
    '- [ ] Pendente',
    '',
    '- Item A',
    '- Item B',
    '',
    '1. Primeiro',
    '2. Segundo',
    '',
    '```ts',
    'const x = 42',
    '```',
    '',
    '---'
  ].join('\n')
  const doc = textToNoteDoc(md, true)
  const types = (doc.content as Array<{ type: string }>).map((n) => n.type)
  assert.deepEqual(types, [
    'heading',
    'blockquote',
    'taskList',
    'bulletList',
    'orderedList',
    'codeBlock',
    'horizontalRule'
  ])
})

test('countDescendants, attachmentBadge e extractSingleAssetLink', () => {
  const make = (id: string, parentId: string | null, title: string): PageMeta => ({
    id,
    parentId,
    title,
    preview: '',
    tags: [],
    pinned: false,
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01'
  })
  const pages = [
    make('root', null, 'Pasta'),
    make('sub', 'root', 'Subpasta'),
    make('leaf', 'sub', 'Apostila.pdf'),
    make('other', null, 'Nota comum')
  ]
  assert.equal(countDescendants(['root'], pages), 2)
  assert.equal(countDescendants(['root', 'sub'], pages), 1)
  assert.equal(attachmentBadge(pages[2]), 'PDF')
  assert.equal(attachmentBadge(pages[3]), null)

  const linkDoc = {
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Apostila.pdf',
            marks: [{ type: 'link', attrs: { href: '/api/workspace/assets/abc-123' } }]
          }
        ]
      }
    ]
  }
  assert.deepEqual(extractSingleAssetLink(linkDoc), {
    href: '/api/workspace/assets/abc-123',
    name: 'Apostila.pdf'
  })
})

test('parseMarkdownFrontmatter, parseInlineMarkdown, tabelas e callouts em Markdown', () => {
  const md = [
    '---',
    'title: Resumo de Grafos',
    'tags: [algoritmos, grafos]',
    '---',
    '',
    'Texto com **negrito**, *itálico*, `código`, ==destaque==, $O(V+E)$ e [Docs](https://example.com).',
    '',
    '> [!TIP]',
    '> Use fila de prioridade.',
    '',
    '| Algoritmo | Complexidade |',
    '| --- | --- |',
    '| BFS | $O(V+E)$ |'
  ].join('\n')

  const fm = parseMarkdownFrontmatter(md)
  assert.equal(fm.title, 'Resumo de Grafos')
  assert.deepEqual(fm.tags, ['algoritmos', 'grafos'])

  const doc = textToNoteDoc(md, true)
  const nodes = doc.content as Array<{ type: string; attrs?: Record<string, unknown> }>
  assert.deepEqual(
    nodes.map((n) => n.type),
    ['paragraph', 'callout', 'table']
  )
  assert.equal(nodes[1].attrs?.variant, 'tip')

  const inlineNodes = parseInlineMarkdown('Veja **bold** e `code`')
  assert.equal(
    inlineNodes.some((n) => (n as { marks?: Array<{ type: string }> }).marks?.[0]?.type === 'bold'),
    true
  )
  assert.equal(
    inlineNodes.some((n) => (n as { marks?: Array<{ type: string }> }).marks?.[0]?.type === 'code'),
    true
  )
})

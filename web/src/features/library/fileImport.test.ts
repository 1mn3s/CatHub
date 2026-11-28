import { test } from 'node:test'
import assert from 'node:assert/strict'
import { extractSingleAssetLink, textToNoteDoc } from './fileImport.ts'
import { attachmentBadge, countDescendants } from './organization.ts'
import type { PageMeta } from '../../types.ts'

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

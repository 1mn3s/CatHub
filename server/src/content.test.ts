import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanTags, normalizeDoc, plainText, toMarkdown } from './content.js'
test('sanitiza HTML perigoso e conteúdo desconhecido', () => {
  assert.throws(() => normalizeDoc({ type: 'doc', content: [{ type: 'script' }] }))
  const d = normalizeDoc({
    type: 'doc',
    content: [
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Ok',
            marks: [{ type: 'link', attrs: { href: 'javascript:alert(1)' } }]
          }
        ]
      }
    ]
  })
  assert.equal(JSON.stringify(d).includes('javascript:'), false)
})
test('markdown e busca funcionam', () => {
  const d = normalizeDoc({
    type: 'doc',
    content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Redes' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'VLAN 10' }] }
    ]
  })
  assert.match(toMarkdown(d), /## Redes/)
  assert.match(plainText(d), /VLAN 10/)
})
test('tags ficam únicas e limitadas', () =>
  assert.deepEqual(cleanTags(['Linux', 'Linux', ' ', 3, 'Docker']), ['Linux', 'Docker']))

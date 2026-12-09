import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanTags, normalizeDoc, plainText, toMarkdown } from './content.js'

test('legendas e texto alternativo de imagens permanecem pesquisáveis e na exportação', () => {
  const image = { type: 'image', attrs: {
    src: '/api/uploads/12345678-1234-1234-1234-123456789abc', alt: 'Microscópio', caption: 'Estrutura celular',
    align: 'inline', frame: 'shadow', widthPct: 50
  } }
  const doc = normalizeDoc({ type: 'doc', content: [image] })
  assert.ok(plainText(doc).includes('Microscópio'))
  assert.ok(plainText(doc).includes('Estrutura celular'))
  assert.ok(toMarkdown(doc).includes('Estrutura celular'))
  assert.deepEqual(doc.content?.[0].attrs, image.attrs)
})

test('livros completos preservam trechos longos e todos os blocos sem cortar o texto pesquisável', () => {
  const longText = 'Texto integral de OCR. '.repeat(60000) + 'ULTIMA_PALAVRA_DO_LIVRO'
  const single = normalizeDoc({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: longText }] }] })
  assert.equal(plainText(single), longText)
  const blocks = Array.from({ length: 32000 }, (_, i) => ({
    type: 'paragraph', content: [{ type: 'text', text: `Versículo ${i}: ${'palavra '.repeat(25)}` }]
  }))
  const book = normalizeDoc({ type: 'doc', content: blocks })
  assert.equal(book.content?.length, blocks.length)
  assert.equal(plainText(book), blocks.map(block => block.content[0].text).join(' '))
})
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

test('blocos do workspace preservam conteúdo e exportam sem descartar estrutura', () => {
  const paragraph = { type: 'paragraph', content: [{ type: 'text', text: 'Célula | segura' }] }
  const table = {
    type: 'table',
    content: [
      {
        type: 'tableRow',
        content: [
          {
            type: 'tableHeader',
            attrs: { colspan: 1, rowspan: 1, colwidth: [240] },
            content: [paragraph]
          }
        ]
      }
    ]
  }
  const doc = normalizeDoc({
    type: 'doc',
    content: [
      table,
      {
        type: 'details',
        attrs: { open: true },
        content: [
          { type: 'detailsSummary', content: [{ type: 'text', text: 'Resumo' }] },
          { type: 'detailsContent', content: [paragraph] }
        ]
      },
      {
        type: 'columns',
        content: [
          { type: 'column', content: [paragraph] },
          { type: 'column', content: [paragraph] }
        ]
      },
      {
        type: 'codeBlock',
        attrs: { language: 'latex' },
        content: [{ type: 'text', text: 'E=mc^2' }]
      }
    ]
  })
  assert.deepEqual(normalizeDoc(JSON.parse(JSON.stringify(doc))), doc)
  assert.match(toMarkdown(doc), /Célula \\\| segura/)
  assert.match(toMarkdown(doc), /cathub-layout/)
  assert.match(toMarkdown(doc), /```latex\nE=mc\^2/)
  assert.equal(doc.content?.[1].attrs?.open, true)
  assert.deepEqual(doc.content?.[0].content?.[0].content?.[0].attrs?.colwidth, [240])
})

test('novos atributos são limitados; links internos não liberam protocolos arbitrários', () => {
  const doc = normalizeDoc({
    type: 'doc',
    content: [
      {
        type: 'image',
        attrs: {
          src: '/api/uploads/00000000-0000-0000-0000-000000000001',
          width: 640,
          height: 480,
          onerror: 'alert(1)'
        }
      },
      {
        type: 'tableCell',
        attrs: { colspan: -1, rowspan: 999999, colwidth: ['100px'], style: 'position:fixed' }
      },
      {
        type: 'paragraph',
        content: [
          {
            type: 'text',
            text: 'Interno',
            marks: [{ type: 'link', attrs: { href: '#document=existing-note' } }]
          },
          {
            type: 'text',
            text: 'Recusado',
            marks: [{ type: 'link', attrs: { href: '#document=../../etc/passwd' } }]
          }
        ]
      }
    ]
  })
  assert.equal(doc.content?.[0].attrs?.width, 640)
  assert.equal(doc.content?.[1].attrs, undefined)
  assert.equal(doc.content?.[2].content?.[0].marks?.[0].attrs?.href, '#document=existing-note')
  assert.equal(doc.content?.[2].content?.[1].marks?.[0].attrs, undefined)
  assert.doesNotMatch(JSON.stringify(doc), /onerror|position:fixed|etc\/passwd/)
})

test('callout, inlineMath e highlight são sanitizados e exportados corretamente', () => {
  const doc = normalizeDoc({
    type: 'doc',
    content: [
      {
        type: 'callout',
        attrs: { variant: 'tip', malicious: 'x' },
        content: [
          {
            type: 'paragraph',
            content: [
              { type: 'text', text: 'Fórmula: ' },
              { type: 'inlineMath', attrs: { formula: 'E = mc^2' } },
              { type: 'text', text: ' ' },
              {
                type: 'text',
                text: 'destaque',
                marks: [{ type: 'highlight', attrs: { color: 'yellow' } }]
              }
            ]
          }
        ]
      }
    ]
  })
  assert.equal(doc.content?.[0].attrs?.variant, 'tip')
  assert.equal(doc.content?.[0].attrs?.malicious, undefined)
  assert.match(plainText(doc), /E = mc\^2/)
  const md = toMarkdown(doc)
  assert.match(md, /> \[!TIP\]/)
  assert.match(md, /\$E = mc\^2\$/)
  assert.match(md, /==destaque==/)
})

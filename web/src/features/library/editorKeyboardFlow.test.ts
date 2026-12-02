import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  findLeadingUnindentLength,
  indentCodeLines,
  looksLikeMarkdown,
  normalizeSearchText,
  unindentCodeLines
} from './editorKeyboardFlow'

test('indentCodeLines insere dois espaços na posição do cursor colapsado', () => {
  const res = indentCodeLines('const x = 1', 6, 6)
  assert.equal(res.text, 'const   x = 1')
  assert.equal(res.selStart, 8)
  assert.equal(res.selEnd, 8)
})

test('indentCodeLines indenta todas as linhas selecionadas em bloco de código', () => {
  const src = 'line1\nline2\nline3'
  const res = indentCodeLines(src, 0, src.length)
  assert.equal(res.text, '  line1\n  line2\n  line3')
  assert.equal(res.selStart, 2)
  assert.equal(res.selEnd, src.length + 6)
})

test('unindentCodeLines remove até dois espaços ou um tab das linhas selecionadas', () => {
  const src = '  line1\n\tline2\n line3'
  const res = unindentCodeLines(src, 2, src.length)
  assert.equal(res.changed, true)
  assert.equal(res.text, 'line1\nline2\nline3')
  assert.equal(res.selStart, 0)
  assert.equal(res.selEnd, res.text.length)
})

test('unindentCodeLines retorna changed=false quando não há recuo', () => {
  const res = unindentCodeLines('abc\ndef', 1, 5)
  assert.equal(res.changed, false)
  assert.equal(res.text, 'abc\ndef')
})

test('findLeadingUnindentLength reconhece tab ou até 4 espaços', () => {
  assert.equal(findLeadingUnindentLength('\tTexto'), 1)
  assert.equal(findLeadingUnindentLength('    Texto'), 4)
  assert.equal(findLeadingUnindentLength('  Texto'), 2)
  assert.equal(findLeadingUnindentLength('      Texto'), 4)
  assert.equal(findLeadingUnindentLength('Texto'), 0)
})

test('normalizeSearchText remove acentos e padroniza caixa', () => {
  assert.equal(normalizeSearchText('Código'), 'codigo')
  assert.equal(normalizeSearchText('  Definição / Atenção  '), 'definicao / atencao')
})

test('looksLikeMarkdown detecta Markdown real e ignora texto simples ou URL pura', () => {
  assert.equal(looksLikeMarkdown('Texto normal de um parágrafo qualquer.'), false)
  assert.equal(looksLikeMarkdown('https://example.com/docs/intro'), false)
  assert.equal(looksLikeMarkdown('## Título da seção\nParágrafo'), true)
  assert.equal(looksLikeMarkdown('- Item 1\n- Item 2'), true)
  assert.equal(looksLikeMarkdown('- [ ] Estudar redes'), true)
  assert.equal(looksLikeMarkdown('Texto com **negrito** inline'), true)
  assert.equal(looksLikeMarkdown('Veja [documentação](https://example.com)'), true)
  assert.equal(looksLikeMarkdown('```js\nconst x = 1\n```'), true)
  assert.equal(looksLikeMarkdown('> [!TIP]\n> Dica útil'), true)
})

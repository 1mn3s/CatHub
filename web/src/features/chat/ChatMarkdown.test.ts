import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  formatMathExpression,
  isSafeHref,
  parseInlineTokens,
  parseMarkdownBlocks
} from './ChatMarkdown'

test('ChatMarkdown parses code blocks, math blocks, headings, lists and tables accurately', () => {
  const sample = [
    '# Resumo de Cálculo',
    '',
    'A fórmula de Bhaskara e energia $E = mc^2$ são clássicas.',
    '',
    '$$',
    '\\int_0^1 x^2 dx = \\frac{1}{3}',
    '$$',
    '',
    '```typescript',
    'const soma = (a: number, b: number) => a + b;',
    '```',
    '',
    '- Primeiro item',
    '- Segundo item',
    '',
    '| Conceito | Valor |',
    '| --- | --- |',
    '| Pi | 3,14 |'
  ].join('\n')

  const blocks = parseMarkdownBlocks(sample)
  assert.equal(blocks[0]?.type, 'heading')
  assert.equal(blocks[1]?.type, 'paragraph')
  assert.equal(blocks[2]?.type, 'math')
  if (blocks[2]?.type === 'math') {
    assert.equal(blocks[2].expression, '\\int_0^1 x^2 dx = \\frac{1}{3}')
    assert.equal(formatMathExpression(blocks[2].expression), '∫_0^1 x^2 dx = (1)/(3)')
  }
  assert.equal(blocks[3]?.type, 'code')
  if (blocks[3]?.type === 'code') {
    assert.equal(blocks[3].language, 'typescript')
    assert.match(blocks[3].code, /const soma/)
  }
  assert.equal(blocks[4]?.type, 'ul')
  assert.equal(blocks[5]?.type, 'table')
})

test('ChatMarkdown sanitizes unsafe links and treats raw HTML as plain text tokens', () => {
  assert.equal(isSafeHref('https://ollama.com/library/qwen3'), true)
  assert.equal(isSafeHref('mailto:estudo@example.com'), true)
  assert.equal(isSafeHref('javascript:alert(1)'), false)
  assert.equal(isSafeHref('data:text/html,<script>alert(1)</script>'), false)

  const tokens = parseInlineTokens(
    'Veja [seguro](https://example.com) e [malicioso](javascript:alert(1)) e <script>alert(1)</script> e $a^2 + b^2 = c^2$'
  )
  assert.equal(
    tokens.some((t) => t.type === 'link' && t.href === 'https://example.com'),
    true
  )
  assert.equal(
    tokens.some((t) => t.type === 'link' && t.href.startsWith('javascript:')),
    false
  )
  assert.equal(
    tokens.some((t) => t.type === 'math' && t.value === 'a^2 + b^2 = c^2'),
    true
  )
})

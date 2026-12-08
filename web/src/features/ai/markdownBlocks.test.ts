import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runInNewContext } from 'node:vm'
import { parseBlocks } from './markdownBlocks'

test('comparison tables preserve columns, evidence links and escaped pipes', () => {
  const blocks = parseBlocks('Introdução\n| Aspecto | Fonte A | Fonte B |\n| --- | :---: | ---: |\n| Tema | Sim \\| parcial | [1](/api/notebooks/ref) |')
  assert.equal(blocks[1].type, 'table')
  assert.deepEqual(blocks[1], { type: 'table', headers: ['Aspecto', 'Fonte A', 'Fonte B'], rows: [['Tema', 'Sim | parcial', '[1](/api/notebooks/ref)']] })
})

test('model code fences accept metadata, long delimiters and unfinished streaming output', () => {
  assert.deepEqual(parseBlocks('```typescript title=example\nconst x = 1\n```'), [
    { type: 'code', language: 'typescript', code: 'const x = 1' }
  ])
  assert.deepEqual(parseBlocks('````md\n```ts\nvalue\n```\n````'), [
    { type: 'code', language: 'md', code: '```ts\nvalue\n```' }
  ])
  assert.deepEqual(parseBlocks('  ~~~c++ file=main.cpp\nint main() {}\n  ~~~'), [
    { type: 'code', language: 'c++', code: 'int main() {}' }
  ])
  assert.deepEqual(parseBlocks('```json\n{"partial":'), [
    { type: 'code', language: 'json', code: '{"partial":' }
  ])
})

test('every prefix of irregular model Markdown terminates without freezing the UI', () => {
  // VM timeout can stop a synchronous infinite loop; a normal test timeout cannot.
  const parse = `(${parseBlocks.toString()})(input)`
  for (const markdown of [
    '```typescript title=example\nconst x = 1\n```',
    '`````\n```\n~~~~\n`````',
    '```c#\ntext\n```\n\n#### Header\n---\n> quote\n- list\n1. item',
    '```a.b:info\ncode\n``` trailing text\nparagraph',
    '  ~~~python extra\nprint(1)\n  ~~~'
  ]) {
    for (let end = 0; end <= markdown.length; end++) {
      const blocks = runInNewContext(parse, { input: markdown.slice(0, end) }, { timeout: 100 })
      assert.ok(Array.isArray(blocks))
    }
  }
})

test('long research output preserves content and existing Markdown structure', () => {
  const text = '## Pesquisa\n\n' + 'Texto longo com **ênfase**.\n'.repeat(800)
  const blocks = parseBlocks(text)
  assert.equal(blocks[0].type, 'heading')
  assert.equal(blocks[1].type, 'paragraph')
  if (blocks[1].type === 'paragraph') assert.equal(blocks[1].lines.length, 800)
})

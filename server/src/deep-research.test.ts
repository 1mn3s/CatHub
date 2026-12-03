import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildDeepResearchQueries,
  extractReadableTextFromHtml,
  fetchReadablePageExcerpt
} from './modules/ai/deep-research.js'
import { buildProviderMessages } from './modules/ai/openai-compat.js'
import { chatInput } from './modules/ai/validation.js'

test('Deep Research generates multi-angle queries and extracts clean article text safely', async () => {
  const queries = buildDeepResearchQueries('Como funciona a replicação WAL no SQLite vs Postgres?')
  assert.ok(queries.length >= 2 && queries.length <= 3)
  assert.ok(queries.some((q) => /comparativo/i.test(q)))

  const html = `<!doctype html><html><head><script>evil()</script><style>body{}</style></head>
    <body>
      <nav>Menu Home Sobre</nav>
      <main>
        <h1>Arquitetura WAL no SQLite</h1>
        <p>O Write-Ahead Logging permite leituras simultâneas enquanto uma transação escreve no arquivo WAL separado.</p>
        <p>Checkpoints periódicos consolidam páginas modificadas no banco principal com segurança ACID.</p>
      </main>
      <footer>Copyright 2026</footer>
    </body></html>`
  const extracted = extractReadableTextFromHtml(html, 1000)
  assert.ok(extracted.includes('Write-Ahead Logging'))
  assert.ok(extracted.includes('Checkpoints periódicos'))
  assert.equal(extracted.includes('evil()'), false)
  assert.equal(extracted.includes('Menu Home'), false)

  // SSRF guard blocks localhost & private IPs before hitting fetch
  let fetchCalled = false
  const blocked = await fetchReadablePageExcerpt(
    'http://127.0.0.1:8787/api/pages',
    new AbortController().signal,
    async () => {
      fetchCalled = true
      return new Response('should not run')
    }
  )
  assert.equal(blocked, null)
  assert.equal(fetchCalled, false)

  // Valid public page returns readable excerpt
  const excerpt = await fetchReadablePageExcerpt(
    'https://example.org/sqlite-wal',
    new AbortController().signal,
    async () =>
      new Response(html, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' }
      })
  )
  assert.ok(excerpt && excerpt.includes('Write-Ahead Logging'))
})

test('chatInput accepts deepResearch and buildProviderMessages injects Deep Research synthesis prompt', () => {
  const parsed = chatInput({
    requestId: '11111111-1111-4111-8111-111111111111',
    messages: [{ role: 'user', content: 'Explique computação quântica com exemplos.' }],
    deepResearch: true
  })
  assert.equal(parsed.deepResearch, true)

  const msgs = buildProviderMessages(parsed, {
    profile: {
      promptMode: 'standard',
      keepAlive: '5m',
      temperature: 0.4,
      topP: 0.9,
      repeatPenalty: 1.15,
      numCtx: 8192,
      numPredict: 4096,
      think: false,
      systemPrompt: ''
    },
    sources: [
      {
        id: 'web-dr-1',
        title: 'Quantum Computing Overview',
        snippet: 'Qubits exploit superposition and entanglement.',
        origin: 'web',
        url: 'https://example.org/quantum'
      }
    ]
  })
  assert.equal(msgs[0].role, 'system')
  assert.match(msgs[0].content, /PESQUISA PROFUNDA/)
  assert.match(msgs[0].content, /não há um formato obrigatório/)
})

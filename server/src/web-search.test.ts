import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { parseDuckDuckGoHtml, sanitizeExternalUrl, searchWebForAi } from './modules/ai/web-search.js'
import { buildProviderMessages } from './modules/ai/openai-compat.js'
import { defaultModelProfile } from './modules/ai/types.js'

test('sanitizeExternalUrl unwraps DuckDuckGo redirects and blocks unsafe schemes', () => {
  assert.equal(
    sanitizeExternalUrl('//duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2Fdocs'),
    'https://example.com/docs'
  )
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null)
  assert.equal(sanitizeExternalUrl('file:///etc/passwd'), null)
  assert.equal(sanitizeExternalUrl('https://pt.wikipedia.org/wiki/SQLite'), 'https://pt.wikipedia.org/wiki/SQLite')
})

test('parseDuckDuckGoHtml extracts clean titles, URLs and snippets', () => {
  const html = `
    <div class="result">
      <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnodejs.org%2Fen">Node.js &amp; Runtime</a>
      <a class="result__snippet">JavaScript runtime built on V8.</a>
    </div>
    <div class="result">
      <a class="result__a" href="https://sqlite.org/fts5.html">SQLite FTS5 Extension</a>
      <div class="result__snippet">Full-text search extension for SQLite.</div>
    </div>
  `
  const results = parseDuckDuckGoHtml(html, 5)
  assert.equal(results.length, 2)
  assert.equal(results[0].title, 'Node.js & Runtime')
  assert.equal(results[0].url, 'https://nodejs.org/en')
  assert.equal(results[0].origin, 'web')
  assert.match(results[0].snippet, /V8/)
  assert.equal(results[1].url, 'https://sqlite.org/fts5.html')
})

test('searchWebForAi supports SearXNG JSON, DDG HTML and Wikipedia fallback without live internet', async () => {
  const mockServer = createServer((req, res) => {
    if (req.url?.startsWith('/search?')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          results: [
            {
              title: 'Documentação React 19',
              url: 'https://react.dev/blog/react-19',
              content: 'Novos recursos do React 19.'
            }
          ]
        })
      )
      return
    }
    if (req.url?.startsWith('/ddg')) {
      res.writeHead(200, { 'content-type': 'text/html' })
      res.end('<html><body>no results</body></html>')
      return
    }
    if (req.url?.startsWith('/wiki')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          query: {
            search: [
              {
                title: 'Fotossíntese',
                snippet: '<span class="searchmatch">Fotossíntese</span> é o processo biológico.'
              }
            ]
          }
        })
      )
      return
    }
    res.writeHead(404)
    res.end()
  })

  await new Promise<void>((r) => mockServer.listen(0, '127.0.0.1', () => r()))
  const addr = mockServer.address() as { port: number }
  const base = `http://127.0.0.1:${addr.port}`

  try {
    const controller = new AbortController()
    // 1. SearXNG provider
    const searxResults = await searchWebForAi('React 19', controller.signal, { searxngUrl: base })
    assert.equal(searxResults.length, 1)
    assert.equal(searxResults[0].url, 'https://react.dev/blog/react-19')
    assert.equal(searxResults[0].origin, 'web')

    // 2. DDG empty -> automatic Wikipedia fallback
    const fallbackResults = await searchWebForAi('Fotossíntese', controller.signal, {
      ddgEndpoint: `${base}/ddg`,
      wikiEndpoint: `${base}/wiki`
    })
    assert.equal(fallbackResults.length, 1)
    assert.match(fallbackResults[0].title, /Fotossíntese/)
    assert.match(fallbackResults[0].snippet, /processo biológico/)

    // 3. Prompt builder injects untrusted_web_sources cleanly
    const msgs = buildProviderMessages(
      {
        requestId: '00000000-0000-0000-0000-000000000001',
        action: 'chat',
        messages: [{ role: 'user', content: 'Explique o React 19' }],
        selection: '',
        language: 'português',
        useWebSearch: true
      },
      { profile: defaultModelProfile(), sources: searxResults }
    )
    assert.ok(msgs.some((m) => m.role === 'user' && m.content.includes('untrusted_web_sources')))
    assert.ok(msgs.some((m) => m.role === 'system' && m.content.includes('pesquisa na internet')))
  } finally {
    await new Promise<void>((r) => mockServer.close(() => r()))
  }
})

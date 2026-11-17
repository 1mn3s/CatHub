import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allowedOrigin } from './http/origin.js'

test('origens locais equivalentes no desenvolvimento; produção e origens externas permanecem restritas', () => {
  const check = (origin: string, development = true, configured = 'http://localhost:5173') =>
    allowedOrigin(origin, configured, 'http://127.0.0.1:8787', development, 8787)
  for (const origin of [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://[::1]:5173',
    'http://localhost:8787',
    'http://127.0.0.1:8787'
  ])
    assert.equal(check(origin), true)
  for (const origin of [
    'https://localhost:5173',
    'http://localhost:9999',
    'http://localhost.evil:5173',
    'http://192.168.1.1:5173',
    'http://user@localhost:5173',
    'null'
  ])
    assert.equal(check(origin), false)
  assert.equal(check('http://localhost:5173', false), true)
  assert.equal(check('http://127.0.0.1:5173', false), false)
  assert.equal(check('http://localhost:8787', false), false)
  assert.equal(check('http://localhost:5173', true, 'https://example.com'), false)
  assert.equal(check('https://example.com', false, 'https://example.com'), true)
})

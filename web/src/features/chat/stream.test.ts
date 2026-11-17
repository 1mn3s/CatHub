import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readChatEvents } from './stream'

test('chat stream preserves split UTF-8, records and final unterminated line', async () => {
  const encoded = new TextEncoder().encode('{"type":"token","text":"Olá 🐱"}\n{"type":"error","code":"TIMEOUT","error":"Timeout"}')
  const response = new Response(new ReadableStream({ start(controller) {
    for (const byte of encoded) controller.enqueue(Uint8Array.of(byte))
    controller.close()
  } }))
  const events = []
  for await (const event of readChatEvents(response)) events.push(event)
  assert.deepEqual(events, [{ type: 'token', text: 'Olá 🐱' }, { type: 'error', code: 'TIMEOUT', error: 'Timeout' }])
})
test('chat stream rejects invalid tokens/protocol and excessive responses', async () => {
  for (const text of ['invalid\n', '{"type":"token","text":1}\n', '{"type":"other"}\n',
    JSON.stringify({ type: 'token', text: 'x'.repeat(16001) }) + '\n', 'x'.repeat(64001)]) {
    await assert.rejects(async () => { for await (const _ of readChatEvents(new Response(text))) { /* drain */ } })
  }
})

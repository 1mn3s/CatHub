import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planContext } from './contextBudget'

test('resposta longa não impede a próxima pergunta e omissão é informada', () => {
  const result = planContext(
    [
      { role: 'user', content: 'Pergunta anterior' },
      { role: 'assistant', content: 'a'.repeat(15000) }
    ],
    'Nova pergunta'
  )
  assert.deepEqual(result.messages, [{ role: 'user', content: 'Nova pergunta' }])
  assert.equal(result.omitted, 2)
  assert.ok(result.notice)
})
test('contexto respeita limites sem cortar seleção ou incluir mensagem sem seu contexto', () => {
  const history = Array.from({ length: 20 }, (_, i) => ({
    role: (i % 2 ? 'assistant' : 'user') as 'user' | 'assistant',
    content: 'a'.repeat(2000)
  }))
  const result = planContext(history, 'b'.repeat(4000), 'c'.repeat(6000))
  assert.ok(result.size <= 12000)
  assert.ok(result.messages.length <= 12)
  assert.equal(result.messages[0].role, 'user')
  assert.equal(result.messages.at(-1)?.content, 'b'.repeat(4000))
  assert.throws(() => planContext([], 'd'.repeat(4001)))
  assert.throws(() => planContext([], 'a', 'd'.repeat(6001)))
})

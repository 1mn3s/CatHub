import type { ChatStreamEvent } from './types'

/** HTTP chunks can split UTF-8 characters and NDJSON records. No UI state lives here. */
export async function* readChatEvents(response: Response): AsyncGenerator<ChatStreamEvent> {
  if (!response.body) throw new Error('Servidor sem suporte a streaming.')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = '', received = 0, responseChars = 0
  try {
    while (true) {
      const chunk = await reader.read()
      received += chunk.value?.byteLength ?? 0
      if (received > 512000) throw new Error('Resposta excede o limite de transporte.')
      buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() || ''
      if (chunk.done && buffer.trim()) { lines.push(buffer); buffer = '' }
      if (buffer.length > 64000) throw new Error('Bloco de streaming excessivo.')
      for (const line of lines) {
        if (!line.trim()) continue
        const event = JSON.parse(line) as ChatStreamEvent
        if (!event || typeof event !== 'object' || !['start', 'token', 'done', 'error'].includes(event.type))
          throw new Error('Evento de streaming inválido.')
        if (event.type === 'token') {
          if (typeof event.text !== 'string') throw new Error('Token inválido.')
          responseChars += event.text.length
          if (responseChars > 16000) throw new Error('Resposta excessiva.')
        }
        yield event
      }
      if (chunk.done) break
    }
  } finally {
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}

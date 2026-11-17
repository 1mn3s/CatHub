export type ChatMessage = { role: 'user' | 'assistant'; content: string }

/** Preserve whole messages, disclose omitted history, never truncate the selected text. */
export function planContext(history: ChatMessage[], prompt: string, selection = '') {
  if (prompt.length > 4000) throw new Error('A mensagem deve ter até 4 mil caracteres.')
  if (selection.length > 6000) throw new Error('A seleção deve ter até 6 mil caracteres.')
  const messages: ChatMessage[] = [{ role: 'user', content: prompt }]
  let size = prompt.length + selection.length
  for (const message of [...history].reverse()) {
    if (
      messages.length === 12 ||
      message.content.length > 4000 ||
      size + message.content.length > 12000
    )
      break
    messages.unshift(message)
    size += message.content.length
  }
  while (messages[0]?.role === 'assistant') {
    size -= messages.shift()!.content.length
  }
  const omitted = history.length - (messages.length - 1)
  return {
    messages,
    size,
    omitted,
    notice: omitted
      ? `Serão enviadas ${messages.length - 1} mensagens anteriores. ${omitted} mensagens mais antigas ficam fora do contexto por limite de tamanho.`
      : ''
  }
}

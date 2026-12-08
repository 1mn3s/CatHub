import type { NotebookCitation } from '../ai/types.js'

/** Only server-issued references become links; model-written destinations are never trusted. */
export function verifyCitationMarkers(text: string, references: Map<string, NotebookCitation>) {
  const used = new Map<string, NotebookCitation>()
  let invalid = 0
  const marker = (id: string) => {
    const reference = references.get(id)
    if (!reference) { invalid++; return '[referência inválida]' }
    used.set(id, reference)
    return `[[${id}]]`
  }
  // Also validate destinations if the model returns Markdown instead of the requested markers.
  const byUrl = new Map([...references.values()].map(ref => [ref.url, ref]))
  let normalized = text.replace(/\[([^\]\n]*)\]\(([^\s)]*\/api\/notebooks\/[^\s)]*)\)/g, (_all, _label: string, url: string) => {
    const reference = byUrl.get(url)
    if (!reference) { invalid++; return '[referência inválida]' }
    return `[[${reference.id}]]`
  })
  normalized = normalized.replace(/\[\[([^\]\n]{1,160})\]\]/g, (_all, id: string) => marker(id))
  const numbers = new Map([...used.keys()].map((id, index) => [id, index + 1]))
  normalized = normalized.replace(/\[\[([^\]\n]+)\]\]/g, (_all, id: string) => `[${numbers.get(id)}](${used.get(id)!.url})`)
  const warnings: string[] = []
  if (invalid) warnings.push(`${invalid} referência(s) inválida(s) foi(ram) removida(s); essas afirmações precisam de conferência.`)
  if (!used.size) warnings.push('O modelo não forneceu referências verificáveis para as afirmações desta resposta. Confira os trechos consultados antes de usar o conteúdo.')
  return { text: normalized, used: [...used.values()], warnings }
}

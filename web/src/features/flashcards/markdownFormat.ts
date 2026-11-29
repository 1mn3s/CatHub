export type ParsedFlashcard = {
  deck: string
  cardType: 'basic' | 'cloze'
  front: string
  back: string
}

export type ParseFlashcardsResult = {
  cards: ParsedFlashcard[]
  decks: string[]
  warnings: string[]
}

export const STANDARD_FLASHCARDS_TEMPLATE = `# Redes de Computadores

Q: Qual camada do modelo OSI é responsável pelo roteamento IP?
A: Camada 3 (Rede).

Q: Qual a principal diferença entre TCP e UDP?
A: TCP é orientado a conexão e garante entrega ordenada; UDP não estabelece conexão e prioriza velocidade.

O protocolo {{c1::OSPF}} usa o algoritmo de {{c2::Dijkstra}} para calcular o menor caminho.
Nota: Protocolo de roteamento do tipo link-state.

# Estruturas de Dados

Busca binária :: O(log n) em vetores ordenados.

## Quando usar tabela hash?
Quando precisamos de inserção e busca em tempo médio O(1) por chave.
`

const CLOZE_RE = /\{\{c\d+::[^}]+\}\}/

function convertHighlightsToCloze(text: string): string {
  let idx = 1
  return text.replace(/==([^=\n]+)==/g, (_m, inner: string) => `{{c${idx++}::${inner.trim()}}}`)
}

function stripFrontmatter(raw: string): { body: string; deck?: string } {
  const normalized = raw.replace(/\r\n?/g, '\n')
  const match = normalized.match(/^---\n([\s\S]*?)\n---(?:\n|$)/)
  if (!match) return { body: normalized }
  const deckMatch = match[1].match(/^(?:deck|baralho)\s*:\s*(.+)$/im)
  const deck = deckMatch ? deckMatch[1].trim().replace(/^['"]|['"]$/g, '').trim() : undefined
  return { body: normalized.slice(match[0].length), deck: deck || undefined }
}

/**
 * Parses standard Markdown flashcards supporting:
 * - `# Nome do Baralho` (sets active deck)
 * - `Q: ...` / `A: ...` (or `P:` / `R:` / `Frente:` / `Verso:`)
 * - `## Pergunta` followed by answer lines
 * - `Frente :: Verso` inline syntax
 * - Multi-line `?` separator (front \n ? \n back)
 * - Cloze cards with `{{c1::termo}}` (or `C: ... ==termo==`) + optional `Nota:`/`Extra:`
 */
export function parseFlashcardsMarkdown(
  raw: string,
  options?: { defaultDeck?: string }
): ParseFlashcardsResult {
  const { body, deck: frontmatterDeck } = stripFrontmatter(raw || '')
  let currentDeck = (frontmatterDeck || options?.defaultDeck || 'Geral').trim().slice(0, 80) || 'Geral'
  const lines = body.split('\n')
  const cards: ParsedFlashcard[] = []
  const warnings: string[] = []

  const pushCard = (card: ParsedFlashcard) => {
    const front = card.front.trim().slice(0, 8000)
    const back = card.back.trim().slice(0, 8000)
    const deck = card.deck.trim().slice(0, 80) || 'Geral'
    if (!front) return
    if (card.cardType === 'basic' && !back) {
      warnings.push(`Cartão ignorado sem verso: "${front.slice(0, 48)}"`)
      return
    }
    cards.push({ deck, cardType: card.cardType, front, back })
  }

  let i = 0
  while (i < lines.length && cards.length < 500) {
    const line = lines[i]
    const trimmed = line.trim()

    // Skip blank lines, separators, HTML comments
    if (!trimmed || /^---+$/.test(trimmed) || /^<!--.*-->$/.test(trimmed)) {
      i++
      continue
    }

    // H1 switches active deck
    const h1 = trimmed.match(/^#\s+(.+?)\s*#*\s*$/)
    if (h1) {
      currentDeck = h1[1].trim().slice(0, 80) || currentDeck
      i++
      continue
    }

    // H2/H3 heading card: `## Pergunta` followed by answer until next heading / `---` / Q:
    const h2 = trimmed.match(/^#{2,3}\s+(.+?)\s*#*\s*$/)
    if (h2) {
      const front = h2[1].trim()
      i++
      const backLines: string[] = []
      while (
        i < lines.length &&
        !/^#{1,3}\s+/.test(lines[i].trim()) &&
        !/^---+$/.test(lines[i].trim()) &&
        !/^(?:Q|P|Frente|C|Cloze)\s*:/i.test(lines[i].trim())
      ) {
        backLines.push(lines[i])
        i++
      }
      const back = backLines.join('\n').trim()
      if (CLOZE_RE.test(front)) {
        pushCard({ deck: currentDeck, cardType: 'cloze', front, back })
      } else {
        pushCard({ deck: currentDeck, cardType: 'basic', front, back })
      }
      continue
    }

    // Explicit Cloze prefix: `C:` or `Cloze:`
    const clozePrefix = trimmed.match(/^(?:C|Cloze)\s*:\s*(.+)$/i)
    if (clozePrefix) {
      const frontLines = [convertHighlightsToCloze(clozePrefix[1].trim())]
      let backLines: string[] = []
      let inBack = false
      i++
      while (i < lines.length) {
        const cur = lines[i].trim()
        if (
          !cur ||
          /^---+$/.test(cur) ||
          /^#{1,3}\s+/.test(cur) ||
          /^(?:Q|P|Frente|C|Cloze)\s*:/i.test(cur)
        ) {
          break
        }
        const extra = cur.match(/^(?:Nota|Extra|A|R|Verso)\s*:\s*(.*)$/i)
        if (extra) {
          inBack = true
          if (extra[1].trim()) backLines.push(extra[1].trim())
        } else if (inBack) {
          backLines.push(lines[i])
        } else {
          frontLines.push(convertHighlightsToCloze(lines[i]))
        }
        i++
      }
      const front = frontLines.join('\n').trim()
      if (CLOZE_RE.test(front)) {
        pushCard({ deck: currentDeck, cardType: 'cloze', front, back: backLines.join('\n').trim() })
      } else {
        warnings.push(`Cloze sem lacuna {{c1::...}} ignorado: "${front.slice(0, 48)}"`)
      }
      continue
    }

    // Q:/A: or P:/R: or Frente:/Verso:
    const qMatch = trimmed.match(/^(?:Q|P|Pergunta|Frente)\s*:\s*(.*)$/i)
    if (qMatch) {
      const frontLines: string[] = []
      if (qMatch[1].trim()) frontLines.push(qMatch[1].trim())
      const backLines: string[] = []
      let inAnswer = false
      i++
      while (i < lines.length) {
        const cur = lines[i].trim()
        if (
          /^---+$/.test(cur) ||
          /^#{1,3}\s+/.test(cur) ||
          /^(?:Q|P|Pergunta|Frente|C|Cloze)\s*:/i.test(cur)
        ) {
          break
        }
        if (!cur && inAnswer) {
          i++
          break
        }
        const aMatch = cur.match(/^(?:A|R|Resposta|Verso)\s*:\s*(.*)$/i)
        if (aMatch) {
          inAnswer = true
          if (aMatch[1].trim()) backLines.push(aMatch[1].trim())
        } else if (inAnswer) {
          backLines.push(lines[i])
        } else if (cur) {
          frontLines.push(lines[i])
        }
        i++
      }
      pushCard({
        deck: currentDeck,
        cardType: 'basic',
        front: frontLines.join('\n').trim(),
        back: backLines.join('\n').trim()
      })
      continue
    }

    // Direct Cloze line/block containing `{{c1::...}}`
    if (CLOZE_RE.test(trimmed)) {
      const frontLines = [lines[i]]
      const backLines: string[] = []
      let inExtra = false
      i++
      while (i < lines.length) {
        const cur = lines[i].trim()
        if (
          !cur ||
          /^---+$/.test(cur) ||
          /^#{1,3}\s+/.test(cur) ||
          /^(?:Q|P|Pergunta|Frente|C|Cloze)\s*:/i.test(cur)
        ) {
          break
        }
        const extraMatch = cur.match(/^(?:Nota|Extra|Verso|Explicação)\s*:\s*(.*)$/i)
        if (extraMatch) {
          inExtra = true
          if (extraMatch[1].trim()) backLines.push(extraMatch[1].trim())
        } else if (inExtra) {
          backLines.push(lines[i])
        } else {
          frontLines.push(lines[i])
        }
        i++
      }
      pushCard({
        deck: currentDeck,
        cardType: 'cloze',
        front: frontLines.join('\n').trim(),
        back: backLines.join('\n').trim()
      })
      continue
    }

    // Inline `Frente :: Verso` (not matching {{c1::...}})
    const inlineSep = trimmed.indexOf('::')
    if (inlineSep > 0 && !CLOZE_RE.test(trimmed)) {
      const front = trimmed.slice(0, inlineSep).replace(/^[-*]\s+/, '').trim()
      const back = trimmed.slice(inlineSep + 2).trim()
      if (front && back) {
        pushCard({ deck: currentDeck, cardType: 'basic', front, back })
      }
      i++
      continue
    }

    // Multi-line `?` separator block (front \n ? \n back)
    const blockLines: string[] = []
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^---+$/.test(lines[i].trim()) &&
      !/^#{1,3}\s+/.test(lines[i].trim())
    ) {
      blockLines.push(lines[i])
      i++
    }
    const qSepIdx = blockLines.findIndex((l) => l.trim() === '?')
    if (qSepIdx > 0 && qSepIdx < blockLines.length - 1) {
      const front = blockLines.slice(0, qSepIdx).join('\n').trim()
      const back = blockLines.slice(qSepIdx + 1).join('\n').trim()
      pushCard({ deck: currentDeck, cardType: 'basic', front, back })
    }
  }

  const decks = [...new Set(cards.map((c) => c.deck))]
  return { cards, decks, warnings }
}

/** Exports flashcards into the exact same standard Markdown format for round-trip editing. */
export function exportFlashcardsToMarkdown(
  cards: Array<{ deck: string; cardType: 'basic' | 'cloze'; front: string; back: string }>
): string {
  const byDeck = new Map<string, typeof cards>()
  for (const card of cards) {
    const deck = card.deck || 'Geral'
    const list = byDeck.get(deck) || []
    list.push(card)
    byDeck.set(deck, list)
  }

  const sections: string[] = []
  for (const [deck, list] of byDeck.entries()) {
    const blocks: string[] = [`# ${deck}`]
    for (const card of list) {
      if (card.cardType === 'cloze') {
        blocks.push(card.back.trim() ? `${card.front.trim()}\nNota: ${card.back.trim()}` : card.front.trim())
      } else {
        blocks.push(`Q: ${card.front.trim()}\nA: ${card.back.trim()}`)
      }
    }
    sections.push(blocks.join('\n\n'))
  }
  return sections.join('\n\n') + (sections.length ? '\n' : '')
}

export type DictionaryEntry = {
  word: string
  phonetic?: string
  language: string
  source: 'offline' | 'freedictionary' | 'wiktionary'
  meanings: Array<{
    partOfSpeech: string
    definitions: Array<{ definition: string; example?: string }>
    synonyms?: string[]
  }>
}

export const STARTER_OFFLINE_LEXICON: Record<string, DictionaryEntry> = {
  algoritmo: {
    word: 'algoritmo',
    phonetic: '/aw.ɡo.ˈɾi.tʃi.mu/',
    language: 'pt',
    source: 'offline',
    meanings: [
      {
        partOfSpeech: 'substantivo masculino',
        definitions: [
          {
            definition: 'Sequência finita e bem definida de instruções executáveis para resolver um problema ou efetuar um cálculo.',
            example: 'O algoritmo de Dijkstra encontra o caminho mínimo em grafos com pesos não negativos.'
          }
        ],
        synonyms: ['procedimento', 'método', 'rotina']
      }
    ]
  },
  heurística: {
    word: 'heurística',
    phonetic: '/ew.ˈɾis.tʃi.kɐ/',
    language: 'pt',
    source: 'offline',
    meanings: [
      {
        partOfSpeech: 'substantivo feminino',
        definitions: [
          {
            definition: 'Técnica prática de resolução de problemas que busca uma solução satisfatória com custo reduzido quando o método ótimo é inviável.'
          }
        ],
        synonyms: ['regra prática', 'estratégia']
      }
    ]
  },
  entropia: {
    word: 'entropia',
    phonetic: '/ẽ.tɾo.ˈpi.ɐ/',
    language: 'pt',
    source: 'offline',
    meanings: [
      {
        partOfSpeech: 'substantivo feminino',
        definitions: [
          { definition: 'Na Termodinâmica, medida da dispersão de energia ou indisponibilidade para realizar trabalho útil.' },
          { definition: 'Na Teoria da Informação (Shannon), medida média da incerteza associada a uma variável aleatória.' }
        ]
      }
    ]
  },
  epistemology: {
    word: 'epistemology',
    phonetic: '/ɪˌpɪstɪˈmɒlədʒi/',
    language: 'en',
    source: 'offline',
    meanings: [
      {
        partOfSpeech: 'noun',
        definitions: [
          {
            definition: 'The branch of philosophy concerned with the nature, origin, and limits of human knowledge.'
          }
        ],
        synonyms: ['theory of knowledge']
      }
    ]
  }
}

export function parseLocalDictionaryText(rawText: string): Record<string, DictionaryEntry> {
  const out: Record<string, DictionaryEntry> = {}
  const trimmed = rawText.trim()
  if (!trimmed) return out

  if (trimmed.startsWith('{') && !trimmed.includes('\n{')) {
    const obj = JSON.parse(trimmed) as Record<string, unknown>
    const isSingleKaikkiEntry = typeof obj.word === 'string' && Array.isArray(obj.senses)
    if (!isSingleKaikkiEntry) {
      for (const [word, val] of Object.entries(obj)) {
        const key = word.toLowerCase().trim()
        if (!key) continue
        if (typeof val === 'string') {
          out[key] = {
            word,
            language: 'local',
            source: 'offline',
            meanings: [{ partOfSpeech: 'verbete', definitions: [{ definition: val }] }]
          }
        } else if (val && typeof val === 'object') {
          const rec = val as Record<string, unknown>
          const def = typeof rec.definition === 'string' ? rec.definition : JSON.stringify(rec)
          out[key] = {
            word,
            language: typeof rec.language === 'string' ? rec.language : 'local',
            source: 'offline',
            meanings: [
              {
                partOfSpeech: typeof rec.pos === 'string' ? rec.pos : 'verbete',
                definitions: [{ definition: def }]
              }
            ]
          }
        }
      }
      return out
    }
  }

  // Kaikki / Wiktionary JSONL support (1 JSON object per line)
  for (const line of trimmed.split(/\r?\n/).slice(0, 5000)) {
    const l = line.trim()
    if (!l.startsWith('{')) continue
    try {
      const rec = JSON.parse(l) as {
        word?: string
        pos?: string
        lang_code?: string
        senses?: Array<{ glosses?: string[] }>
      }
      if (!rec.word) continue
      const key = rec.word.toLowerCase().trim()
      const defs = (rec.senses ?? [])
        .flatMap((s) => s.glosses ?? [])
        .filter(Boolean)
        .slice(0, 6)
        .map((definition) => ({ definition }))
      if (defs.length === 0) continue
      const existing = out[key]
      const meaning = { partOfSpeech: rec.pos || 'verbete', definitions: defs }
      if (existing) existing.meanings.push(meaning)
      else {
        out[key] = {
          word: rec.word,
          language: rec.lang_code || 'local',
          source: 'offline',
          meanings: [meaning]
        }
      }
    } catch {
      // Skip malformed line
    }
  }
  return out
}

export function parseFreeDictionaryResponse(jsonText: string): DictionaryEntry[] {
  const arr = JSON.parse(jsonText) as Array<{
    word?: string
    phonetic?: string
    meanings?: Array<{
      partOfSpeech?: string
      definitions?: Array<{ definition?: string; example?: string }>
      synonyms?: string[]
    }>
  }>
  if (!Array.isArray(arr)) return []
  return arr.map((item) => ({
    word: item.word || '',
    phonetic: item.phonetic,
    language: 'en',
    source: 'freedictionary',
    meanings: (item.meanings ?? []).map((m) => ({
      partOfSpeech: m.partOfSpeech || '',
      definitions: (m.definitions ?? []).map((d) => ({
        definition: d.definition || '',
        example: d.example
      })),
      synonyms: m.synonyms?.slice(0, 8)
    }))
  }))
}

export function parseWiktionaryDefinitionResponse(
  word: string,
  lang: string,
  jsonText: string
): DictionaryEntry | null {
  const parsed = JSON.parse(jsonText) as Record<
    string,
    Array<{ partOfSpeech?: string; definitions?: Array<{ definition?: string }> }>
  >
  const blocks = parsed[lang] ?? parsed.en ?? Object.values(parsed)[0]
  if (!Array.isArray(blocks) || blocks.length === 0) return null
  return {
    word,
    language: lang,
    source: 'wiktionary',
    meanings: blocks.slice(0, 5).map((b) => ({
      partOfSpeech: b.partOfSpeech || 'verbete',
      definitions: (b.definitions ?? [])
        .slice(0, 5)
        .map((d) => ({
          definition: (d.definition || '').replace(/<[^>]*>/g, '').trim()
        }))
        .filter((d) => Boolean(d.definition))
    }))
  }
}

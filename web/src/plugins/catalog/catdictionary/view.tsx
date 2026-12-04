import { useEffect, useState } from 'react'
import { BookA, FilePlus2, Layers, Search, Upload } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import {
  STARTER_OFFLINE_LEXICON,
  parseFreeDictionaryResponse,
  parseLocalDictionaryText,
  parseWiktionaryDefinitionResponse
} from './service'
import type { DictionaryEntry } from './service'

export default function CatDictionaryView({ config, host }: PluginViewProps) {
  const [term, setTerm] = useState(host.initialQuery || '')
  const [lang, setLang] = useState(String(config.defaultLanguage || 'pt'))
  const [localLexicon, setLocalLexicon] = useState<Record<string, DictionaryEntry>>(STARTER_OFFLINE_LEXICON)
  const [results, setResults] = useState<DictionaryEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const lookup = async (rawWord = term) => {
    const word = rawWord.trim()
    if (!word) return
    setLoading(true)
    setError('')
    const found: DictionaryEntry[] = []

    const localHit = localLexicon[word.toLowerCase()]
    if (localHit) found.push(localHit)

    try {
      if (lang === 'en') {
        const res = await host.proxyFetch({
          url: `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`
        })
        if (res.ok) found.push(...parseFreeDictionaryResponse(res.body))
      } else {
        const res = await host.proxyFetch({
          url: `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word.toLowerCase())}`
        })
        if (res.ok) {
          const parsed = parseWiktionaryDefinitionResponse(word, lang, res.body)
          if (parsed) found.push(parsed)
        }
      }
    } catch (err) {
      if (found.length === 0) {
        setError(err instanceof Error ? err.message : 'Sem conexão e termo não encontrado no dicionário local.')
      }
    } finally {
      setResults(found)
      if (found.length === 0 && !error) {
        setError(`Nenhuma definição encontrada para "${word}" (${lang}).`)
      }
      setLoading(false)
    }
  }

  useEffect(() => {
    if (host.initialQuery) {
      setTerm(host.initialQuery)
      void lookup(host.initialQuery)
    }
  }, [host.initialQuery])

  const handleImportLocal = async (file: File | undefined) => {
    if (!file) return
    try {
      const text = await file.text()
      const parsed = parseLocalDictionaryText(text)
      const count = Object.keys(parsed).length
      if (count === 0) throw new Error('Nenhum verbete reconhecido no arquivo JSON/JSONL.')
      setLocalLexicon((prev) => ({ ...prev, ...parsed }))
      host.notify(`${count} verbetes carregados no dicionário offline!`, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao ler dicionário local.')
    }
  }

  const createCard = async (entry: DictionaryEntry) => {
    const firstMeaning = entry.meanings[0]
    const back = firstMeaning
      ? `(${firstMeaning.partOfSpeech}) ${firstMeaning.definitions.map((d) => d.definition).join(' / ')}`
      : 'Sem definição'
    await host.createFlashcard(
      entry.phonetic ? `${entry.word} (${entry.phonetic})` : entry.word,
      back,
      String(config.defaultDeck || 'Vocabulário')
    )
  }

  const saveNote = async (entry: DictionaryEntry) => {
    const body = entry.meanings
      .map(
        (m) =>
          `## ${m.partOfSpeech}\n` +
          m.definitions.map((d) => `- ${d.definition}${d.example ? `\n  > _${d.example}_` : ''}`).join('\n')
      )
      .join('\n\n')
    await host.createNote(`Definição: ${entry.word}`, `# ${entry.word}\n\n${body}`)
  }

  return (
    <div className="eco-stack">
      <section className="hub-card">
        <div className="fin-filters">
          <select className="fin-select" value={lang} onChange={(e) => setLang(e.target.value)} aria-label="Idioma">
            <option value="pt">Português (Wiktionary + Local)</option>
            <option value="en">English (FreeDict/WordNet + Local)</option>
            <option value="es">Español (Wiktionary + Local)</option>
          </select>
          <input
            type="search"
            className="fin-input"
            style={{ flex: '1 1 240px' }}
            placeholder="Digite uma palavra (ex.: algoritmo, entropia, epistemology)…"
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void lookup()}
          />
          <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void lookup()}>
            <Search size={15} /> {loading ? 'Consultando…' : 'Consultar'}
          </button>
          <label className="hub-btn" style={{ cursor: 'pointer' }}>
            <Upload size={15} /> Importar JSON/Kaikki
            <input type="file" accept=".json,.jsonl" hidden onChange={(e) => void handleImportLocal(e.target.files?.[0])} />
          </label>
        </div>
        <div className="hub-actions" style={{ marginTop: 10 }}>
          <span className="hub-badge ok">{Object.keys(localLexicon).length} verbetes offline prontos</span>
          {Object.keys(STARTER_OFFLINE_LEXICON).map((sample) => (
            <button key={sample} type="button" className="hub-btn sm" onClick={() => { setTerm(sample); void lookup(sample) }}>
              {sample}
            </button>
          ))}
        </div>
        {error && <div className="hub-alert" style={{ marginTop: 12 }}>{error}</div>}
      </section>

      {results.map((entry, idx) => (
        <section key={`${entry.word}-${entry.source}-${idx}`} className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3>
              <BookA size={18} /> {entry.word}{' '}
              {entry.phonetic && <span className="hub-badge">{entry.phonetic}</span>}
              <span className="hub-badge accent">{entry.source}</span>
            </h3>
            <div className="hub-actions">
              <button type="button" className="hub-btn primary sm" onClick={() => void createCard(entry)}>
                <Layers size={14} /> Criar Flashcard
              </button>
              <button type="button" className="hub-btn sm" onClick={() => void saveNote(entry)}>
                <FilePlus2 size={14} /> Salvar em Nota
              </button>
            </div>
          </div>
          {entry.meanings.map((m, mi) => (
            <div key={mi}>
              <strong style={{ fontSize: '0.88rem', color: 'var(--accent)' }}>{m.partOfSpeech}</strong>
              <ol style={{ margin: '6px 0', paddingLeft: 20 }}>
                {m.definitions.map((d, di) => (
                  <li key={di} style={{ marginBottom: 4 }}>
                    <div>{d.definition}</div>
                    {d.example && <div className="plugin-desc" style={{ fontStyle: 'italic' }}>“{d.example}”</div>}
                  </li>
                ))}
              </ol>
              {m.synonyms && m.synonyms.length > 0 && (
                <div className="hub-actions">
                  {m.synonyms.map((s) => (
                    <button key={s} type="button" className="hub-badge" style={{ cursor: 'pointer' }} onClick={() => { setTerm(s); void lookup(s) }}>
                      {s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}

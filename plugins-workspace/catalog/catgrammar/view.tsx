import { useState } from 'react'
import { FilePlus2, SpellCheck, Upload } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import {
  applyGrammarReplacement,
  checkOfflineSpelling,
  parseHunspellDic,
  parseLanguageToolResponse
} from './service'
import type { GrammarMatch } from './service'

export default function CatGrammarView({ config, host }: PluginViewProps) {
  const [text, setText] = useState('Nós vai revisar esse texto usando o corretor gramatical open source do CatHub.')
  const [lang, setLang] = useState(String(config.language || 'pt-BR'))
  const [matches, setMatches] = useState<GrammarMatch[]>([])
  const [hunspellDict, setHunspellDict] = useState<Set<string> | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const ltUrl = String(config.languageToolUrl || 'https://api.languagetool.org/v2/check')

  const checkWithLanguageTool = async () => {
    if (!text.trim()) return
    setLoading(true)
    setError('')
    try {
      const body = new URLSearchParams({ text, language: lang }).toString()
      const res = await host.proxyFetch({
        url: ltUrl,
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body
      })
      if (!res.ok) throw new Error(`LanguageTool retornou HTTP ${res.status}`)
      setMatches(parseLanguageToolResponse(text, res.body))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao consultar LanguageTool.')
    } finally {
      setLoading(false)
    }
  }

  const handleLoadHunspell = async (file: File | undefined) => {
    if (!file) return
    try {
      const raw = await file.text()
      const dict = parseHunspellDic(raw)
      setHunspellDict(dict)
      host.notify(`Dicionário Hunspell carregado com ${dict.size.toLocaleString('pt-BR')} palavras!`, 'ok')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao ler arquivo .dic.')
    }
  }

  const checkOffline = () => {
    setError('')
    if (!hunspellDict || hunspellDict.size === 0) {
      setError('Carregue um arquivo .dic Hunspell acima (ou baixe na aba Recursos) para verificação 100% offline.')
      return
    }
    setMatches(checkOfflineSpelling(text, hunspellDict))
  }

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="fin-filters">
          <select className="fin-select" value={lang} onChange={(e) => setLang(e.target.value)}>
            <option value="pt-BR">Português (pt-BR)</option>
            <option value="en-US">English (en-US)</option>
            <option value="es">Español (es)</option>
          </select>
          <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void checkWithLanguageTool()}>
            <SpellCheck size={15} /> {loading ? 'Verificando…' : 'Revisar (LanguageTool)'}
          </button>
          <button type="button" className="hub-btn" onClick={checkOffline}>
            Verificar Offline (Hunspell)
          </button>
          <label className="hub-btn sm" style={{ cursor: 'pointer' }}>
            <Upload size={14} /> Carregar .dic
            <input type="file" accept=".dic,.txt" hidden onChange={(e) => void handleLoadHunspell(e.target.files?.[0])} />
          </label>
          {hunspellDict && <span className="hub-badge ok">{hunspellDict.size.toLocaleString('pt-BR')} palavras .dic</span>}
        </div>

        <textarea
          rows={7}
          className="fin-input"
          style={{ height: 'auto', padding: 12, lineHeight: 1.6 }}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />

        {error && <div className="hub-alert">{error}</div>}

        <div className="hub-actions">
          <button
            type="button"
            className="hub-btn sm"
            onClick={() => void host.createNote('Texto Revisado (CatGrammar)', text)}
          >
            <FilePlus2 size={14} /> Salvar Texto em Nota
          </button>
        </div>
      </section>

      <section className="hub-card eco-stack">
        <h3>Ocorrências encontradas ({matches.length})</h3>
        {matches.length === 0 ? (
          <p className="plugin-desc">Nenhuma sugestão pendente.</p>
        ) : (
          matches.map((m, i) => (
            <div key={`${m.offset}-${i}`} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 12 }}>
              <div className="hub-actions" style={{ marginBottom: 6 }}>
                <span className="hub-badge warn">{m.category}</span>
                <code>{m.word}</code>
              </div>
              <p className="plugin-desc" style={{ marginBottom: 8 }}>{m.message}</p>
              <div className="hub-actions">
                {m.replacements.map((rep) => (
                  <button
                    key={rep}
                    type="button"
                    className="hub-btn sm primary"
                    onClick={() => {
                      setText((prev) => applyGrammarReplacement(prev, m, rep))
                      setMatches((prev) => prev.filter((_, idx) => idx !== i))
                    }}
                  >
                    Substituir por “{rep}”
                  </button>
                ))}
              </div>
            </div>
          ))
        )}
      </section>
    </div>
  )
}

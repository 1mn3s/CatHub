import { useState } from 'react'
import { FilePlus2, Save, Send, Trash2, Webhook } from 'lucide-react'
import type { PluginViewProps, ProxyResponse } from '../../sdk/types'
import { formatBytesShort } from '../../sdk/host'
import { buildCurlSnippet, formatResponseBody, parseHeadersText } from './service'
import type { SavedApiRequest } from './service'

export default function CatAPIView({ config, saveConfig, host }: PluginViewProps) {
  const [method, setMethod] = useState('GET')
  const [url, setUrl] = useState('https://api.frankfurter.dev/v1/latest?base=USD&symbols=BRL,EUR')
  const [headersText, setHeadersText] = useState('Accept: application/json')
  const [bodyText, setBodyText] = useState('')
  const [response, setResponse] = useState<ProxyResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const savedList = Array.isArray(config.savedRequests) ? (config.savedRequests as SavedApiRequest[]) : []

  const send = async () => {
    if (!url.trim()) return
    setLoading(true)
    setError('')
    try {
      const res = await host.proxyFetch({
        url: url.trim(),
        method,
        headers: parseHeadersText(headersText),
        body: bodyText
      })
      setResponse(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao executar requisição.')
    } finally {
      setLoading(false)
    }
  }

  const saveToCollection = async () => {
    const next: SavedApiRequest[] = [
      { id: crypto.randomUUID(), name: `${method} ${url.slice(0, 40)}`, method, url, headersText, bodyText },
      ...savedList.slice(0, 19)
    ]
    await saveConfig({ savedRequests: next })
    host.notify('Requisição salva na coleção local!', 'ok')
  }

  const removeSaved = async (id: string) => {
    await saveConfig({ savedRequests: savedList.filter((r) => r.id !== id) })
  }

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="fin-filters">
          <select className="fin-select" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option>GET</option>
            <option>POST</option>
            <option>PUT</option>
            <option>PATCH</option>
            <option>DELETE</option>
            <option>HEAD</option>
          </select>
          <input
            type="url"
            className="fin-input eco-mono"
            style={{ flex: '1 1 320px' }}
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && void send()}
            placeholder="https://api.exemplo.com/v1/recurso"
          />
          <button type="button" className="hub-btn primary" disabled={loading} onClick={() => void send()}>
            <Send size={14} /> {loading ? 'Enviando…' : 'Enviar'}
          </button>
          <button type="button" className="hub-btn sm" onClick={() => void saveToCollection()}>
            <Save size={14} /> Salvar
          </button>
        </div>

        <div className="eco-split">
          <label className="hub-field">
            <span>Cabeçalhos (Chave: Valor, um por linha)</span>
            <textarea rows={4} className="eco-mono" value={headersText} onChange={(e) => setHeadersText(e.target.value)} />
          </label>
          <label className="hub-field">
            <span>Corpo (JSON / texto)</span>
            <textarea rows={4} className="eco-mono" value={bodyText} onChange={(e) => setBodyText(e.target.value)} />
          </label>
        </div>
        {error && <div className="hub-alert">{error}</div>}
      </section>

      <div className="eco-split">
        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3><Webhook size={16} /> Resposta</h3>
            {response && (
              <div className="hub-actions">
                <span className={`hub-badge ${response.ok ? 'ok' : 'danger'}`}>
                  HTTP {response.status} {response.statusText}
                </span>
                <span className="hub-badge">{response.durationMs} ms</span>
                <span className="hub-badge">{formatBytesShort(response.sizeBytes)}</span>
                <button
                  type="button"
                  className="hub-btn sm"
                  onClick={() =>
                    void host.createNote(
                      `API ${method} ${url.slice(0, 40)}`,
                      `# Documentação de Requisição\n\n\`\`\`bash\n${buildCurlSnippet(method, url, parseHeadersText(headersText), bodyText)}\n\`\`\`\n\n## Resposta (HTTP ${response.status})\n\n\`\`\`json\n${formatResponseBody(response.body, response.contentType).slice(0, 8000)}\n\`\`\``
                    )
                  }
                >
                  <FilePlus2 size={13} /> Nota
                </button>
              </div>
            )}
          </div>
          {response ? (
            <pre className="eco-pre">{formatResponseBody(response.body, response.contentType)}</pre>
          ) : (
            <p className="plugin-desc">Clique em “Enviar” para executar a chamada via proxy seguro do CatHub (sem bloqueio de CORS).</p>
          )}
        </section>

        <section className="hub-card eco-stack">
          <h3>Coleção Salva ({savedList.length})</h3>
          {savedList.length === 0 ? (
            <p className="plugin-desc">Salve requisições frequentes para reutilizar depois.</p>
          ) : (
            savedList.map((req) => (
              <div key={req.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: 8, borderRadius: 8, border: '1px solid var(--border)' }}>
                <button
                  type="button"
                  style={{ border: 0, background: 'transparent', textAlign: 'left', cursor: 'pointer', color: 'var(--text)', flex: 1 }}
                  onClick={() => {
                    setMethod(req.method)
                    setUrl(req.url)
                    setHeadersText(req.headersText)
                    setBodyText(req.bodyText)
                  }}
                >
                  <span className="hub-badge accent">{req.method}</span>{' '}
                  <span className="eco-mono" style={{ fontSize: '0.8rem' }}>{req.url}</span>
                </button>
                <button type="button" className="hub-btn sm danger-ghost" onClick={() => void removeSaved(req.id)}>
                  <Trash2 size={13} />
                </button>
              </div>
            ))
          )}
        </section>
      </div>
    </div>
  )
}

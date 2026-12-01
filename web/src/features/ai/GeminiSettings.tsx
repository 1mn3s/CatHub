import { useState } from 'react'
import { useAI } from './AIContext'
import type { Settings } from './AIContext'

export function GeminiSettings({ value, onChange }: { value: Settings; onChange: (value: Settings) => void }) {
  const ai = useAI()
  const [models, setModels] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  return <>
    <p>O Gemini processa mensagens, imagens e os trechos de notas e arquivos incluídos no contexto nos servidores do Google. O uso está sujeito às cotas e à cobrança do seu projeto.</p>
    <p>{ai.info?.geminiConfigured ? 'Chave Gemini configurada no servidor.' : 'Configure GEMINI_API_KEY no .env do servidor e reinicie o CatHub. Crie a chave no Google AI Studio.'}</p>
    <label className="ai-check">
      <input type="checkbox" checked={value.consent} onChange={e => onChange({ ...value, consent: e.target.checked })} />
      Autorizo o envio de mensagens e do contexto selecionado ao Google Gemini.
    </label>
    <label>
      Modelo Gemini
      <input aria-label="Modelo Gemini" value={value.model} placeholder="Selecione na lista abaixo ou informe o ID" onChange={e => onChange({ ...value, model: e.target.value.trim() })} />
    </label>
    <button type="button" className="btn secondary" disabled={loading || !value.consent || !ai.info?.geminiConfigured} onClick={async () => {
      setLoading(true)
      setError('')
      try {
        await ai.save({ ...value, endpoint: '', model: '' })
        const names = await ai.probeModels()
        setModels(names)
      } catch (err) { setError(err instanceof Error ? err.message : 'Falha ao consultar Gemini.') }
      finally { setLoading(false) }
    }}>{loading ? 'Consultando…' : 'Conectar e consultar modelos'}</button>
    {models.length > 0 && <label>Modelos disponíveis
      <select aria-label="Modelos Gemini disponíveis" value={value.model} onChange={e => onChange({ ...value, model: e.target.value })}>
        <option value="">Selecione</option>
        {models.map(name => <option key={name} value={name}>{name}</option>)}
      </select>
    </label>}
    {error && <p role="alert">{error}</p>}
    <label className="ai-check">
      <input type="checkbox" checked={value.historyEnabled} onChange={e => onChange({ ...value, historyEnabled: e.target.checked })} />
      Salvar histórico de IA neste CatHub.
    </label>
  </>
}

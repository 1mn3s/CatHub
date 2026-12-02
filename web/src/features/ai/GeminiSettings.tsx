import { useState } from 'react'
import { useAI } from './AIContext'
import type { CloudProviderId, Settings } from './AIContext'

export function GeminiSettings({
  value,
  onChange
}: {
  value: Settings
  onChange: (value: Settings) => void
}) {
  const ai = useAI()
  const gemini = ai.info?.cloudProviders?.find((p) => p.id === 'gemini')
  const [apiKeyDraft, setApiKeyDraft] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [savingKey, setSavingKey] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')

  const configured = Boolean(gemini?.configured || ai.info?.geminiConfigured)
  const modelOptions = [
    ...new Set([
      ...(value.model ? [value.model] : []),
      ...models,
      ...(gemini?.suggestedModels || ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'])
    ])
  ]

  const handleSaveKey = async () => {
    if (!apiKeyDraft.trim()) return
    setSavingKey(true)
    setError('')
    setFeedback('')
    try {
      await ai.saveCloudKey('gemini', apiKeyDraft.trim())
      setApiKeyDraft('')
      setFeedback('Chave da API do Google Gemini salva localmente.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar a chave.')
    } finally {
      setSavingKey(false)
    }
  }

  const handleClearKey = async () => {
    setSavingKey(true)
    setError('')
    setFeedback('')
    try {
      await ai.saveCloudKey('gemini', '')
      setFeedback('Chave local do Gemini removida.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover a chave.')
    } finally {
      setSavingKey(false)
    }
  }

  return (
    <>
      <p>
        O Google Gemini processa mensagens, imagens e trechos selecionados nos servidores do Google.
        Salve sua chave do{' '}
        <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
          Google AI Studio
        </a>{' '}
        abaixo (ela fica guardada apenas no seu computador).
      </p>
      <label>
        Chave da API Gemini {configured ? '(configurada ✓)' : '(não configurada)'}
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            type="password"
            autoComplete="off"
            aria-label="Chave da API Gemini"
            value={apiKeyDraft}
            placeholder={configured ? '•••••••• (cole nova chave para substituir)' : 'AIza...'}
            onChange={(e) => setApiKeyDraft(e.target.value)}
          />
          <button
            type="button"
            className="btn secondary"
            disabled={savingKey || !apiKeyDraft.trim()}
            onClick={() => void handleSaveKey()}
          >
            {savingKey ? 'Salvando…' : 'Salvar chave'}
          </button>
          {gemini?.localConfigured && (
            <button
              type="button"
              className="btn quiet"
              disabled={savingKey}
              onClick={() => void handleClearKey()}
            >
              Remover
            </button>
          )}
        </div>
      </label>
      <label className="ai-check">
        <input
          type="checkbox"
          checked={value.consent}
          onChange={(e) => onChange({ ...value, consent: e.target.checked })}
        />
        Autorizo o envio de mensagens e do contexto selecionado ao Google Gemini.
      </label>
      <label>
        Modelo Gemini
        <input
          aria-label="Modelo Gemini"
          value={value.model}
          placeholder="ex: gemini-2.5-flash"
          onChange={(e) => onChange({ ...value, model: e.target.value.trim() })}
        />
      </label>
      <button
        type="button"
        className="btn secondary"
        disabled={loading || !configured}
        onClick={async () => {
          setLoading(true)
          setError('')
          setFeedback('')
          try {
            const res = await ai.testCloudProvider('gemini')
            const names = res.models.map((m) => m.name)
            setModels(names)
            if (!value.model && names[0]) onChange({ ...value, model: names[0] })
            setFeedback(`Conexão OK · ${names.length} modelo(s) disponível(is).`)
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Falha ao consultar Gemini.')
          } finally {
            setLoading(false)
          }
        }}
      >
        {loading ? 'Consultando…' : 'Testar conexão e listar modelos'}
      </button>
      {modelOptions.length > 0 && (
        <label>
          Modelos disponíveis
          <select
            aria-label="Modelos Gemini disponíveis"
            value={value.model}
            onChange={(e) => onChange({ ...value, model: e.target.value })}
          >
            <option value="">Selecione</option>
            {modelOptions.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>
      )}
      {feedback && <p role="status">{feedback}</p>}
      {error && <p role="alert">{error}</p>}
      <label className="ai-check">
        <input
          type="checkbox"
          checked={value.historyEnabled}
          onChange={(e) => onChange({ ...value, historyEnabled: e.target.checked })}
        />
        Salvar histórico de IA neste CatHub.
      </label>
    </>
  )
}

export function CloudProviderInlineSettings({
  value,
  onChange
}: {
  value: Settings
  onChange: (value: Settings) => void
}) {
  const ai = useAI()
  const cloudList = (ai.info?.cloudProviders || []).filter((p) => p.mode === 'CLOUD')
  const selected =
    cloudList.find((p) => p.endpoint === value.endpoint) || cloudList[0] || null
  const [apiKeyDraft, setApiKeyDraft] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [savingKey, setSavingKey] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')

  if (!selected) {
    return <p>Carregando provedores em nuvem…</p>
  }

  const modelOptions = [
    ...new Set([
      ...(value.model ? [value.model] : []),
      ...models,
      ...selected.suggestedModels
    ])
  ]

  const selectProvider = (providerId: CloudProviderId) => {
    const next = cloudList.find((p) => p.id === providerId)
    if (!next) return
    setModels([])
    setFeedback('')
    setError('')
    onChange({
      ...value,
      endpoint: next.endpoint,
      model: next.defaultModel
    })
  }

  return (
    <>
      <label>
        Provedor em nuvem
        <select
          aria-label="Provedor em nuvem"
          value={selected.id}
          onChange={(e) => selectProvider(e.target.value as CloudProviderId)}
        >
          {cloudList.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} {p.configured ? '✓' : ''}
            </option>
          ))}
        </select>
      </label>
      <p>
        {selected.description}{' '}
        <a href={selected.docsUrl} target="_blank" rel="noreferrer">
          Obter chave
        </a>
      </p>
      <label>
        Chave da API {selected.shortName}{' '}
        {selected.configured ? '(configurada ✓)' : '(não configurada)'}
        <div style={{ display: 'flex', gap: 6 }}>
          <input
            type="password"
            autoComplete="off"
            aria-label={`Chave da API ${selected.shortName}`}
            value={apiKeyDraft}
            placeholder={
              selected.configured
                ? '•••••••• (cole nova chave para substituir)'
                : selected.keyPlaceholder
            }
            onChange={(e) => setApiKeyDraft(e.target.value)}
          />
          <button
            type="button"
            className="btn secondary"
            disabled={savingKey || !apiKeyDraft.trim()}
            onClick={async () => {
              setSavingKey(true)
              setError('')
              setFeedback('')
              try {
                await ai.saveCloudKey(selected.id, apiKeyDraft.trim())
                setApiKeyDraft('')
                setFeedback(`Chave de ${selected.shortName} salva localmente.`)
              } catch (err) {
                setError(err instanceof Error ? err.message : 'Falha ao salvar a chave.')
              } finally {
                setSavingKey(false)
              }
            }}
          >
            {savingKey ? 'Salvando…' : 'Salvar chave'}
          </button>
          {selected.localConfigured && (
            <button
              type="button"
              className="btn quiet"
              disabled={savingKey}
              onClick={async () => {
                setSavingKey(true)
                setError('')
                setFeedback('')
                try {
                  await ai.saveCloudKey(selected.id, '')
                  setFeedback(`Chave de ${selected.shortName} removida.`)
                } catch (err) {
                  setError(err instanceof Error ? err.message : 'Falha ao remover a chave.')
                } finally {
                  setSavingKey(false)
                }
              }}
            >
              Remover
            </button>
          )}
        </div>
      </label>
      <label className="ai-check">
        <input
          type="checkbox"
          checked={value.consent}
          onChange={(e) =>
            onChange({ ...value, endpoint: selected.endpoint, consent: e.target.checked })
          }
        />
        Autorizo o envio de mensagens e contexto selecionado para {selected.name}.
      </label>
      <label>
        Modelo ({selected.shortName})
        <select
          aria-label={`Modelo ${selected.shortName}`}
          value={value.model || selected.defaultModel}
          onChange={(e) =>
            onChange({ ...value, endpoint: selected.endpoint, model: e.target.value })
          }
        >
          {modelOptions.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Ou informe o ID exato do modelo
        <input
          aria-label="ID do modelo em nuvem"
          value={value.model}
          placeholder={selected.defaultModel}
          onChange={(e) =>
            onChange({ ...value, endpoint: selected.endpoint, model: e.target.value.trim() })
          }
        />
      </label>
      <button
        type="button"
        className="btn secondary"
        disabled={loading || !selected.configured}
        onClick={async () => {
          setLoading(true)
          setError('')
          setFeedback('')
          try {
            const res = await ai.testCloudProvider(selected.id)
            const names = res.models.map((m) => m.name)
            setModels(names)
            if (!value.model && names[0]) {
              onChange({ ...value, endpoint: selected.endpoint, model: names[0] })
            }
            setFeedback(`Conexão OK com ${selected.shortName} · ${names.length} modelo(s).`)
          } catch (err) {
            setError(
              err instanceof Error ? err.message : `Falha ao testar ${selected.shortName}.`
            )
          } finally {
            setLoading(false)
          }
        }}
      >
        {loading ? 'Testando…' : 'Testar conexão e listar modelos'}
      </button>
      {feedback && <p role="status">{feedback}</p>}
      {error && <p role="alert">{error}</p>}
      <label className="ai-check">
        <input
          type="checkbox"
          checked={value.historyEnabled}
          onChange={(e) => onChange({ ...value, historyEnabled: e.target.checked })}
        />
        Salvar histórico de IA neste CatHub.
      </label>
    </>
  )
}

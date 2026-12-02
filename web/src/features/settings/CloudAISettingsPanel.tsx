import { useEffect, useState } from 'react'
import {
  Bot,
  Check,
  CheckCircle2,
  Cloud,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  MessageSquare,
  Power,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2
} from 'lucide-react'
import { describeActiveProvider, useAI } from '../ai/AIContext'
import type { CloudProviderId, CloudProviderStatus, PromptMode } from '../ai/AIContext'
import { ModelManagerLauncher } from '../ai/ModelManagerLauncher'

type AITab = 'cloud' | 'local' | 'behavior'

const PROMPT_MODES: Array<{ id: PromptMode; label: string; desc: string }> = [
  { id: 'unrestricted', label: 'Livre', desc: 'Conversa aberta e direta, sem restrições extras de estilo.' },
  { id: 'standard', label: 'Padrão', desc: 'Equilíbrio ideal para estudos, resumos e perguntas gerais.' },
  { id: 'coding', label: 'Código', desc: 'Respostas técnicas, exemplos limpos e foco em programação.' },
  { id: 'tutor', label: 'Tutor', desc: 'Explica passo a passo e estimula aprendizado ativo.' }
]

export function CloudAISettingsPanel({
  onOpenAIAdmin,
  onClose
}: {
  onOpenAIAdmin: () => void
  onClose: () => void
}) {
  const ai = useAI()
  const [tab, setTab] = useState<AITab>('cloud')
  const [selectedId, setSelectedId] = useState<CloudProviderId>('gemini')
  const [apiKeyInput, setApiKeyInput] = useState('')
  const [showKey, setShowKey] = useState(false)
  const [modelDraft, setModelDraft] = useState('')
  const [consentDraft, setConsentDraft] = useState(true)
  const [historyDraft, setHistoryDraft] = useState(true)
  const [fetchedModels, setFetchedModels] = useState<Partial<Record<CloudProviderId, string[]>>>({})
  const [busyAction, setBusyAction] = useState<'save-key' | 'clear-key' | 'test' | 'activate' | 'off' | null>(null)
  const [feedback, setFeedback] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!ai.info) {
      void ai.refresh().catch(() => {})
    }
  }, [ai])

  const providers = ai.info?.cloudProviders || []
  const activeSummary = describeActiveProvider(ai.info)

  // Auto-select the currently active cloud provider when info first arrives
  useEffect(() => {
    if (!ai.info) return
    const activeCloud = ai.info.cloudProviders?.find((p) => p.active)
    if (activeCloud) {
      setSelectedId(activeCloud.id)
      setModelDraft(ai.info.settings.model || activeCloud.defaultModel)
      setConsentDraft(ai.info.settings.consent)
      setHistoryDraft(ai.info.settings.historyEnabled)
    } else if (!modelDraft) {
      const gemini = ai.info.cloudProviders?.find((p) => p.id === 'gemini')
      if (gemini) setModelDraft(gemini.defaultModel)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ai.info?.settings.mode, ai.info?.settings.endpoint])

  const selected: CloudProviderStatus | null =
    providers.find((p) => p.id === selectedId) || providers[0] || null

  const selectProvider = (provider: CloudProviderStatus) => {
    setSelectedId(provider.id)
    setApiKeyInput('')
    setShowKey(false)
    setFeedback('')
    setError('')
    const currentModel =
      provider.active && ai.info?.settings.model ? ai.info.settings.model : provider.defaultModel
    setModelDraft(currentModel)
    setConsentDraft(provider.active ? Boolean(ai.info?.settings.consent) : true)
    setHistoryDraft(ai.info?.settings.historyEnabled ?? true)
  }

  const modelOptions = selected
    ? [
        ...new Set([
          ...(modelDraft ? [modelDraft] : []),
          ...(fetchedModels[selected.id] || []),
          ...selected.suggestedModels
        ])
      ]
    : []

  const ensureKeySaved = async (provider: CloudProviderStatus) => {
    if (apiKeyInput.trim()) {
      await ai.saveCloudKey(provider.id, apiKeyInput.trim())
      setApiKeyInput('')
      setShowKey(false)
      return true
    }
    return provider.configured
  }

  const handleSaveKey = async () => {
    if (!selected || !apiKeyInput.trim()) return
    setBusyAction('save-key')
    setError('')
    setFeedback('')
    try {
      await ai.saveCloudKey(selected.id, apiKeyInput.trim())
      setApiKeyInput('')
      setShowKey(false)
      setFeedback(`Chave de API do ${selected.name} salva com segurança no seu dispositivo.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível salvar a chave de API.')
    } finally {
      setBusyAction(null)
    }
  }

  const handleClearKey = async () => {
    if (!selected) return
    setBusyAction('clear-key')
    setError('')
    setFeedback('')
    try {
      await ai.saveCloudKey(selected.id, '')
      setFeedback(`Chave local do ${selected.name} removida.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover a chave.')
    } finally {
      setBusyAction(null)
    }
  }

  const handleTestConnection = async () => {
    if (!selected) return
    setBusyAction('test')
    setError('')
    setFeedback('')
    try {
      const hasKey = await ensureKeySaved(selected)
      if (!hasKey) {
        setError(`Cole sua chave de API do ${selected.name} antes de testar a conexão.`)
        return
      }
      const res = await ai.testCloudProvider(selected.id)
      const names = res.models.map((m) => m.name)
      setFetchedModels((prev) => ({ ...prev, [selected.id]: names }))
      if (!modelDraft && names[0]) setModelDraft(names[0])
      setFeedback(`Conexão verificada com ${selected.name} · ${names.length} modelo(s) disponível(is).`)
    } catch (err) {
      setError(err instanceof Error ? err.message : `Falha ao conectar em ${selected.name}.`)
    } finally {
      setBusyAction(null)
    }
  }

  const handleActivate = async () => {
    if (!selected) return
    setBusyAction('activate')
    setError('')
    setFeedback('')
    try {
      const hasKey = await ensureKeySaved(selected)
      if (!hasKey) {
        setError(`Informe e salve sua chave de API do ${selected.name} para ativar.`)
        return
      }
      if (!consentDraft) {
        setError(`Marque a autorização de envio para ativar ${selected.name}.`)
        return
      }
      const chosenModel = modelDraft.trim() || selected.defaultModel
      await ai.save({
        mode: selected.mode,
        endpoint: selected.endpoint,
        model: chosenModel,
        consent: true,
        historyEnabled: historyDraft
      })
      setModelDraft(chosenModel)
      setFeedback(`${selected.name} ativado com o modelo ${chosenModel}.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : `Não foi possível ativar ${selected.name}.`)
    } finally {
      setBusyAction(null)
    }
  }

  const handleDisableAI = async () => {
    setBusyAction('off')
    setError('')
    setFeedback('')
    try {
      await ai.save({
        mode: 'OFF',
        endpoint: '',
        model: '',
        consent: false,
        historyEnabled: false
      })
      setFeedback('IA desligada. Suas chaves salvas continuam guardadas para uso futuro.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível desligar a IA.')
    } finally {
      setBusyAction(null)
    }
  }

  return (
    <div className="usm-stack">
      {/* Active AI status summary */}
      <section className={`usm-ai-hero ${activeSummary.active ? 'is-active' : ''}`}>
        <div className="usm-ai-hero-info">
          <span className="usm-ai-status-dot" aria-hidden="true" />
          <div>
            <strong>
              {activeSummary.active
                ? `${activeSummary.label} ativo`
                : 'IA desligada no momento'}
            </strong>
            <small>
              {activeSummary.active
                ? `Modelo: ${activeSummary.model || 'não selecionado'} · Pronto no Chat, Editor e OCR`
                : 'Conecte o Google Gemini, outra API em nuvem ou Ollama local abaixo.'}
            </small>
          </div>
        </div>
        <div className="usm-ai-hero-actions">
          {activeSummary.active && ai.onOpenFullChat && (
            <button
              type="button"
              className="btn primary"
              onClick={() => {
                onClose()
                ai.onOpenFullChat?.()
              }}
            >
              <MessageSquare size={14} /> Abrir Chat
            </button>
          )}
          {activeSummary.active && (
            <button
              type="button"
              className="btn quiet"
              disabled={busyAction !== null}
              onClick={() => void handleDisableAI()}
            >
              <Power size={14} /> Desligar
            </button>
          )}
        </div>
      </section>

      {/* Sub-navigation */}
      <div className="usm-subtabs" role="tablist" aria-label="Tipo de configuração de IA">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'cloud'}
          className={`usm-subtab ${tab === 'cloud' ? 'active' : ''}`}
          onClick={() => setTab('cloud')}
        >
          <Cloud size={15} /> IAs em Nuvem (API)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'local'}
          className={`usm-subtab ${tab === 'local' ? 'active' : ''}`}
          onClick={() => setTab('local')}
        >
          <Cpu size={15} /> IA Local (Ollama)
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'behavior'}
          className={`usm-subtab ${tab === 'behavior' ? 'active' : ''}`}
          onClick={() => setTab('behavior')}
        >
          <Sliders size={15} /> Comportamento
        </button>
      </div>

      {tab === 'cloud' && (
        <>
          <section className="usm-card">
            <div className="usm-row-between">
              <h4>
                <Sparkles size={15} /> Provedores em Nuvem
              </h4>
              <span className="usm-hint">Chaves salvas apenas localmente neste computador</span>
            </div>
            {!providers.length ? (
              <p className="empty-mini">Carregando provedores de IA em nuvem…</p>
            ) : (
              <div className="usm-cloud-grid" role="listbox" aria-label="Escolha o provedor em nuvem">
                {providers.map((provider) => {
                  const isSelected = selected?.id === provider.id
                  return (
                    <button
                      key={provider.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`usm-cloud-tile ${isSelected ? 'selected' : ''} ${provider.active ? 'active' : ''}`}
                      onClick={() => selectProvider(provider)}
                    >
                      <div className="usm-cloud-tile-top">
                        <strong>{provider.shortName}</strong>
                        {provider.active ? (
                          <span className="usm-pill is-live">Ativo</span>
                        ) : provider.configured ? (
                          <span className="usm-pill is-ready">Chave salva</span>
                        ) : (
                          <span className="usm-pill">Configurar</span>
                        )}
                      </div>
                      <small>{provider.name}</small>
                    </button>
                  )
                })}
              </div>
            )}
          </section>

          {selected && (
            <section className="usm-card">
              <div className="usm-row-between">
                <div>
                  <h4>
                    <KeyRound size={15} /> {selected.name}
                  </h4>
                  <p className="usm-hint">{selected.description}</p>
                </div>
                <a
                  href={selected.docsUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="btn quiet usm-external-link"
                >
                  Obter chave <ExternalLink size={13} />
                </a>
              </div>

              <div className="usm-field-row">
                <div className="usm-row-between">
                  <span className="usm-field-label">Chave da API ({selected.shortName})</span>
                  {selected.configured && (
                    <span className="usm-key-status">
                      <CheckCircle2 size={13} />{' '}
                      {selected.localConfigured
                        ? 'Salva localmente'
                        : 'Configurada via ambiente'}
                    </span>
                  )}
                </div>
                <div className="usm-key-row">
                  <div className="usm-key-input-wrap">
                    <input
                      type={showKey ? 'text' : 'password'}
                      autoComplete="off"
                      aria-label={`Chave de API ${selected.name}`}
                      value={apiKeyInput}
                      placeholder={
                        selected.configured
                          ? '•••••••••••• (cole uma nova chave para substituir)'
                          : selected.keyPlaceholder
                      }
                      onChange={(e) => setApiKeyInput(e.target.value)}
                    />
                    <button
                      type="button"
                      className="usm-key-eye"
                      aria-label={showKey ? 'Ocultar chave' : 'Mostrar chave'}
                      onClick={() => setShowKey((v) => !v)}
                    >
                      {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={busyAction !== null || !apiKeyInput.trim()}
                    onClick={() => void handleSaveKey()}
                  >
                    {busyAction === 'save-key' ? (
                      <LoaderCircle size={14} className="spin" />
                    ) : (
                      <Check size={14} />
                    )}{' '}
                    Salvar chave
                  </button>
                  {selected.localConfigured && (
                    <button
                      type="button"
                      className="btn quiet"
                      title="Remover chave salva localmente"
                      disabled={busyAction !== null}
                      onClick={() => void handleClearKey()}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              </div>

              <div className="usm-form-grid">
                <label>
                  Modelo sugerido / detectado
                  <select
                    aria-label={`Modelo ${selected.name}`}
                    value={modelOptions.includes(modelDraft) ? modelDraft : ''}
                    onChange={(e) => {
                      if (e.target.value) setModelDraft(e.target.value)
                    }}
                  >
                    <option value="">Selecione um modelo</option>
                    {modelOptions.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  ID exato do modelo (opcional)
                  <input
                    aria-label="ID personalizado do modelo"
                    value={modelDraft}
                    placeholder={selected.defaultModel}
                    onChange={(e) => setModelDraft(e.target.value.trim())}
                  />
                </label>
              </div>

              <label className="usm-check">
                <input
                  type="checkbox"
                  checked={consentDraft}
                  onChange={(e) => setConsentDraft(e.target.checked)}
                />
                <span>
                  Autorizo o envio de mensagens, imagens e trechos selecionados para{' '}
                  <strong>{selected.name}</strong>.
                </span>
              </label>

              <label className="usm-check">
                <input
                  type="checkbox"
                  checked={historyDraft}
                  onChange={(e) => setHistoryDraft(e.target.checked)}
                />
                <span>Salvar histórico de conversas de IA neste CatHub.</span>
              </label>

              {feedback && (
                <p role="status" className="settings-feedback">
                  {feedback}
                </p>
              )}
              {error && (
                <p role="alert" className="settings-feedback is-error">
                  {error}
                </p>
              )}

              <div className="usm-ai-actions-bar">
                <button
                  type="button"
                  className="btn primary"
                  disabled={
                    busyAction !== null ||
                    !consentDraft ||
                    (!selected.configured && !apiKeyInput.trim())
                  }
                  onClick={() => void handleActivate()}
                >
                  {busyAction === 'activate' ? (
                    <LoaderCircle size={15} className="spin" />
                  ) : (
                    <Sparkles size={15} />
                  )}{' '}
                  {selected.active ? `Atualizar ${selected.shortName}` : `Ativar ${selected.shortName}`}
                </button>
                <button
                  type="button"
                  className="btn secondary"
                  disabled={
                    busyAction !== null || (!selected.configured && !apiKeyInput.trim())
                  }
                  onClick={() => void handleTestConnection()}
                >
                  {busyAction === 'test' ? (
                    <LoaderCircle size={15} className="spin" />
                  ) : (
                    <RefreshCw size={15} />
                  )}{' '}
                  Testar e listar modelos
                </button>
              </div>
            </section>
          )}
        </>
      )}

      {tab === 'local' && (
        <section className="usm-card">
          <h4>
            <Cpu size={15} /> Runtime Local (Ollama / LM Studio / llama.cpp)
          </h4>
          <p className="usm-hint">
            Execute modelos 100% offline na sua própria máquina, sem enviar dados para servidores externos.
          </p>
          <ModelManagerLauncher onAssistantOpen={onClose} />
          <div style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn secondary"
              onClick={() => {
                onClose()
                onOpenAIAdmin()
              }}
            >
              <Bot size={15} /> Abrir Central de IA Local
            </button>
          </div>
        </section>
      )}

      {tab === 'behavior' && (
        <section className="usm-card">
          <h4>
            <Sliders size={15} /> Estilo padrão das respostas
          </h4>
          <p className="usm-hint">
            Define como o CatHub AI responde por padrão no Chat e nas ações rápidas do editor.
          </p>
          <div className="usm-mode-cards">
            {PROMPT_MODES.map(({ id, label, desc }) => (
              <button
                key={id}
                type="button"
                className={`usm-mode-card ${ai.chatMode === id ? 'active' : ''}`}
                onClick={() => ai.setChatMode(id)}
              >
                <strong>{label}</strong>
                <small>{desc}</small>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

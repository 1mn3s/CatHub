import { CloudProviderInlineSettings, GeminiSettings } from './GeminiSettings'
import { useEffect, useId, useRef, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FilePlus2,
  FileText,
  Globe,
  LoaderCircle,
  Maximize2,
  MessageSquarePlus,
  Paperclip,
  Pencil,
  PlugZap,
  RefreshCw,
  Send,
  Settings as SettingsIcon,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  X
} from 'lucide-react'
import { api, download } from '../../api'
import { Dialog } from '../../components/Dialog'
import { describeActiveProvider, isActiveAIMode, useAI } from './AIContext'
import type { ChatSource, ModelProfile, Settings } from './AIContext'
import { MarkdownMessage } from './MarkdownMessage'
import { useChatAutoScroll } from './useChatAutoScroll'
import './ai.css'
import { ModelManagerLauncher } from './ModelManagerLauncher'

const off: Settings = {
  mode: 'OFF',
  endpoint: '',
  model: '',
  consent: false,
  historyEnabled: false
}
const labels = {
  correct: 'Corrigir',
  summarize: 'Resumir',
  explain: 'Explicar',
  translate: 'Traduzir'
}
function describeRequest(value: string) {
  try {
    const data = JSON.parse(value)
    const message = Array.isArray(data.messages)
      ? [...data.messages].reverse().find((item: { role?: string }) => item.role === 'user')
      : null
    return [
      labels[data.action as keyof typeof labels] || 'Conversa',
      typeof message?.content === 'string' ? message.content : '',
      typeof data.selection === 'string' && data.selection
        ? `Trecho autorizado:\n${data.selection}`
        : ''
    ]
      .filter(Boolean)
      .join('\n\n')
  } catch {
    return value
  }
}

function defaultProfile(model: string): ModelProfile {
  return {
    model,
    promptMode: 'standard',
    keepAlive: '5m',
    systemPrompt: '',
    temperature: 0.55,
    topP: 0.9,
    repeatPenalty: 1.15,
    numCtx: 4096,
    numPredict: 2048,
    think: false
  }
}

const profilePresets = [
  { id: 'code', label: 'Preciso / Código', temperature: 0.25, topP: 0.85, repeatPenalty: 1.15 },
  { id: 'balanced', label: 'Equilibrado', temperature: 0.55, topP: 0.9, repeatPenalty: 1.15 },
  { id: 'creative', label: 'Criativo', temperature: 0.85, topP: 0.95, repeatPenalty: 1.1 }
]

const isTinyModel = (model: string) => /(^|[:_-])(0\.\d+|1(\.0)?)b\b/i.test(model)

function deriveNoteTitle(markdown: string, fallback: string) {
  const firstHeading = markdown.match(/^#{1,3}\s+(.+)$/m)?.[1]?.trim()
  if (firstHeading) return firstHeading.slice(0, 80)
  const firstLine = markdown
    .split('\n')
    .map((line) => line.replace(/[*_`>#-]/g, '').trim())
    .find(Boolean)
  return (firstLine || fallback || 'Nota da CatHub AI').slice(0, 80)
}

function SourceChips({
  sources,
  onOpenPage
}: {
  sources: ChatSource[]
  onOpenPage?: (id: string) => void
}) {
  if (!sources.length) return null
  const readWebSources = sources.filter(src => src.origin === 'web' && src.web?.readStatus === 'page' && src.snippet)
  return (
    <div className="ai-sources" aria-label="Fontes usadas">
      <span className="ai-sources-label">Fontes:</span>
      {sources.map((src) =>
        src.url && (src.origin === 'web' || src.url.startsWith('/api/')) ? (
          <a
            key={src.id}
            href={src.url}
            target="_blank"
            rel="noopener noreferrer"
            className="ai-source-chip is-web"
            title={src.snippet || src.url}
          >
            {src.origin === 'web' ? <Globe size={12} aria-hidden="true" /> : <FileText size={12} aria-hidden="true" />}
            <span>{src.title}</span>
            {src.web && (
              <span className={`ai-source-badge ${src.web.readStatus === 'page' ? 'is-page' : 'is-snippet'}`}>
                {src.web.readStatus === 'page' ? 'trechos lidos' : 'só busca'}
              </span>
            )}
            <ExternalLink size={10} aria-hidden="true" />
          </a>
        ) : (
          <button
            key={src.id}
            type="button"
            className="ai-source-chip"
            title={src.snippet || src.excerpt || src.title}
            onClick={() => onOpenPage?.(src.pageId || src.id)}
          >
            <FileText size={12} aria-hidden="true" />
            <span>{src.title}</span>
          </button>
        )
      )}
      {sources.filter(src => src.retrieval).map(src => (
        <a key={`occurrences-${src.id}`} className="ai-source-chip"
          href={`/api/ai/sources/${encodeURIComponent(src.id)}/occurrences?query=${encodeURIComponent(src.retrieval!.query)}`}
          target="_blank" rel="noopener noreferrer"
          title={`${src.retrieval!.includedPassages} de ${src.retrieval!.totalPassages} trechos enviados à IA. Busca em ${src.retrieval!.searchedCharacters.toLocaleString('pt-BR')} caracteres.`}>
          Ver ocorrências ({src.retrieval!.occurrences})
        </a>
      ))}
      {readWebSources.length > 0 && (
        <details className="ai-web-evidence">
          <summary>Ver trechos lidos ({readWebSources.length})</summary>
          <div className="ai-web-evidence-list">
            {readWebSources.map(src => (
              <article key={`ev-${src.id}`} className="ai-web-evidence-item">
                <a href={src.url} target="_blank" rel="noopener noreferrer"><strong>{src.title}</strong></a>
                <pre>{src.snippet}</pre>
              </article>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}

export function AIPanel() {
  const ai = useAI()
  const titleId = useId()
  const { prompt, setPrompt } = ai
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const probe = useRef<AbortController | null>(null)
  useEffect(() => () => probe.current?.abort(), [])
  const threadRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [draft, setDraft] = useState<Settings>(off)
  const [models, setModels] = useState<string[]>([])
  const [working, setWorking] = useState(false)
  const [savedHistory, setSavedHistory] = useState<Array<{
    id: string
    prompt: string
    response: string
    model: string
    createdAt: string
  }> | null>(null)
  const [language, setLanguage] = useState('português')
  const [optionsOpen, setOptionsOpen] = useState(false)
  const [configOpen, setConfigOpen] = useState(true)
  const [profileDraft, setProfileDraft] = useState<ModelProfile>(defaultProfile(''))
  const [confirmApply, setConfirmApply] = useState(false)
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null)
  const [dismissTinyTip, setDismissTinyTip] = useState(false)
  const [mobile, setMobile] = useState(() => matchMedia('(max-width: 840px)').matches)

  useEffect(() => {
    const query = matchMedia('(max-width: 840px)')
    const update = () => setMobile(query.matches)
    query.addEventListener('change', update)
    return () => query.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    if (!ai.info) return
    setDraft(ai.info.settings)
    const needsSetup = ai.info.settings.mode === 'OFF' || !ai.info.settings.model
    setOptionsOpen(needsSetup)
    setConfigOpen(needsSetup)
  }, [ai.info])

  useEffect(() => {
    if (ai.selection) {
      setOptionsOpen(false)
    }
  }, [ai.selection])

  useEffect(() => {
    if (ai.installedModels.length) {
      setModels((prev) => [...new Set([...ai.installedModels, ...prev])])
    }
  }, [ai.installedModels])

  useEffect(() => {
    const currentModel = ai.info?.settings.model || ''
    if (!currentModel) return
    setProfileDraft({ ...defaultProfile(currentModel), ...(ai.profile || {}) })
  }, [ai.profile, ai.info?.settings.model])

  useEffect(() => {
    setConfirmApply(false)
  }, [ai.selection, ai.answer])

  useChatAutoScroll(threadRef, ai.messages.length, ai.answer, ai.busy, optionsOpen)

  async function work(task: () => Promise<unknown>) {
    setWorking(true)
    ai.setError('')
    try {
      await task()
    } catch (error) {
      if (mounted.current)
        ai.setError(error instanceof Error ? error.message : 'Falha ao concluir a operação.')
    } finally {
      if (mounted.current) setWorking(false)
    }
  }

  async function refreshModelList() {
    probe.current?.abort()
    probe.current = new AbortController()
    const result = await api<{ models: { name: string }[] }>('/ai/models', {
      signal: probe.current.signal
    })
    const names = result.models.map((model) => model.name)
    setModels(names)
    ai.setInstalledModels(names)
    if (!names.length) {
      ai.setError(
        'Conectado, mas nenhum modelo local permitido está instalado. Abra IA · Modelos para escolher e baixar um modelo.'
      )
    }
    return names
  }

  const enabled = isActiveAIMode(ai.info?.settings.mode)
  const activeProvider = describeActiveProvider(ai.info)
  const currentModel = ai.info?.settings.model || ''
  const readyToChat =
    enabled && !!ai.info?.settings.consent && !!currentModel && !ai.busy && !working
  const availableModels = [
    ...new Set([...(draft.model ? [draft.model] : []), ...ai.installedModels, ...models])
  ]

  const submitPrompt = () => {
    if (!readyToChat || (!prompt.trim() && !ai.selection && !ai.attachedFiles.length)) return
    void ai.generate(prompt, language)
  }

  const handleCopyMessage = (text: string, index: number) => {
    void navigator.clipboard?.writeText(text).then(() => {
      if (!mounted.current) return
      setCopiedIndex(index)
      window.setTimeout(() => {
        if (mounted.current) setCopiedIndex((current) => (current === index ? null : current))
      }, 1600)
    })
  }

  const handleRenameConversation = () => {
    if (!ai.activeConversationId) return
    const current = ai.conversations.find((c) => c.id === ai.activeConversationId)
    const next = window.prompt('Novo título da conversa:', current?.title || '')
    if (next && next.trim()) {
      void work(() => ai.renameConversation(ai.activeConversationId!, next))
    }
  }

  const handleDeleteConversation = () => {
    if (!ai.activeConversationId) return
    if (window.confirm('Excluir esta conversa salva permanentemente?')) {
      void work(() => ai.deleteConversation(ai.activeConversationId!))
    }
  }

  const showStreamingPreview = Boolean(ai.answer && (ai.busy || ai.selection))

  const content = (
    <>
      <header className="ai-heading">
        <div>
          <Bot size={19} aria-hidden="true" />
          <h2 id={titleId}>CatHub AI</h2>
        </div>
        <div className="ai-header-actions">
          {enabled && !optionsOpen && (
            <button
              type="button"
              className="icon-btn"
              title="Nova conversa"
              aria-label="Nova conversa"
              disabled={ai.busy || working}
              onClick={ai.newConversation}
            >
              <MessageSquarePlus size={16} />
            </button>
          )}
          <button
            type="button"
            className={`icon-btn ${optionsOpen ? 'active-action' : ''}`}
            title={optionsOpen ? 'Voltar ao Mini Chat' : 'Opções rápidas'}
            aria-label="Opções do CatHub AI"
            aria-pressed={optionsOpen}
            onClick={() => setOptionsOpen((v) => !v)}
          >
            <SlidersHorizontal size={16} />
          </button>
          {ai.onOpenAIAdmin && (
            <button
              type="button"
              className="icon-btn"
              title="Administrar IA local (Modelos, GGUF e Modo Livre)"
              aria-label="Administrar IA local"
              onClick={() => {
                ai.setOpen(false)
                ai.onOpenAIAdmin?.('models')
              }}
            >
              <SettingsIcon size={16} />
            </button>
          )}
          {ai.onOpenFullChat && (
            <button
              type="button"
              className="icon-btn"
              title="Abrir Chat em tela cheia"
              aria-label="Abrir Chat em tela cheia"
              onClick={() => {
                ai.setOpen(false)
                ai.onOpenFullChat?.()
              }}
            >
              <Maximize2 size={16} />
            </button>
          )}
          {ai.busy && (
            <button
              type="button"
              className="icon-btn"
              aria-label="Interromper geração"
              onClick={ai.cancel}
            >
              <Square size={15} />
            </button>
          )}
          <button
            type="button"
            className="icon-btn"
            aria-label="Recolher CatHub AI"
            onClick={() => ai.setOpen(false)}
          >
            <X size={18} />
          </button>
        </div>
      </header>

      <div className={`ai-mini-strip ${enabled ? 'is-local' : ''}`}>
        <span className="ai-mini-dot" />
        <span className="ai-mini-status">
          {!ai.info
            ? 'Consultando configuração…'
            : enabled
              ? `${activeProvider.label} · ${currentModel || 'modelo não selecionado'}`
              : 'OFF · IA desligada'}
        </span>
      </div>

      {optionsOpen ? (
        <div className="ai-panel-scroll ai-options-view">
          {enabled && currentModel && (
            <button
              type="button"
              className="ai-back-chat"
              onClick={() => setOptionsOpen(false)}
            >
              <ArrowLeft size={14} /> Voltar ao Mini Chat
            </button>
          )}

          {!ai.info && !ai.error && <p role="status">Carregando preferências…</p>}

          {ai.info && !enabled && (
            <div className="ai-quick-connect">
              <p>Conecte seu modelo local.</p>
              <button
                type="button"
                className="btn primary"
                disabled={working || !ai.info.endpoints.length}
                onClick={() => void work(() => ai.quickConnectLocal())}
              >
                <PlugZap size={16} /> Conectar Ollama local
              </button>
            </div>
          )}

          {enabled && (
            <div className="ai-toolbar-stack">
              <div className="ai-bar-row">
                <select
                  aria-label="Conversa ativa"
                  value={ai.activeConversationId || ''}
                  disabled={ai.busy || working}
                  onChange={(e) =>
                    void work(async () => {
                      await ai.selectConversation(e.target.value)
                      setOptionsOpen(false)
                    })
                  }
                >
                  <option value="">Nova conversa</option>
                  {ai.conversations.map((conv) => (
                    <option key={conv.id} value={conv.id}>
                      {conv.title} ({conv.messageCount})
                    </option>
                  ))}
                </select>
                {ai.activeConversationId && (
                  <>
                    <button
                      type="button"
                      className="icon-btn sm"
                      title="Renomear conversa"
                      aria-label="Renomear conversa"
                      disabled={ai.busy || working}
                      onClick={handleRenameConversation}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn sm"
                      title="Excluir conversa"
                      aria-label="Excluir conversa"
                      disabled={ai.busy || working}
                      onClick={handleDeleteConversation}
                    >
                      <Trash2 size={14} />
                    </button>
                  </>
                )}
              </div>

              <div className="ai-bar-row">
                <select
                  aria-label="Trocar modelo ativo"
                  value={currentModel}
                  disabled={ai.busy || working}
                  onChange={(e) => {
                    const nextModel = e.target.value
                    if (nextModel) void work(() => ai.switchModel(nextModel))
                  }}
                >
                  {!currentModel && <option value="">Selecione um modelo</option>}
                  {availableModels.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="icon-btn sm"
                  title="Atualizar modelos instalados"
                  aria-label="Atualizar modelos instalados"
                  disabled={ai.busy || working}
                  onClick={() => void work(refreshModelList)}
                >
                  <RefreshCw size={14} />
                </button>
              </div>
            </div>
          )}

          {enabled && currentModel && (
            <form
              className="ai-profile-card"
              onSubmit={(event) => {
                event.preventDefault()
                void work(() => ai.saveProfile({ ...profileDraft, model: currentModel }))
              }}
            >
              <div className="ai-presets-row" role="group" aria-label="Estilo de resposta">
                {profilePresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`ai-preset-btn ${
                      Math.abs(profileDraft.temperature - preset.temperature) < 0.05
                        ? 'is-active'
                        : ''
                    }`}
                    onClick={() =>
                      setProfileDraft((p) => ({
                        ...p,
                        temperature: preset.temperature,
                        topP: preset.topP,
                        repeatPenalty: preset.repeatPenalty
                      }))
                    }
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="ai-profile-grid">
                <label>
                  Temperatura ({profileDraft.temperature.toFixed(2)})
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={profileDraft.temperature}
                    onChange={(e) =>
                      setProfileDraft((p) => ({ ...p, temperature: Number(e.target.value) }))
                    }
                  />
                </label>
                <label>
                  Anti-repetição ({profileDraft.repeatPenalty.toFixed(2)})
                  <input
                    type="range"
                    min={1}
                    max={1.5}
                    step={0.05}
                    value={profileDraft.repeatPenalty}
                    onChange={(e) =>
                      setProfileDraft((p) => ({ ...p, repeatPenalty: Number(e.target.value) }))
                    }
                  />
                </label>
                <label>
                  Contexto
                  <input
                    type="number"
                    min={1024}
                    max={32768}
                    step={512}
                    value={profileDraft.numCtx}
                    onChange={(e) =>
                      setProfileDraft((p) => ({ ...p, numCtx: Number(e.target.value) || 4096 }))
                    }
                  />
                </label>
                <label>
                  Limite resposta
                  <input
                    type="number"
                    min={128}
                    max={8192}
                    step={128}
                    value={profileDraft.numPredict}
                    onChange={(e) =>
                      setProfileDraft((p) => ({
                        ...p,
                        numPredict: Number(e.target.value) || 2048
                      }))
                    }
                  />
                </label>
              </div>
              <label className="ai-check">
                <input
                  type="checkbox"
                  checked={profileDraft.think}
                  onChange={(e) => setProfileDraft((p) => ({ ...p, think: e.target.checked }))}
                />
                Modo de raciocínio estendido (Qwen3 / DeepSeek-R1)
              </label>
              <label className="ai-profile-prompt">
                Instrução personalizada
                <textarea
                  rows={2}
                  maxLength={2000}
                  placeholder="Instruções opcionais…"
                  value={profileDraft.systemPrompt}
                  onChange={(e) =>
                    setProfileDraft((p) => ({ ...p, systemPrompt: e.target.value }))
                  }
                />
              </label>
              <button type="submit" className="btn secondary" disabled={working}>
                Salvar perfil do modelo
              </button>
            </form>
          )}

          <details
            open={configOpen}
            onToggle={(event) => setConfigOpen(event.currentTarget.open)}
            className="ai-config"
          >
            <summary>Configuração e privacidade</summary>
            <form
              className="curr-form"
              onSubmit={(event) => {
                event.preventDefault()
                void work(() => ai.save(draft))
              }}
            >
              <label>
                Modo de IA
                <select
                  aria-label="Modo de IA"
                  value={draft.mode}
                  disabled={working || !ai.info}
                  onChange={(e) => {
                    const nextMode = e.target.value as Settings['mode']
                    const firstCloud = ai.info?.cloudProviders?.find((p) => p.mode === 'CLOUD')
                    setDraft({
                      ...draft,
                      mode: nextMode,
                      consent: false,
                      endpoint:
                        nextMode === 'LOCAL_SERVER'
                          ? ai.info?.endpoints[0] || ''
                          : nextMode === 'CLOUD'
                            ? firstCloud?.endpoint || ''
                            : '',
                      model: nextMode === 'CLOUD' ? firstCloud?.defaultModel || '' : ''
                    })
                    setModels([])
                  }}
                >
                  <option value="OFF">Desligada</option>
                  <option value="GEMINI">Google Gemini (nuvem)</option>
                  <option value="CLOUD">Outras IAs em nuvem (OpenAI, Groq, OpenRouter, DeepSeek)</option>
                  <option value="LOCAL_SERVER">Servidor local (Ollama)</option>
                </select>
              </label>
              {draft.mode === 'GEMINI' && <GeminiSettings value={draft} onChange={setDraft} />}
              {draft.mode === 'CLOUD' && (
                <CloudProviderInlineSettings value={draft} onChange={setDraft} />
              )}
              {draft.mode === 'LOCAL_SERVER' && (
                <>
                  <label>
                    Endpoint aprovado
                    <select
                      aria-label="Endpoint aprovado"
                      value={draft.endpoint}
                      onChange={(e) => {
                        setDraft({ ...draft, endpoint: e.target.value, model: '', consent: false })
                        setModels([])
                      }}
                    >
                      <option value="">Selecione</option>
                      {ai.info?.endpoints.map((endpoint) => (
                        <option key={endpoint}>{endpoint}</option>
                      ))}
                    </select>
                  </label>
                  <label className="ai-check">
                    <input
                      type="checkbox"
                      checked={draft.consent}
                      onChange={(e) => setDraft({ ...draft, consent: e.target.checked })}
                    />
                    Autorizo o envio ao servidor próprio escolhido e confirmei que seu Ollama usa
                    OLLAMA_NO_CLOUD=1.
                  </label>
                  <label className="ai-check">
                    <input
                      type="checkbox"
                      checked={draft.historyEnabled}
                      onChange={(e) => setDraft({ ...draft, historyEnabled: e.target.checked })}
                    />
                    Guardar histórico de IA neste CatHub (opcional, até 50 respostas completas).
                  </label>
                  <label>
                    Modelo instalado
                    <select
                      aria-label="Modelo instalado"
                      value={draft.model}
                      onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                    >
                      <option value="">Selecione um modelo</option>
                      {availableModels.map((name) => (
                        <option key={name}>{name}</option>
                      ))}
                    </select>
                  </label>
                </>
              )}
              <button
                type="submit"
                className="btn secondary"
                disabled={
                  working ||
                  !ai.info ||
                  (draft.mode === 'LOCAL_SERVER' && (!draft.consent || !draft.endpoint)) ||
                  (draft.mode === 'GEMINI' && !draft.consent) ||
                  (draft.mode === 'CLOUD' && (!draft.consent || !draft.endpoint))
                }
              >
                Salvar configuração de IA
              </button>
              {enabled && draft.mode === 'LOCAL_SERVER' && (
                <button
                  type="button"
                  className="btn secondary"
                  disabled={
                    working ||
                    ai.busy ||
                    draft.endpoint !== ai.info?.settings.endpoint ||
                    !draft.consent
                  }
                  onClick={() =>
                    void work(async () => {
                      await refreshModelList()
                      setConfigOpen(true)
                    })
                  }
                >
                  Verificar conexão e listar modelos
                </button>
              )}
              {working && (
                <p role="status">
                  <LoaderCircle size={14} /> Consultando ou salvando…
                </p>
              )}
            </form>
          </details>

          <ModelManagerLauncher />
          {ai.onOpenAIAdmin && (
            <button
              type="button"
              className="btn secondary"
              onClick={() => {
                ai.setOpen(false)
                ai.onOpenAIAdmin?.('models')
              }}
            >
              <Settings2 size={15} /> Abrir Central de IA Local
            </button>
          )}

          <div className="ai-data-actions">
            <button
              type="button"
              disabled={working || ai.busy}
              onClick={() =>
                void work(async () => {
                  const data = await api<{ history: NonNullable<typeof savedHistory> }>(
                    '/ai/export'
                  )
                  if (mounted.current) setSavedHistory(data.history)
                })
              }
            >
              Ver histórico salvo
            </button>
            <button
              type="button"
              disabled={working || ai.busy}
              onClick={() => void work(() => download('/ai/export', 'catstudy-ai.json'))}
            >
              <Download size={14} /> Exportar dados de IA
            </button>
            <button
              type="button"
              disabled={working}
              onClick={() => {
                if (
                  confirm(
                    'Excluir preferências e histórico de IA?'
                  )
                )
                  void work(async () => {
                    await ai.erase()
                    setSavedHistory([])
                  })
              }}
            >
              <Trash2 size={14} /> Excluir dados de IA
            </button>
          </div>

          {savedHistory && (
            <section className="ai-history" aria-label="Histórico salvo de IA">
              <h3>Histórico salvo de IA</h3>
              {!savedHistory.length && <p>Nenhuma resposta salva.</p>}
              {[...savedHistory].reverse().map((record) => (
                <details key={record.id}>
                  <summary>
                    {record.model} · {new Date(record.createdAt).toLocaleString('pt-BR')}
                  </summary>
                  <p>Solicitação autorizada:</p>
                  <pre>{describeRequest(record.prompt)}</pre>
                  <h4>Resposta gerada</h4>
                  <pre>{record.response}</pre>
                </details>
              ))}
              <button type="button" className="ai-clear" onClick={() => setSavedHistory(null)}>
                Recolher histórico
              </button>
            </section>
          )}

          {ai.status && (
            <p role="status" className="ai-status">
              {ai.status}
            </p>
          )}
          {ai.error && (
            <p role="alert" className="ai-error">
              {ai.error}
            </p>
          )}
        </div>
      ) : (
        <div className="ai-mini-shell">
          <div ref={threadRef} className="ai-mini-thread">
            {currentModel && isTinyModel(currentModel) && !dismissTinyTip && (
              <div className="ai-tiny-tip">
                <span>
                  <strong>{currentModel}</strong> é compacto. Use <strong>qwen3:8b</strong> ou{' '}
                  <strong>qwen3:4b</strong> para maior precisão.
                </span>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label="Dispensar aviso"
                  onClick={() => setDismissTinyTip(true)}
                >
                  <X size={13} />
                </button>
              </div>
            )}

            {ai.selection && (
              <section className="ai-selection">
                <h3>{labels[ai.selection.action]} seleção</h3>
                <pre>{ai.selection.text}</pre>
                <p>A seleção será substituída por texto simples somente após confirmação.</p>
                <button type="button" disabled={ai.busy} onClick={() => ai.select(null)}>
                  Descartar seleção
                </button>
                {ai.selection.action === 'translate' && (
                  <label>
                    Idioma de destino
                    <input
                      aria-label="Idioma de destino"
                      maxLength={60}
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                    />
                  </label>
                )}
              </section>
            )}

            <section className="ai-conversation" aria-label="Conversa com CatHub AI">
              {!ai.messages.length && !ai.answer && !ai.selection && (
                <div className="ai-mini-empty">
                  <Bot size={26} aria-hidden="true" />
                  <p>Envie uma mensagem ou anexe um arquivo.</p>
                </div>
              )}

              {ai.messages.map((message, index) => {
                if (
                  showStreamingPreview &&
                  index === ai.messages.length - 1 &&
                  message.role === 'assistant' &&
                  message.content === ai.answer
                ) {
                  return null
                }
                const isAssistant = message.role === 'assistant'
                return (
                  <article key={message.id || index} className={`ai-message ${message.role}`}>
                    <div className="ai-message-head">
                      <strong>{isAssistant ? message.model || 'CatHub AI' : 'Você'}</strong>
                    </div>
                    {isAssistant ? (
                      <>
                        <MarkdownMessage content={message.content} />
                        {message.sources && (
                          <SourceChips sources={message.sources} onOpenPage={ai.onOpenPage} />
                        )}
                        <div className="ai-message-actions">
                          <button
                            type="button"
                            onClick={() => handleCopyMessage(message.content, index)}
                          >
                            {copiedIndex === index ? <Check size={13} /> : <Copy size={13} />}
                            {copiedIndex === index ? 'Copiado' : 'Copiar'}
                          </button>
                          {ai.activePage && ai.onInsertIntoNote && (
                            <button
                              type="button"
                              onClick={() => {
                                if (ai.onInsertIntoNote?.(message.content)) ai.setError('')
                              }}
                            >
                              <Sparkles size={13} /> Inserir na nota
                            </button>
                          )}
                          {ai.onCreateNote && (
                            <button
                              type="button"
                              disabled={working}
                              onClick={() => {
                                const title = deriveNoteTitle(
                                  message.content,
                                  ai.activePage?.title ? `Resumo · ${ai.activePage.title}` : ''
                                )
                                void work(() => ai.onCreateNote!(title, message.content))
                              }}
                            >
                              <FilePlus2 size={13} /> Salvar como nota
                            </button>
                          )}
                        </div>
                      </>
                    ) : (
                      <>
                        {message.attachments && message.attachments.length > 0 && (
                          <div className="ai-mini-files">
                            {message.attachments.map((name) => (
                              <span key={name} className="ai-mini-file-tag">
                                <FileCode2 size={11} aria-hidden="true" />
                                {name}
                              </span>
                            ))}
                          </div>
                        )}
                        <p>{message.content}</p>
                      </>
                    )}
                  </article>
                )
              })}

              {showStreamingPreview && (
                <div className="ai-preview-response">
                  <h3>Prévia</h3>
                  {ai.lastSources.length > 0 && (
                    <SourceChips sources={ai.lastSources} onOpenPage={ai.onOpenPage} />
                  )}
                  <div className="ai-output">
                    <MarkdownMessage content={ai.answer} />
                  </div>
                </div>
              )}

              {ai.status && (
                <p role="status" className="ai-status">
                  {ai.status}
                </p>
              )}
              {ai.error && (
                <p role="alert" className="ai-error">
                  {ai.error}
                </p>
              )}

              {ai.selection && ai.complete && !ai.busy && (
                <div className="ai-apply">
                  <label className="ai-check">
                    <input
                      type="checkbox"
                      checked={confirmApply}
                      onChange={(e) => setConfirmApply(e.target.checked)}
                    />
                    Revisei a prévia e autorizo substituir somente a seleção.
                  </label>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!confirmApply}
                    onClick={() => {
                      if (ai.selection?.apply(ai.answer)) {
                        ai.applied()
                        if (mobile) ai.setOpen(false)
                      } else
                        ai.setError(
                          'O documento mudou ou o editor foi fechado. Selecione o trecho novamente; nada foi aplicado.'
                        )
                    }}
                  >
                    <Check size={16} /> Aplicar na seleção
                  </button>
                </div>
              )}
            </section>
          </div>

          <form
            className="ai-mini-dock"
            onSubmit={(event) => {
              event.preventDefault()
              submitPrompt()
            }}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              accept=".txt,.md,.json,.csv,.ts,.tsx,.js,.jsx,.py,.rs,.go,.java,.c,.cpp,.cs,.php,.rb,.html,.css,.sql,.yaml,.yml,.toml,.xml,.sh,.ps1,.log"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void ai.addAttachedFiles(e.target.files)
                  e.target.value = ''
                }
              }}
            />
            {enabled && !ai.selection && (
              <div className="ai-context-toggles">
                <button
                  type="button"
                  className="ai-context-chip"
                  disabled={ai.busy}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Paperclip size={12} aria-hidden="true" />
                  <span>Arquivo</span>
                </button>
                {ai.activePage && (
                  <label
                    className={`ai-context-chip ${ai.useActiveNote ? 'is-active' : ''}`}
                    title={`Enviar o conteúdo da nota "${ai.activePage.title}"`}
                  >
                    <input
                      type="checkbox"
                      checked={ai.useActiveNote}
                      disabled={ai.busy}
                      onChange={(e) => ai.setUseActiveNote(e.target.checked)}
                    />
                    <FileText size={12} aria-hidden="true" />
                    <span>Nota atual</span>
                  </label>
                )}
                <label
                  className={`ai-context-chip ${ai.useLibraryRag ? 'is-active' : ''}`}
                  title="Buscar nas notas locais"
                >
                  <input
                    type="checkbox"
                    checked={ai.useLibraryRag}
                    disabled={ai.busy}
                    onChange={(e) => ai.setUseLibraryRag(e.target.checked)}
                  />
                  <BookOpen size={12} aria-hidden="true" />
                  <span>RAG</span>
                </label>
                <label
                  className={`ai-context-chip ${ai.useWebSearch ? 'is-active' : ''}`}
                  title="Busca na web; modelos locais também recebem trechos das páginas. Use site:dominio na pergunta para direcionar os sites."
                >
                  <input
                    type="checkbox"
                    checked={ai.useWebSearch}
                    disabled={ai.busy}
                    onChange={(e) => ai.setUseWebSearch(e.target.checked)}
                  />
                  <Globe size={12} aria-hidden="true" />
                  <span>Web</span>
                </label>
                <label
                  className={`ai-context-chip ${ai.useDeepResearch ? 'is-active' : ''}`}
                  title="Pesquisa Profunda: várias consultas, notas locais e leitura de trechos relevantes dos sites, com fontes."
                >
                  <input
                    type="checkbox"
                    checked={ai.useDeepResearch}
                    disabled={ai.busy}
                    onChange={(e) => ai.setUseDeepResearch(e.target.checked)}
                  />
                  <Sparkles size={12} aria-hidden="true" />
                  <span>Pesquisa Profunda</span>
                </label>
                {ai.attachedFiles.map((file) => (
                  <span key={file.id} className="ai-mini-file-chip">
                    <FileCode2 size={11} aria-hidden="true" />
                    <span>{file.name}</span>
                    <button
                      type="button"
                      aria-label={`Remover arquivo ${file.name}`}
                      onClick={() => ai.removeAttachedFile(file.id)}
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <label className="sr-only" htmlFor={`${titleId}-prompt`}>
              Mensagem ou instrução adicional
            </label>
            <textarea
              id={`${titleId}-prompt`}
              maxLength={4000}
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing && !ai.busy) {
                  event.preventDefault()
                  submitPrompt()
                }
              }}
              disabled={!enabled}
              placeholder="Mensagem…"
            />

            {!ai.busy && ai.contextNotice && (
              <p className="ai-context-notice" role="status">
                {ai.contextNotice}
              </p>
            )}

            <div className="ai-mini-dock-bar">
              <button type="button" className="ai-clear" onClick={ai.clear}>
                Limpar
              </button>
              <div className="ai-buttons">
                {ai.busy && (
                  <button
                    type="button"
                    className="btn secondary"
                    onClick={ai.cancel}
                  >
                    <Square size={14} /> Cancelar geração
                  </button>
                )}
                <button
                  type="submit"
                  className="btn primary"
                  disabled={
                    !readyToChat || (!prompt.trim() && !ai.selection && !ai.attachedFiles.length)
                  }
                >
                  <Send size={15} /> Gerar resposta
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </>
  )

  return mobile ? (
    <Dialog
      labelledBy={titleId}
      className="ai-panel ai-panel-mobile"
      onClose={() => ai.setOpen(false)}
    >
      {content}
    </Dialog>
  ) : (
    <section className="ai-panel" aria-labelledby={titleId}>
      {content}
    </section>
  )
}

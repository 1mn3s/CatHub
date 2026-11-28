import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Bot,
  Check,
  Code2,
  Cpu,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  LoaderCircle,
  Moon,
  PlugZap,
  Power,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Sun,
  Trash2,
  Unlock,
  X,
  Zap
} from 'lucide-react'
import { api, download } from '../../api'
import { Dialog } from '../../components/Dialog'
import { useAI } from './AIContext'
import type { AIAdminTab, KeepAliveOption, ModelProfile, PromptMode, Settings } from './AIContext'
import './ai-admin.css'

type CatalogModel = {
  name: string
  category: string
  estimatedBytes: number
  license: string
  requirements: string
  source: string
}

type RuntimeState = {
  endpoint: string
  version: string
  models: { name: string; size: number }[]
  running: { name: string; size: number }[]
}

type ProgressState = {
  status: string
  total: number
  completed: number
  percent: number | null
}

type Props = {
  initialTab?: AIAdminTab
  theme: 'dark' | 'light'
  onTheme: () => void
  onBack: () => void
}

const offSettings: Settings = {
  mode: 'OFF',
  endpoint: '',
  model: '',
  consent: false,
  historyEnabled: false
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

const formatBytes = (value: number) => {
  const unit = value >= 1e9 ? 'GB' : value >= 1e6 ? 'MB' : value >= 1000 ? 'KB' : 'B'
  const divisor = unit === 'GB' ? 1e9 : unit === 'MB' ? 1e6 : unit === 'KB' ? 1000 : 1
  return `${(value / divisor).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${unit}`
}

const promptModeCards: Array<{
  id: PromptMode
  title: string
  desc: string
  Icon: typeof Sparkles
}> = [
  {
    id: 'standard',
    title: 'Padrão CatHub',
    desc: 'Equilibrado, anti-repetição e objetivo para qualquer tema ou código.',
    Icon: Sparkles
  },
  {
    id: 'coding',
    title: 'Técnico / Código',
    desc: 'Respostas diretas e código pronto para rodar, sem preâmbulos.',
    Icon: Code2
  },
  {
    id: 'unrestricted',
    title: 'Modo Livre (Sem restrições do app)',
    desc: 'Não injeta regras extras do CatHub. Envia apenas seu prompt (ou vazio), deixando Hermes/Dolphin/Qwen 100% livres.',
    Icon: Unlock
  }
]

const personaPresets: Array<{
  id: string
  label: string
  promptMode: PromptMode
  temperature: number
  topP: number
  repeatPenalty: number
  systemPrompt: string
}> = [
  {
    id: 'raw',
    label: 'Modo Livre (Nativo)',
    promptMode: 'unrestricted',
    temperature: 0.7,
    topP: 0.92,
    repeatPenalty: 1.12,
    systemPrompt: ''
  },
  {
    id: 'dev',
    label: 'Dev / Código Sênior',
    promptMode: 'coding',
    temperature: 0.25,
    topP: 0.85,
    repeatPenalty: 1.15,
    systemPrompt: 'Priorize código completo, tipado e idiomático com explicação breve.'
  },
  {
    id: 'direct',
    label: 'Assistente Direto',
    promptMode: 'standard',
    temperature: 0.5,
    topP: 0.9,
    repeatPenalty: 1.15,
    systemPrompt: 'Seja objetivo, factual e responda sempre em português.'
  },
  {
    id: 'creative',
    label: 'Criativo / Brainstorm',
    promptMode: 'unrestricted',
    temperature: 0.9,
    topP: 0.95,
    repeatPenalty: 1.1,
    systemPrompt: 'Explore ideias originais com liberdade criativa e clareza em português.'
  }
]

export function AIAdminWorkspace({ initialTab = 'models', theme, onTheme, onBack }: Props) {
  const ai = useAI()
  const [tab, setTab] = useState<AIAdminTab>(initialTab)
  const [catalog, setCatalog] = useState<CatalogModel[]>([])
  const [runtime, setRuntime] = useState<RuntimeState | null>(null)
  const [category, setCategory] = useState('Todos')
  const [query, setQuery] = useState('')
  const [modelInput, setModelInput] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [progress, setProgress] = useState<ProgressState | null>(null)
  const [confirmDialog, setConfirmDialog] = useState<'pull' | 'delete' | null>(null)
  const [spaceConfirmed, setSpaceConfirmed] = useState(false)
  const [originConfirmed, setOriginConfirmed] = useState(false)

  // Connection & profile state
  const [settingsDraft, setSettingsDraft] = useState<Settings>(offSettings)
  const [profileModel, setProfileModel] = useState('')
  const [profileDraft, setProfileDraft] = useState<ModelProfile>(defaultProfile(''))
  const [savedHistory, setSavedHistory] = useState<Array<{
    id: string
    prompt: string
    response: string
    model: string
    createdAt: string
  }> | null>(null)

  const opRef = useRef<{ controller: AbortController; id?: string } | null>(null)
  const mounted = useRef(true)

  const enabled = ai.info?.settings.mode === 'LOCAL_SERVER' && !!ai.info?.settings.consent
  const activeModel = ai.info?.settings.model || ''

  const abortOp = useCallback(() => {
    const cur = opRef.current
    if (!cur) return
    cur.controller.abort()
    if (cur.id) {
      void api('/ai/models/pull/cancel', {
        method: 'POST',
        body: JSON.stringify({ requestId: cur.id })
      }).catch(() => {})
    }
  }, [])

  useEffect(() => {
    mounted.current = true
    const controller = new AbortController()
    void api<{ models: CatalogModel[] }>('/ai/models/catalog', { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setCatalog(res.models)
      })
      .catch(() => {})
    return () => {
      mounted.current = false
      controller.abort()
      abortOp()
    }
  }, [abortOp])

  useEffect(() => {
    if (!ai.info) return
    setSettingsDraft(ai.info.settings)
    if (!profileModel && ai.info.settings.model) {
      setProfileModel(ai.info.settings.model)
    }
  }, [ai.info, profileModel])

  const probeRuntime = useCallback(async (signal?: AbortSignal) => {
    const data = await api<RuntimeState>('/ai/models/runtime', { signal })
    if (mounted.current && !signal?.aborted) {
      setRuntime(data)
      ai.setInstalledModels(data.models.map((m) => m.name))
    }
    return data
  }, [ai])

  useEffect(() => {
    if (!enabled) {
      setRuntime(null)
      return
    }
    const controller = new AbortController()
    void probeRuntime(controller.signal).catch(() => {})
    return () => controller.abort()
  }, [enabled, ai.info?.settings.endpoint, probeRuntime])

  useEffect(() => {
    if (!enabled || !profileModel) return
    const controller = new AbortController()
    void api<{ model: string; profile: Omit<ModelProfile, 'model'> }>(
      `/ai/profiles?model=${encodeURIComponent(profileModel)}`,
      { signal: controller.signal }
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setProfileDraft({ ...defaultProfile(profileModel), ...res.profile, model: profileModel })
        }
      })
      .catch(() => {})
    return () => controller.abort()
  }, [enabled, profileModel])

  async function runTask(label: string, fn: (signal: AbortSignal) => Promise<void>, id?: string) {
    if (opRef.current) return
    const controller = new AbortController()
    opRef.current = { controller, id }
    setBusy(label)
    setError('')
    setNotice('')
    try {
      await fn(controller.signal)
    } catch (err) {
      if (mounted.current) {
        setError(
          controller.signal.aborted
            ? 'Operação cancelada.'
            : err instanceof Error
              ? err.message
              : 'Falha ao executar operação.'
        )
      }
    } finally {
      if (opRef.current?.controller === controller) opRef.current = null
      if (mounted.current) setBusy('')
    }
  }

  async function streamPull(signal: AbortSignal, id: string, targetModel: string) {
    const response = await fetch('/api/ai/models/pull', {
      method: 'POST',
      credentials: 'same-origin',
      signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: targetModel.trim(),
        requestId: id,
        confirm: true,
        spaceConfirmed: true
      })
    })
    if (!response.ok) {
      throw new Error((await response.json().catch(() => ({}))).error || 'Download recusado.')
    }
    if (!response.body) throw new Error('Streaming indisponível.')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let done = false
    try {
      while (true) {
        const chunk = await reader.read()
        buffer += chunk.done ? decoder.decode() : decoder.decode(chunk.value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''
        if (chunk.done && buffer.trim()) {
          lines.push(buffer)
          buffer = ''
        }
        for (const line of lines) {
          if (!line.trim()) continue
          const ev = JSON.parse(line)
          if (ev.type === 'error') throw new Error(ev.error || 'Falha no download.')
          if (ev.type === 'progress' && mounted.current && !signal.aborted) setProgress(ev)
          if (ev.type === 'done') done = true
        }
        if (chunk.done) break
      }
    } finally {
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
    if (!done) throw new Error('Download interrompido. Confirme novamente para tentar retomar.')
    if (mounted.current && !signal.aborted) {
      setNotice(`Modelo "${targetModel}" baixado com sucesso! Clique em "Ativar" para usá-lo.`)
    }
    await probeRuntime(signal)
  }

  const categories = useMemo(() => {
    const list = [...new Set(catalog.map((c) => c.category))]
    return ['Todos', ...list]
  }, [catalog])

  const filteredCatalog = useMemo(() => {
    const q = query.trim().toLowerCase()
    return catalog.filter((item) => {
      if (category !== 'Todos' && item.category !== category) return false
      if (!q) return true
      return (
        item.name.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.requirements.toLowerCase().includes(q)
      )
    })
  }, [catalog, category, query])

  const installedNames = useMemo(
    () => new Set([...(runtime?.models.map((m) => m.name) || []), ...ai.installedModels]),
    [runtime, ai.installedModels]
  )

  const selectableModels = useMemo(
    () => [...new Set([...(activeModel ? [activeModel] : []), ...installedNames])],
    [activeModel, installedNames]
  )

  const selectedCatalog = catalog.find((c) => c.name === modelInput.trim())
  const pullOriginUrl =
    selectedCatalog?.source ||
    (modelInput.trim().startsWith('hf.co/')
      ? `https://huggingface.co/${modelInput.trim().slice(6).split(':')[0]}`
      : `https://ollama.com/library/${encodeURIComponent(modelInput.trim().split(':')[0])}`)

  const navItems: Array<{ id: AIAdminTab; label: string; Icon: typeof HardDrive }> = [
    { id: 'models', label: 'Modelos & Downloads', Icon: HardDrive },
    { id: 'behavior', label: 'Comportamento & Modo Livre', Icon: SlidersHorizontal },
    { id: 'runtime', label: 'Conexão & Runtime', Icon: PlugZap },
    { id: 'data', label: 'Dados & Histórico', Icon: Database }
  ]

  return (
    <div className="ai-admin-shell">
      <header className="topbar ai-admin-topbar">
        <div className="topbar-left">
          <button type="button" className="btn secondary ai-admin-back" onClick={onBack}>
            <ArrowLeft size={16} /> Voltar
          </button>
          <div className="ai-admin-title">
            <Bot size={20} aria-hidden="true" />
            <h1>Central de IA Local</h1>
          </div>
        </div>
        <div className="topbar-actions">
          <span className={`ai-admin-pill ${enabled ? 'is-local' : ''}`}>
            <span />
            {enabled
              ? `${runtime ? `Ollama ${runtime.version}` : 'Local ativo'} · ${activeModel || 'sem modelo'}`
              : 'OFF · IA desligada'}
          </span>
          <button
            type="button"
            className="icon-btn header-icon-btn"
            title="Trocar tema"
            aria-label="Trocar tema"
            onClick={onTheme}
          >
            {theme === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
          </button>
        </div>
      </header>

      <div className="ai-admin-body">
        <nav className="ai-admin-nav" aria-label="Seções da Central de IA Local">
          {navItems.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              className={`ai-admin-nav-btn ${tab === id ? 'is-active' : ''}`}
              aria-current={tab === id ? 'page' : undefined}
              onClick={() => setTab(id)}
            >
              <Icon size={17} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <main id="main-content" className="ai-admin-main">
          {error && (
            <p role="alert" className="ai-error">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="ai-admin-notice">
              <Check size={15} /> {notice}
            </p>
          )}

          {tab === 'models' && (
            <div className="ai-admin-stack">
              {!enabled && (
                <section className="ai-admin-card ai-admin-banner">
                  <div>
                    <h2>Conecte seu runtime local para baixar e gerenciar modelos</h2>
                    <p>
                      Ative o Ollama local em 1 clique para detectar sua GPU, baixar modelos (Ollama
                      ou HuggingFace GGUF) e gerenciar a VRAM.
                    </p>
                  </div>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!!busy || !ai.info?.endpoints.length}
                    onClick={() =>
                      void runTask('connect', async (signal) => {
                        await ai.quickConnectLocal()
                        await probeRuntime(signal).catch(() => {})
                      })
                    }
                  >
                    <PlugZap size={16} /> Conectar Ollama local
                  </button>
                </section>
              )}

              <section className="ai-admin-card">
                <div className="ai-admin-card-head">
                  <div>
                    <h2>Modelos instalados & VRAM</h2>
                    <p>
                      {runtime
                        ? `${runtime.models.length} instalado(s) · ${runtime.running.length} carregado(s) na GPU/RAM em ${runtime.endpoint}`
                        : enabled
                          ? 'Clique em Atualizar para consultar modelos em execução.'
                          : 'Runtime desligado.'}
                    </p>
                  </div>
                  {enabled && (
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={!!busy}
                      onClick={() =>
                        void runTask('probe', async (signal) => {
                          await probeRuntime(signal)
                          setNotice('Lista de modelos e VRAM atualizada.')
                        })
                      }
                    >
                      <RefreshCw size={15} /> Atualizar runtime
                    </button>
                  )}
                </div>

                {runtime && runtime.models.length > 0 ? (
                  <div className="ai-installed-grid">
                    {runtime.models.map((item) => {
                      const isRunning = runtime.running.some((r) => r.name === item.name)
                      const isDefault = activeModel === item.name
                      return (
                        <div
                          key={item.name}
                          className={`ai-installed-item ${isDefault ? 'is-active' : ''}`}
                        >
                          <div className="ai-installed-meta">
                            <div className="ai-installed-title">
                              <strong>{item.name}</strong>
                              {isDefault && <span className="ai-tag is-accent">Ativo</span>}
                              {isRunning && <span className="ai-tag is-gpu">Na GPU / RAM</span>}
                            </div>
                            <small>{formatBytes(item.size)}</small>
                          </div>
                          <div className="ai-installed-actions">
                            <button
                              type="button"
                              className="btn secondary"
                              disabled={!!busy || isDefault}
                              onClick={() =>
                                void runTask('default', async (signal) => {
                                  await api('/ai/models/default', {
                                    method: 'PUT',
                                    signal,
                                    body: JSON.stringify({ model: item.name })
                                  })
                                  await ai.refresh(signal)
                                  setProfileModel(item.name)
                                  setNotice(`Modelo ativo alterado para ${item.name}.`)
                                })
                              }
                            >
                              {isDefault ? 'Em uso' : 'Ativar'}
                            </button>
                            {isRunning && (
                              <button
                                type="button"
                                className="btn quiet"
                                title="Descarregar modelo da VRAM/RAM agora"
                                disabled={!!busy}
                                onClick={() =>
                                  void runTask('unload', async (signal) => {
                                    await api('/ai/models/unload', {
                                      method: 'POST',
                                      signal,
                                      body: JSON.stringify({ model: item.name })
                                    })
                                    await probeRuntime(signal)
                                    setNotice(`${item.name} descarregado da GPU/RAM.`)
                                  })
                                }
                              >
                                <Cpu size={14} /> Descarregar VRAM
                              </button>
                            )}
                            <button
                              type="button"
                              className="icon-btn"
                              title={`Excluir ${item.name}`}
                              aria-label={`Excluir modelo ${item.name}`}
                              disabled={!!busy || isRunning}
                              onClick={() => {
                                setModelInput(item.name)
                                setOriginConfirmed(false)
                                setConfirmDialog('delete')
                              }}
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <p className="empty-mini">
                    {enabled
                      ? 'Nenhum modelo instalado ainda. Escolha um modelo abaixo para baixar.'
                      : 'Ative o servidor local para listar seus modelos.'}
                  </p>
                )}
              </section>

              <section className="ai-admin-card">
                <div className="ai-admin-card-head">
                  <div>
                    <h2>Baixar modelos locais (Ollama + HuggingFace GGUF)</h2>
                    <p>
                      Baixe diretamente da biblioteca Ollama ou qualquer GGUF público do HuggingFace
                      (ex.: <code>hf.co/NousResearch/Hermes-3-Llama-3.2-3B-GGUF:Q4_K_M</code>).
                    </p>
                  </div>
                </div>

                <div className="ai-direct-pull">
                  <input
                    aria-label="Identificador do modelo para download"
                    placeholder="Ex.: hermes3:3b ou hf.co/NousResearch/Hermes-3-Llama-3.2-3B-GGUF:Q4_K_M"
                    value={modelInput}
                    maxLength={160}
                    disabled={!!busy}
                    onChange={(e) => setModelInput(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!!busy || !enabled || !modelInput.trim()}
                    onClick={() => {
                      setSpaceConfirmed(false)
                      setOriginConfirmed(false)
                      setConfirmDialog('pull')
                    }}
                  >
                    <Download size={15} /> Baixar modelo
                  </button>
                </div>

                {progress && (
                  <div className="ai-pull-progress" aria-label="Progresso do download">
                    <div className="ai-pull-progress-head">
                      <span>{progress.status}</span>
                      <strong>
                        {progress.percent !== null ? `${progress.percent}%` : 'Preparando…'}
                      </strong>
                    </div>
                    <progress
                      max={100}
                      {...(progress.percent === null ? {} : { value: progress.percent })}
                    />
                    <div className="ai-pull-progress-foot">
                      <small>
                        {formatBytes(progress.completed)} / {formatBytes(progress.total)}
                      </small>
                      {busy === 'pull' && (
                        <button type="button" className="btn secondary" onClick={abortOp}>
                          <Square size={13} /> Cancelar download
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="ai-catalog-controls">
                  <div className="ai-catalog-search">
                    <Search size={15} aria-hidden="true" />
                    <input
                      type="search"
                      aria-label="Pesquisar modelos no catálogo"
                      placeholder="Buscar por Hermes, Qwen, Dolphin, código, GGUF…"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                  <div className="ai-category-pills" role="group" aria-label="Filtrar por categoria">
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        className={`ai-cat-pill ${category === cat ? 'is-active' : ''}`}
                        onClick={() => setCategory(cat)}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ai-catalog-grid">
                  {filteredCatalog.map((item) => {
                    const isInstalled = installedNames.has(item.name)
                    return (
                      <article key={item.name} className="ai-catalog-card">
                        <div className="ai-catalog-card-top">
                          <strong title={item.name}>{item.name}</strong>
                          <span className="ai-tag">{item.category}</span>
                        </div>
                        <small className="ai-catalog-meta">
                          {formatBytes(item.estimatedBytes)} · {item.license}
                        </small>
                        <p>{item.requirements}</p>
                        <div className="ai-catalog-card-foot">
                          <a href={item.source} target="_blank" rel="noreferrer">
                            Origem <ExternalLink size={12} />
                          </a>
                          {isInstalled ? (
                            <span className="ai-tag is-accent">
                              <Check size={12} /> Instalado
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="btn secondary"
                              disabled={!!busy || !enabled}
                              onClick={() => {
                                setModelInput(item.name)
                                setSpaceConfirmed(false)
                                setOriginConfirmed(false)
                                setConfirmDialog('pull')
                              }}
                            >
                              <Download size={14} /> Baixar
                            </button>
                          )}
                        </div>
                      </article>
                    )
                  })}
                </div>
              </section>
            </div>
          )}

          {tab === 'behavior' && (
            <div className="ai-admin-stack">
              <section className="ai-admin-card">
                <div className="ai-admin-card-head">
                  <div>
                    <h2>Comportamento, Modo Livre & Parâmetros por Modelo</h2>
                    <p>
                      Escolha como o modelo responde — incluindo o <strong>Modo Livre</strong> sem
                      regras extras do aplicativo, ideal para modelos como Hermes 3 ou Dolphin.
                    </p>
                  </div>
                  <label className="ai-model-pick">
                    Modelo configurado
                    <select
                      aria-label="Modelo para configurar perfil"
                      value={profileModel}
                      disabled={!selectableModels.length || !!busy}
                      onChange={(e) => setProfileModel(e.target.value)}
                    >
                      {!selectableModels.length && <option value="">Nenhum modelo ativo</option>}
                      {selectableModels.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {!enabled || !profileModel ? (
                  <p className="empty-mini">
                    Conecte o runtime local e selecione um modelo para editar seu perfil.
                  </p>
                ) : (
                  <form
                    className="ai-behavior-form"
                    onSubmit={(e) => {
                      e.preventDefault()
                      void runTask('profile', async () => {
                        await ai.saveProfile({ ...profileDraft, model: profileModel })
                        setNotice(`Perfil salvo para ${profileModel}.`)
                      })
                    }}
                  >
                    <div className="ai-mode-cards" role="radiogroup" aria-label="Modo de prompt">
                      {promptModeCards.map(({ id, title, desc, Icon }) => {
                        const selected = profileDraft.promptMode === id
                        return (
                          <button
                            key={id}
                            type="button"
                            role="radio"
                            aria-checked={selected}
                            className={`ai-mode-card ${selected ? 'is-selected' : ''}`}
                            onClick={() => setProfileDraft((p) => ({ ...p, promptMode: id }))}
                          >
                            <div className="ai-mode-card-head">
                              <Icon size={17} aria-hidden="true" />
                              <strong>{title}</strong>
                            </div>
                            <p>{desc}</p>
                          </button>
                        )
                      })}
                    </div>

                    <div className="ai-persona-bar">
                      <span>Presets rápidos:</span>
                      <div className="ai-persona-pills">
                        {personaPresets.map((preset) => (
                          <button
                            key={preset.id}
                            type="button"
                            className="ai-cat-pill"
                            onClick={() =>
                              setProfileDraft((p) => ({
                                ...p,
                                promptMode: preset.promptMode,
                                temperature: preset.temperature,
                                topP: preset.topP,
                                repeatPenalty: preset.repeatPenalty,
                                systemPrompt: preset.systemPrompt
                              }))
                            }
                          >
                            <Zap size={12} aria-hidden="true" /> {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <label className="ai-system-prompt-field">
                      <span>
                        System Prompt personalizado{' '}
                        {profileDraft.promptMode === 'unrestricted' && (
                          <em>(vazio = modelo 100% nativo, sem nenhuma instrução extra)</em>
                        )}
                      </span>
                      <textarea
                        rows={4}
                        maxLength={2000}
                        placeholder={
                          profileDraft.promptMode === 'unrestricted'
                            ? 'Deixe em branco para rodar o modelo sem nenhum prompt adicional, ou defina a persona que desejar…'
                            : 'Instruções extras para este modelo (ex.: sempre responda em português com exemplos práticos)…'
                        }
                        value={profileDraft.systemPrompt}
                        onChange={(e) =>
                          setProfileDraft((p) => ({ ...p, systemPrompt: e.target.value }))
                        }
                      />
                    </label>

                    <div className="ai-params-grid">
                      <label>
                        Temperatura ({profileDraft.temperature.toFixed(2)})
                        <input
                          type="range"
                          min={0}
                          max={2}
                          step={0.05}
                          value={profileDraft.temperature}
                          onChange={(e) =>
                            setProfileDraft((p) => ({ ...p, temperature: Number(e.target.value) }))
                          }
                        />
                      </label>
                      <label>
                        Top-P ({profileDraft.topP.toFixed(2)})
                        <input
                          type="range"
                          min={0.1}
                          max={1}
                          step={0.05}
                          value={profileDraft.topP}
                          onChange={(e) =>
                            setProfileDraft((p) => ({ ...p, topP: Number(e.target.value) }))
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
                            setProfileDraft((p) => ({
                              ...p,
                              repeatPenalty: Number(e.target.value)
                            }))
                          }
                        />
                      </label>
                      <label>
                        Janela de contexto (num_ctx)
                        <input
                          type="number"
                          min={1024}
                          max={32768}
                          step={512}
                          value={profileDraft.numCtx}
                          onChange={(e) =>
                            setProfileDraft((p) => ({
                              ...p,
                              numCtx: Number(e.target.value) || 4096
                            }))
                          }
                        />
                      </label>
                      <label>
                        Limite de tokens na resposta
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
                      <label>
                        Manter na GPU (keep_alive)
                        <select
                          aria-label="Manter na GPU"
                          value={profileDraft.keepAlive}
                          onChange={(e) =>
                            setProfileDraft((p) => ({
                              ...p,
                              keepAlive: e.target.value as KeepAliveOption
                            }))
                          }
                        >
                          <option value="0">0 — descarregar após cada resposta</option>
                          <option value="5m">5 minutos (padrão)</option>
                          <option value="15m">15 minutos</option>
                          <option value="30m">30 minutos</option>
                        </select>
                      </label>
                    </div>

                    <label className="ai-check">
                      <input
                        type="checkbox"
                        checked={profileDraft.think}
                        onChange={(e) =>
                          setProfileDraft((p) => ({ ...p, think: e.target.checked }))
                        }
                      />
                      Ativar raciocínio estendido (think) para modelos Qwen3 / DeepSeek-R1
                    </label>

                    <div className="ai-behavior-actions">
                      <button type="submit" className="btn primary" disabled={!!busy}>
                        <Check size={15} /> Salvar perfil de {profileModel}
                      </button>
                    </div>
                  </form>
                )}
              </section>
            </div>
          )}

          {tab === 'runtime' && (
            <div className="ai-admin-stack">
              <section className="ai-admin-card">
                <div className="ai-admin-card-head">
                  <div>
                    <h2>Conexão & Runtimes Locais</h2>
                    <p>
                      <ShieldCheck size={14} /> 100% local na sua máquina (Ollama :11434, LM Studio
                      :1234 ou llama.cpp :8080). Sem chaves de nuvem.
                    </p>
                  </div>
                  <div className="ai-installed-actions">
                    {!enabled ? (
                      <button
                        type="button"
                        className="btn primary"
                        disabled={!!busy}
                        onClick={() =>
                          void runTask('connect', async (signal) => {
                            await ai.quickConnectLocal()
                            await probeRuntime(signal).catch(() => {})
                          })
                        }
                      >
                        <PlugZap size={15} /> Conectar Ollama local
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn quiet"
                        disabled={!!busy}
                        onClick={() =>
                          void runTask('off', async () => {
                            await ai.save(offSettings)
                            setRuntime(null)
                            setNotice('Toda a IA local foi desligada.')
                          })
                        }
                      >
                        <Power size={15} /> Desligar toda a IA
                      </button>
                    )}
                  </div>
                </div>

                <form
                  className="ai-runtime-form"
                  onSubmit={(e) => {
                    e.preventDefault()
                    void runTask('save', async (signal) => {
                      await ai.save(settingsDraft)
                      if (settingsDraft.mode === 'LOCAL_SERVER') {
                        await probeRuntime(signal).catch(() => {})
                      }
                      setNotice('Configuração de runtime salva.')
                    })
                  }}
                >
                  <label>
                    Modo
                    <select
                      aria-label="Modo do runtime"
                      value={settingsDraft.mode}
                      onChange={(e) =>
                        setSettingsDraft({
                          ...settingsDraft,
                          mode: e.target.value as Settings['mode'],
                          endpoint:
                            e.target.value === 'LOCAL_SERVER'
                              ? settingsDraft.endpoint || ai.info?.endpoints[0] || ''
                              : '',
                          consent: e.target.value === 'LOCAL_SERVER' ? settingsDraft.consent : false,
                          model: e.target.value === 'LOCAL_SERVER' ? settingsDraft.model : ''
                        })
                      }
                    >
                      <option value="OFF">OFF — IA desligada</option>
                      <option value="LOCAL_SERVER">LOCAL_SERVER — Servidor local aprovado</option>
                    </select>
                  </label>

                  {settingsDraft.mode === 'LOCAL_SERVER' && (
                    <>
                      <label>
                        Endpoint local aprovado
                        <select
                          aria-label="Endpoint local"
                          value={settingsDraft.endpoint}
                          onChange={(e) =>
                            setSettingsDraft({ ...settingsDraft, endpoint: e.target.value, model: '' })
                          }
                        >
                          <option value="">Selecione</option>
                          {ai.info?.endpoints.map((ep) => (
                            <option key={ep} value={ep}>
                              {ep}
                              {ep.endsWith(':11434')
                                ? ' (Ollama)'
                                : ep.endsWith(':1234')
                                  ? ' (LM Studio)'
                                  : ep.endsWith(':8080')
                                    ? ' (llama.cpp)'
                                    : ''}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="ai-check">
                        <input
                          type="checkbox"
                          checked={settingsDraft.consent}
                          onChange={(e) =>
                            setSettingsDraft({ ...settingsDraft, consent: e.target.checked })
                          }
                        />
                        Autorizo enviar mensagens exclusivamente ao servidor local escolhido.
                      </label>
                      <label className="ai-check">
                        <input
                          type="checkbox"
                          checked={settingsDraft.historyEnabled}
                          onChange={(e) =>
                            setSettingsDraft({ ...settingsDraft, historyEnabled: e.target.checked })
                          }
                        />
                        Guardar log adicional de respostas no histórico de IA (até 50 entradas).
                      </label>
                    </>
                  )}

                  <div className="ai-behavior-actions">
                    <button
                      type="submit"
                      className="btn primary"
                      disabled={
                        !!busy ||
                        (settingsDraft.mode === 'LOCAL_SERVER' &&
                          (!settingsDraft.consent || !settingsDraft.endpoint))
                      }
                    >
                      Salvar runtime
                    </button>
                  </div>
                </form>
              </section>
            </div>
          )}

          {tab === 'data' && (
            <div className="ai-admin-stack">
              <section className="ai-admin-card">
                <h2>Dados, Conversas & Privacidade</h2>
                <p>
                  Todas as conversas, perfis de modelo e preferências ficam salvos localmente no
                  banco SQLite do CatHub.
                </p>
                <div className="ai-data-stats">
                  <div>
                    <strong>{ai.conversations.length}</strong>
                    <span>Conversas no filtro atual</span>
                  </div>
                  <div>
                    <strong>{selectableModels.length}</strong>
                    <span>Modelos detectados</span>
                  </div>
                </div>
                <div className="ai-behavior-actions">
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={!!busy}
                    onClick={() =>
                      void runTask('history', async () => {
                        const data = await api<{ history: NonNullable<typeof savedHistory> }>(
                          '/ai/export'
                        )
                        setSavedHistory(data.history)
                      })
                    }
                  >
                    Ver histórico salvo
                  </button>
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={!!busy}
                    onClick={() =>
                      void runTask('export', () => download('/ai/export', 'catstudy-ai.json'))
                    }
                  >
                    <Download size={15} /> Exportar dados de IA (JSON)
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    disabled={!!busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          'Excluir todas as conversas, perfis e preferências de IA? Suas notas da Biblioteca serão preservadas.'
                        )
                      ) {
                        void runTask('erase', async () => {
                          await ai.erase()
                          setSavedHistory([])
                          setRuntime(null)
                          setNotice('Todos os dados de IA foram limpos.')
                        })
                      }
                    }}
                  >
                    <Trash2 size={15} /> Limpar todos os dados de IA
                  </button>
                </div>

                {savedHistory && (
                  <div className="ai-history ai-admin-history">
                    <h3>Histórico salvo ({savedHistory.length})</h3>
                    {!savedHistory.length && <p className="empty-mini">Nenhuma entrada salva.</p>}
                    {[...savedHistory].reverse().map((record) => (
                      <details key={record.id}>
                        <summary>
                          {record.model} · {new Date(record.createdAt).toLocaleString('pt-BR')}
                        </summary>
                        <pre>{record.response}</pre>
                      </details>
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}

          {busy && (
            <p role="status" className="ai-admin-busy">
              <LoaderCircle size={15} className="spin" /> Processando…
            </p>
          )}
        </main>
      </div>

      {confirmDialog && (
        <Dialog
          labelledBy="ai-admin-confirm-title"
          className="model-confirm"
          onClose={() => setConfirmDialog(null)}
        >
          <header className="modal-heading">
            <h2 id="ai-admin-confirm-title">
              {confirmDialog === 'pull' ? 'Confirmar download local' : 'Excluir modelo?'}
            </h2>
            <button
              type="button"
              className="icon-btn"
              aria-label="Fechar confirmação"
              onClick={() => setConfirmDialog(null)}
            >
              <X size={18} />
            </button>
          </header>
          <p>
            <strong>{modelInput.trim()}</strong> em {ai.info?.settings.endpoint}
          </p>
          {confirmDialog === 'pull' ? (
            <>
              <p>
                Origem:{' '}
                <a href={pullOriginUrl} target="_blank" rel="noreferrer">
                  {modelInput.trim().startsWith('hf.co/')
                    ? 'HuggingFace GGUF'
                    : 'Biblioteca oficial Ollama'}
                </a>
                . O runtime baixará os pesos localmente para a sua máquina.
              </p>
              <label className="ai-check">
                <input
                  type="checkbox"
                  checked={spaceConfirmed}
                  onChange={(e) => setSpaceConfirmed(e.target.checked)}
                />
                Conferi que há espaço livre em disco para este modelo.
              </label>
              <label className="ai-check">
                <input
                  type="checkbox"
                  checked={originConfirmed}
                  onChange={(e) => setOriginConfirmed(e.target.checked)}
                />
                Autorizo o download local deste modelo no runtime.
              </label>
            </>
          ) : (
            <>
              <p>
                O arquivo será removido do runtime local. Suas conversas e notas não serão afetadas.
              </p>
              <label className="ai-check">
                <input
                  type="checkbox"
                  checked={originConfirmed}
                  onChange={(e) => setOriginConfirmed(e.target.checked)}
                />
                Confirmo a exclusão deste modelo.
              </label>
            </>
          )}
          <div className="ai-behavior-actions">
            <button
              type="button"
              className="btn secondary"
              onClick={() => setConfirmDialog(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={!originConfirmed || (confirmDialog === 'pull' && !spaceConfirmed) || !!busy}
              onClick={() => {
                const action = confirmDialog
                const target = modelInput.trim()
                setConfirmDialog(null)
                setProgress(null)
                if (action === 'pull') {
                  const id = crypto.randomUUID()
                  void runTask('pull', (signal) => streamPull(signal, id, target), id)
                } else {
                  void runTask('delete', async (signal) => {
                    await api('/ai/models', {
                      method: 'DELETE',
                      signal,
                      body: JSON.stringify({ model: target, confirm: true })
                    })
                    await ai.refresh(signal)
                    await probeRuntime(signal)
                    setNotice(`Modelo ${target} excluído do runtime.`)
                  })
                }
              }}
            >
              {confirmDialog === 'pull' ? 'Confirmar e baixar' : 'Excluir modelo'}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

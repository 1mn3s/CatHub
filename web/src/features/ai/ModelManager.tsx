import { useEffect, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Filter,
  HardDrive,
  Info,
  RefreshCw,
  Search,
  Square,
  X
} from 'lucide-react'
import { api } from '../../api'
import { Dialog } from '../../components/Dialog'
import { AsyncFeature } from '../../components/AsyncFeature'
import type { HFChoice, ManualHardware } from './HuggingFaceCatalog'
import {
  compatibilityTone,
  estimateClientHardware,
  formatBytes,
  inferModelMetadata,
  matchesCatalogFilters
} from './modelCatalogUtils'
import type {
  CompatibilityFilter,
  SizeFilter,
  TaskFilter
} from './modelCatalogUtils'
import { InstalledModels } from './InstalledModels'
import type { Runtime, RuntimeStatus } from './InstalledModels'
import './models.css'

const loadHF = () =>
  import('./HuggingFaceCatalog').then((m) => ({ default: m.HuggingFaceCatalog }))

type CatalogModel = {
  name: string
  estimatedBytes: number
  license: string
  requirements: string
  source: string
}

type Info = {
  settings: { mode: string; endpoint: string; model: string; consent: boolean }
  endpoints: string[]
}

type Progress = { status: string; total: number; completed: number; percent: number | null }

export type ModelManagerProps = {
  onClose: () => void
  scope?: 'study' | 'chat'
  onChanged?: () => Promise<unknown>
  runtimeController?: { state: RuntimeStatus; setState: Dispatch<SetStateAction<RuntimeStatus>> }
  settingsController?: { info: Info | null; refresh: () => Promise<Info | null> }
}

export function ModelManager({
  onClose,
  scope = 'study',
  onChanged,
  runtimeController,
  settingsController
}: ModelManagerProps) {

  const prefix = scope === 'chat' ? '/chat' : '/ai'
  async function refreshOwner() {
    await onChanged?.()
  }

  const [localInfo, setInfo] = useState<Info | null>(null)
  const info = settingsController ? settingsController.info : localInfo
  const [localRuntimeStatus, setLocalRuntimeStatus] = useState<RuntimeStatus>({ runtime: null, connection: 'unverified' })
  const { runtime, connection } = runtimeController?.state ?? localRuntimeStatus
  const setRuntimeStatus = runtimeController?.setState ?? setLocalRuntimeStatus
  const [modelSource, setModelSource] = useState<'ollama' | 'hugging-face' | 'installed'>('ollama')
  const [hfChoice, setHFChoice] = useState<HFChoice | null>(null)
  const [hardware, setHardware] = useState<ManualHardware | undefined>()
  const [catalog, setCatalog] = useState<CatalogModel[]>([])
  const [query, setQuery] = useState('')
  const [model, setModel] = useState('')
  const [inspectedOllama, setInspectedOllama] = useState<CatalogModel | null>(null)

  // Shared filters & manual hardware inputs across tabs
  const [taskFilter, setTaskFilter] = useState<TaskFilter>('all')
  const [sizeFilter, setSizeFilter] = useState<SizeFilter>('all')
  const [compatibilityFilter, setCompatibilityFilter] = useState<CompatibilityFilter>('all')
  const [ram, setRam] = useState('')
  const [vram, setVram] = useState('')
  const [disk, setDisk] = useState('')
  const [gpu, setGpu] = useState('')

  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirmation, setConfirmation] = useState<'pull' | 'delete' | null>(null)
  const [space, setSpace] = useState(false)
  const [origin, setOrigin] = useState(false)
  const [progress, setProgress] = useState<Progress | null>(null)

  const operation = useRef<{ controller: AbortController; id?: string } | null>(null)
  const mounted = useRef(true)

  function abort() {
    const current = operation.current
    if (!current) return
    current.controller.abort()
    if (current.id)
      void api(`${prefix}/models/pull/cancel`, {
        method: 'POST',
        body: JSON.stringify({ requestId: current.id })
      }).catch(() => {})
  }

  useEffect(() => {
    mounted.current = true
    if (!runtimeController) setRuntimeStatus({ runtime: null, connection: 'unverified' })
    const controller = new AbortController()
    void Promise.all([
      settingsController ? settingsController.refresh() : api<Info>(`${prefix}/settings`, { signal: controller.signal }),
      api<{ models: CatalogModel[] }>(`${prefix}/models/catalog`, { signal: controller.signal })
    ])
      .then(([settingsData, catalogData]) => {
        if (controller.signal.aborted) return
        if (!settingsController) setInfo(settingsData)
        setCatalog(catalogData.models)
      })
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message)
      })
    return () => {
      mounted.current = false
      controller.abort()
      abort()
    }
  }, [prefix])

  async function work(label: string, task: (signal: AbortSignal) => Promise<void>, id?: string) {
    if (operation.current) return
    const controller = new AbortController()
    operation.current = { controller, id }
    setBusy(label)
    setError('')
    setNotice('')
    try {
      await task(controller.signal)
    } catch (err) {
      if (mounted.current && ['pull', 'save', 'delete'].includes(label) && !controller.signal.aborted) {
        setRuntimeStatus((current) => ({ ...current, runtime: null, connection: current.connection === 'unavailable' ? 'unavailable' : 'unverified' }))
      }
      if (mounted.current)
        setError(
          controller.signal.aborted
            ? 'Operação cancelada. Camadas parciais podem permanecer no runtime; confirme novamente para tentar retomar.'
            : err instanceof Error
              ? err.message
              : 'Falha ao gerenciar modelos.'
        )
    } finally {
      if (operation.current?.controller === controller) operation.current = null
      if (mounted.current) setBusy('')
    }
  }

  async function settings(signal?: AbortSignal) {
    const data = settingsController ? await settingsController.refresh() : await api<Info>(`${prefix}/settings`, { signal })
    if (!data) throw Error('Não foi possível atualizar as configurações do módulo.')
    if (mounted.current && !signal?.aborted) {
      if (data.settings.endpoint !== info?.settings.endpoint || data.settings.mode !== info?.settings.mode ||
          data.settings.consent !== info?.settings.consent) {
        setRuntimeStatus({ runtime: null, connection: 'unverified' })
      }
      if (!settingsController) setInfo(data)
    }
    return data
  }

  async function probe(signal: AbortSignal) {
    setRuntimeStatus({ runtime: null, connection: 'checking' })
    try {
      const data = await api<Runtime>(`${prefix}/models/runtime`, { signal })
      if (mounted.current && !signal.aborted) setRuntimeStatus({ runtime: data, connection: 'connected' })
    } catch (error) {
      if (mounted.current) setRuntimeStatus({ runtime: null, connection: signal.aborted ? 'unverified' : 'unavailable',
        error: error instanceof Error ? error.message : 'Falha ao verificar o runtime.' })
      throw error
    }
  }

  const enabled = info?.settings.mode === 'LOCAL_SERVER' && info.settings.consent
  const connected = !!enabled && connection === 'connected' && runtime?.endpoint === info?.settings.endpoint
  const connectionLabel = connection === 'checking' ? 'Verificando'
    : connection === 'unavailable' ? 'Indisponível' : connected ? 'Conectado' : 'Não verificado'

  const selected = catalog.find((item) => item.name === model)
  const source =
    (hfChoice?.identifier === model ? hfChoice.modelCard : selected?.source) ||
    `https://ollama.com/library/${encodeURIComponent(model.split(':')[0])}`

  const hwProfile = {
    ...(ram === '' ? {} : { ramGiB: Number(ram) }),
    ...(vram === '' ? {} : { vramGiB: Number(vram) }),
    ...(disk === '' ? {} : { freeDiskGiB: Number(disk) })
  }

  async function pull(signal: AbortSignal, id: string) {
    const response = await fetch(`/api${prefix}/models/pull`, {
      method: 'POST',
      credentials: 'same-origin',
      signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        requestId: id,
        confirm: true,
        spaceConfirmed: true,
        ...(hfChoice?.identifier === model
          ? {
              source: 'hugging-face',
              selection: {
                repository: hfChoice.repository,
                revision: hfChoice.revision,
                filename: hfChoice.filename,
                sha256: hfChoice.sha256
              },
              hardware,
              networkConsent: true,
              licenseConfirmed: true
            }
          : {})
      })
    })
    if (!response.ok)
      throw Error((await response.json().catch(() => ({}))).error || 'Download recusado.')
    if (!response.body) throw Error('Streaming indisponível.')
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
          const event = JSON.parse(line)
          if (event.type === 'error') throw Error(event.error || 'Falha no download.')
          if (event.type === 'progress' && mounted.current && !signal.aborted) setProgress(event)
          if (event.type === 'done') done = true
        }
        if (buffer.length > 64000) throw Error('Progresso inválido.')
        if (chunk.done) break
      }
    } finally {
      await reader.cancel().catch(() => {})
      reader.releaseLock()
    }
    if (!done) throw Error('Conexão interrompida. Confirme novamente para tentar retomar.')
    if (mounted.current && !signal.aborted)
      setNotice('Download concluído pelo runtime. Selecione o modelo padrão quando desejar.')
    await probe(signal)
    await refreshOwner()
  }

  const filteredOllamaCatalog = catalog.filter((item) => {
    const meta = inferModelMetadata({ identifier: item.name, origin: 'ollama' })
    const est = estimateClientHardware(item.estimatedBytes, hwProfile)
    return matchesCatalogFilters(
      {
        searchText: `${item.name} ${meta.author} ${item.license} ${meta.modelType}`,
        bytes: item.estimatedBytes,
        taskCategory: meta.taskCategory,
        compatibility: est.classification
      },
      {
        query,
        task: taskFilter,
        size: sizeFilter,
        compatibility: compatibilityFilter
      }
    )
  })

  return (
    <Dialog labelledBy="models-title" className="models-modal models-v2-modal" onClose={onClose}>
      <header className="modal-heading models-v2-header">
        <div>
          <h2 id="models-title">{scope === 'chat' ? 'Cat Chat · Modelos' : 'IA · Modelos'}</h2>
          <p>Catálogo de Modelos GGUF / Ollama e Gerenciador do Runtime</p>
        </div>
        <button type="button" className="icon-btn" aria-label="Fechar modelos" onClick={onClose}>
          <X size={18} />
        </button>
      </header>

      <div className="models-runtime-banner">
        <div className="models-runtime-info">
          <span className="models-status-pill is-off">
            Configuração: <strong>{enabled ? 'LOCAL_SERVER' : 'OFF · IA desligada'}</strong>
          </span>
          <span role="status" aria-label="Conexão do runtime"
            className={`models-status-pill ${connected ? 'is-online' : 'is-off'}`}>
            Conexão: <strong>{connectionLabel}</strong>
          </span>
          <span className="models-endpoint-label">
            <HardDrive size={14} />{' '}
            {info?.settings.endpoint ||
              'Nenhum runtime autorizado. Configure o provedor nas preferências de IA do Hub.'}
          </span>
          {connected && runtime && (
            <span role="status" className="models-version-badge">
              Ollama {runtime.version} disponível em {runtime.endpoint}.
            </span>
          )}
        </div>
        <button
          type="button"
          className="btn secondary sm-btn"
          disabled={!!busy || !enabled}
          onClick={() => void work('probe', probe)}
        >
          <RefreshCw size={14} /> Verificar runtime
        </button>
      </div>

      {connected && runtime?.compatibility && <p role="status" className="models-error">{runtime.compatibility.message}</p>}
      <p className="models-location">
        Os modelos ficam no dispositivo que executa{' '}
        <strong>{info?.settings.endpoint || 'o runtime'}</strong>, não necessariamente neste
        navegador. Nenhum modelo é baixado ou carregado automaticamente ao abrir esta tela.
      </p>

      {error && (
        <p role="alert" className="models-error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="models-notice">
          <CheckCircle2 size={15} /> {notice}
        </p>
      )}

      {busy && (
        <p role="status" className="models-busy-status">
          {busy === 'pull' ? 'Baixando no runtime…' : 'Consultando ou salvando…'}
        </p>
      )}

      {progress && (
        <section className="models-progress" aria-label="Progresso do download">
          <div className="models-progress-header">
            <strong>{progress.status}</strong>
            <span>
              {formatBytes(progress.completed)} / {formatBytes(progress.total)} ·{' '}
              {progress.percent === null
                ? 'Preparando'
                : `${progress.percent}% das camadas conhecidas`}
            </span>
          </div>
          <progress
            max={100}
            {...(progress.percent === null ? {} : { value: progress.percent })}
          />
          {busy === 'pull' && (
            <div className="models-progress-actions">
              <button type="button" className="btn secondary sm-btn" onClick={abort}>
                <Square size={14} /> Cancelar download
              </button>
            </div>
          )}
        </section>
      )}

      {!info ? (
        <p role="status">Carregando configuração…</p>
      ) : (
        <>
          <div className="models-v2-toolbar">
            <nav className="models-tabs" aria-label="Fontes de modelos">
              <button
                type="button"
                className={`models-tab ${modelSource === 'ollama' ? 'is-active' : ''}`}
                aria-pressed={modelSource === 'ollama'}
                disabled={!!busy}
                onClick={() => setModelSource('ollama')}
              >
                Ollama Library
              </button>
              <button
                type="button"
                className={`models-tab ${modelSource === 'hugging-face' ? 'is-active' : ''}`}
                aria-pressed={modelSource === 'hugging-face'}
                disabled={!!busy}
                onClick={() => setModelSource('hugging-face')}
              >
                Hugging Face
              </button>
              <button
                type="button"
                className={`models-tab ${modelSource === 'installed' ? 'is-active' : ''}`}
                aria-pressed={modelSource === 'installed'}
                disabled={!!busy}
                onClick={() => setModelSource('installed')}
              >
                Modelos instalados
                {runtime ? ` (${runtime.models.length})` : ''}
              </button>
            </nav>

            <div className="models-filters-row" role="group" aria-label="Filtros do catálogo">
              <Filter size={14} aria-hidden="true" />
              <label>
                <span className="sr-only">Filtro por tarefa</span>
                <select
                  aria-label="Filtro por tarefa"
                  value={taskFilter}
                  onChange={(e) => setTaskFilter(e.target.value as TaskFilter)}
                >
                  <option value="all">Todas as tarefas</option>
                  <option value="chat">Conversa / Texto</option>
                  <option value="code">Código / Raciocínio</option>
                </select>
              </label>

              <label>
                <span className="sr-only">Filtro por tamanho</span>
                <select
                  aria-label="Filtro por tamanho"
                  value={sizeFilter}
                  onChange={(e) => setSizeFilter(e.target.value as SizeFilter)}
                >
                  <option value="all">Todos os tamanhos</option>
                  <option value="small">Compacto (≤ 1 GB)</option>
                  <option value="medium">Médio (1 – 4,5 GB)</option>
                  <option value="large">Grande (&gt; 4,5 GB)</option>
                </select>
              </label>

              <label>
                <span className="sr-only">Filtro de compatibilidade</span>
                <select
                  aria-label="Filtro de compatibilidade"
                  value={compatibilityFilter}
                  onChange={(e) =>
                    setCompatibilityFilter(e.target.value as CompatibilityFilter)
                  }
                >
                  <option value="all">Todas as compatibilidades</option>
                  <option value="Provavelmente adequado">Provavelmente adequado</option>
                  <option value="Pode exigir RAM/offload">Pode exigir RAM/offload</option>
                  <option value="Provavelmente pesado">Provavelmente pesado</option>
                  <option value="Compatibilidade desconhecida">Compatibilidade desconhecida</option>
                </select>
              </label>
            </div>
          </div>

          {modelSource === 'hugging-face' && (
            <>
              <p className="models-baseline-note">
                Baseline desta integração: Ollama estável 0.30.0+. Verifique o runtime;
                arquitetura e quantização possuem validação conservadora.
              </p>
              {runtime && !runtime.huggingFaceSupported && (
                <p role="status" className="models-error">
                  Versão do runtime não aprovada para Hugging Face nesta integração.
                </p>
              )}
              <AsyncFeature loader={loadHF} label="Catálogo Hugging Face">
                {(HF) => (
                  <HF
                    prefix={prefix}
                    endpoint={info.settings.endpoint}
                    busy={!!busy}
                    canInstall={connected && !!runtime?.huggingFaceSupported}
                    work={work}
                    ram={ram}
                    setRam={setRam}
                    vram={vram}
                    setVram={setVram}
                    disk={disk}
                    setDisk={setDisk}
                    gpu={gpu}
                    setGpu={setGpu}
                    taskFilter={taskFilter}
                    sizeFilter={sizeFilter}
                    compatibilityFilter={compatibilityFilter}
                    onSelect={(choice, profile) => {
                      setHFChoice(choice)
                      setHardware(profile)
                      setModel(choice.identifier)
                      setSpace(false)
                      setOrigin(false)
                      setConfirmation('pull')
                    }}
                  />
                )}
              </AsyncFeature>
            </>
          )}

          {modelSource === 'ollama' && (
            <section className="models-section" aria-label="Catálogo Ollama Library">
              <div className="models-catalog-top">
                <div>
                  <h3>Catálogo revisado · Ollama Library</h3>
                  <p className="models-subtle">
                    Snapshot de 17/11/2026 da biblioteca oficial. Tamanhos aproximados; memória
                    disponível depende do host do runtime.
                  </p>
                </div>
                <label className="models-search-box">
                  <span>Pesquisar catálogo</span>
                  <div className="hf-input-with-icon">
                    <Search size={15} aria-hidden="true" />
                    <input
                      type="search"
                      placeholder="Filtrar por nome, autor ou licença…"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                    />
                  </div>
                </label>
              </div>

              <div className="hf-catalog-workspace">
                <div className="hf-results-column">
                  <ul className="models-list model-cards-grid">
                    {filteredOllamaCatalog.map((item) => {
                      const meta = inferModelMetadata({
                        identifier: item.name,
                        origin: 'ollama'
                      })
                      const est = estimateClientHardware(item.estimatedBytes, hwProfile)
                      const tone = compatibilityTone(est.classification)
                      const isInspected = inspectedOllama?.name === item.name

                      return (
                        <li
                          key={item.name}
                          className={`model-card ${model === item.name ? 'is-selected' : ''}`}
                        >
                          <div className="model-card-top">
                            <div className="model-card-titles">
                              <strong className="model-card-name">{item.name}</strong>
                              <span className="model-card-author">Autor: {meta.author}</span>
                            </div>
                            <span className="model-origin-badge is-ollama">Ollama Library</span>
                          </div>

                          <div className="model-card-specs">
                            <span className="model-spec-pill">Tipo: {meta.modelType}</span>
                            <span className="model-spec-pill">
                              Quant: {meta.quantizationLabel}
                            </span>
                            <span className="model-spec-pill">
                              Tamanho: {formatBytes(item.estimatedBytes)}
                            </span>
                            <span className="model-spec-pill">Licença: {item.license}</span>
                          </div>

                          <p className="model-card-req">{item.requirements}</p>

                          <div className="model-card-compat-row">
                            <span className={`model-compat-badge is-${tone}`}>
                              {est.classification}
                            </span>
                            <a
                              href={item.source}
                              target="_blank"
                              rel="noreferrer"
                              className="model-origin-link"
                            >
                              Origem e licença <ExternalLink size={12} />
                            </a>
                          </div>

                          <div className="model-card-actions">
                            <button
                              type="button"
                              className="btn quiet sm-btn"
                              disabled={!!busy}
                              onClick={() =>
                                setInspectedOllama(isInspected ? null : item)
                              }
                            >
                              <Info size={14} /> {isInspected ? 'Ocultar detalhes' : 'Detalhes'}
                            </button>
                            <button
                              type="button"
                              className="btn secondary sm-btn"
                              disabled={!!busy}
                              onClick={() => {
                                setHFChoice(null)
                                setModel(item.name)
                              }}
                            >
                              Selecionar
                            </button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>

                  {filteredOllamaCatalog.length === 0 && (
                    <p className="models-empty-card">
                      Nenhum resultado neste catálogo para os filtros atuais. Você pode informar um
                      identificador oficial abaixo.
                    </p>
                  )}
                </div>

                {inspectedOllama && (
                  <aside
                    className="model-details-panel"
                    aria-label="Detalhes do modelo Ollama"
                  >
                    <header className="model-details-header">
                      <div>
                        <span className="model-origin-badge is-ollama">Ollama Library</span>
                        <h4>{inspectedOllama.name}</h4>
                      </div>
                      <button
                        type="button"
                        className="icon-btn sm"
                        aria-label="Fechar detalhes do modelo"
                        onClick={() => setInspectedOllama(null)}
                      >
                        <X size={15} />
                      </button>
                    </header>
                    <div className="model-details-meta-grid">
                      <div>
                        <small>Autor</small>
                        <strong>
                          {
                            inferModelMetadata({
                              identifier: inspectedOllama.name,
                              origin: 'ollama'
                            }).author
                          }
                        </strong>
                      </div>
                      <div>
                        <small>Tamanho estimado</small>
                        <strong>{formatBytes(inspectedOllama.estimatedBytes)}</strong>
                      </div>
                      <div>
                        <small>Licença</small>
                        <strong>{inspectedOllama.license}</strong>
                      </div>
                      <div>
                        <small>Compatibilidade</small>
                        <strong>
                          {
                            estimateClientHardware(inspectedOllama.estimatedBytes, hwProfile)
                              .classification
                          }
                        </strong>
                      </div>
                    </div>
                    <p className="model-card-req">{inspectedOllama.requirements}</p>
                    <div className="model-details-actions">
                      <a
                        href={inspectedOllama.source}
                        target="_blank"
                        rel="noreferrer"
                        className="btn secondary sm-btn"
                      >
                        Ver na Ollama Library <ExternalLink size={13} />
                      </a>
                      <button
                        type="button"
                        className="btn primary sm-btn"
                        disabled={!!busy || !connected}
                        onClick={() => {
                          setHFChoice(null)
                          setModel(inspectedOllama.name)
                          setSpace(false)
                          setOrigin(false)
                          setConfirmation('pull')
                        }}
                      >
                        <Download size={14} /> Instalar {inspectedOllama.name}
                      </button>
                    </div>
                  </aside>
                )}
              </div>

              <div className="models-direct-pull">
                <label>
                  <span>Identificador do modelo</span>
                  <input
                    aria-label="Identificador do modelo"
                    value={model}
                    maxLength={160}
                    disabled={!!busy}
                    placeholder="nome:tag (ex.: qwen3:0.6b)"
                    onChange={(event) => {
                      setHFChoice(null)
                      setModel(event.target.value)
                    }}
                  />
                </label>
                <button
                  type="button"
                  className="btn primary"
                  disabled={!!busy || !connected || !model.trim()}
                  onClick={() => {
                    setSpace(false)
                    setOrigin(false)
                    setConfirmation('pull')
                  }}
                >
                  <Download size={15} /> Baixar ou retomar modelo
                </button>
              </div>
            </section>
          )}

          <InstalledModels runtime={runtime} defaultModel={info.settings.model}
            endpoint={info.settings.endpoint} busy={!!busy} hwProfile={hwProfile}
            onChoose={(name) => void work('save', async (signal) => {
              await api(`${prefix}/models/default`, { method: 'PUT', signal,
                body: JSON.stringify({ model: name }) })
              await settings(signal)
              await refreshOwner()
              if (mounted.current) setNotice('Modelo padrão salvo. Nenhuma inferência foi iniciada.')
            })}
            onDelete={(name) => { setModel(name); setOrigin(false); setConfirmation('delete') }} />
        </>
      )}

      <p className="models-footer-note">
        Fechar esta tela cancela a conexão de gerenciamento. O Ollama pode manter camadas parciais;
        a retomada depende do runtime e exige nova confirmação.
      </p>

      {confirmation && (
        <Dialog
          labelledBy="model-confirm-title"
          onClose={() => setConfirmation(null)}
          className="model-confirm"
        >
          <h2 id="model-confirm-title">
            {confirmation === 'pull' ? 'Confirmar download' : 'Excluir modelo?'}
          </h2>
          <p>
            <strong>{model}</strong> em {info?.settings.endpoint}
          </p>
          {confirmation === 'pull' ? (
            <>
              <p>
                Origem:{' '}
                <a href={source} target="_blank" rel="noreferrer">
                  {hfChoice?.identifier === model
                    ? 'model card no Hugging Face'
                    : 'biblioteca oficial Ollama'}
                </a>
                . O runtime acessará a internet para baixar pesos; notas e mensagens não são
                enviadas.
              </p>
              <p>
                {hfChoice?.identifier === model
                  ? `${
                      hfChoice.size === null ? 'Tamanho desconhecido' : formatBytes(hfChoice.size)
                    } de download estimado · ${hfChoice.license} · ${hfChoice.quantization}`
                  : selected
                    ? `${formatBytes(selected.estimatedBytes)} estimados · ${selected.license}`
                    : 'Tamanho, licença e requisitos não disponíveis para este identificador. Verifique na origem antes de continuar.'}
              </p>
              <label className="ai-check">
                <input
                  type="checkbox"
                  checked={space}
                  onChange={(event) => setSpace(event.target.checked)}
                />
                Conferi espaço livre no dispositivo do runtime, incluindo cache e margem adicional.
              </label>
              <label className="ai-check">
                <input
                  type="checkbox"
                  checked={origin}
                  onChange={(event) => setOrigin(event.target.checked)}
                />
                Conferi origem e licença e autorizo o download deste modelo.
              </label>
            </>
          ) : (
            <>
              <p>
                O arquivo será removido do runtime compartilhado. Outros aplicativos podem depender
                dele. Suas notas e conversas não serão excluídas.
              </p>
              <label className="ai-check">
                <input
                  type="checkbox"
                  checked={origin}
                  onChange={(event) => setOrigin(event.target.checked)}
                />
                Confirmo a exclusão deste modelo.
              </label>
            </>
          )}
          <div className="models-actions">
            <button
              type="button"
              className="btn secondary"
              onClick={() => setConfirmation(null)}
            >
              Voltar
            </button>
            <button
              type="button"
              className="btn primary"
              disabled={!connected || !origin || (confirmation === 'pull' && !space) || !!busy}
              onClick={() => {
                const action = confirmation
                setConfirmation(null)
                setProgress(null)
                if (action === 'pull') {
                  const id = crypto.randomUUID()
                  void work('pull', (signal) => pull(signal, id), id)
                } else
                  void work('delete', async (signal) => {
                    await api(`${prefix}/models`, {
                      method: 'DELETE',
                      signal,
                      body: JSON.stringify({ model, confirm: true })
                    })
                    await settings(signal)
                    await refreshOwner()
                    await probe(signal)
                    if (mounted.current) setNotice('Modelo excluído do runtime.')
                  })
              }}
            >
              {confirmation === 'pull' ? 'Confirmar e baixar' : 'Excluir do runtime'}
            </button>
          </div>
        </Dialog>
      )}
    </Dialog>
  )
}

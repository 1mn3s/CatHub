import { useEffect, useRef, useState } from 'react'
import { Download, RefreshCw, Square, Trash2, X } from 'lucide-react'
import { api } from '../../api'
import { Dialog } from '../../components/Dialog'
import { AsyncFeature } from '../../components/AsyncFeature'
import type { HFChoice, ManualHardware } from './HuggingFaceCatalog'
const loadHF = () => import('./HuggingFaceCatalog').then((m) => ({ default: m.HuggingFaceCatalog }))
import './models.css'

type CatalogModel = {
  name: string
  estimatedBytes: number
  license: string
  requirements: string
  source: string
}
type Runtime = {
  endpoint: string
  version: string
  huggingFaceSupported?: boolean
  models: { name: string; size: number; origin?: string; quantization?: string | null; executionEndpoint?: string }[]
  running: { name: string; size: number }[]
}
type Info = {
  settings: { mode: string; endpoint: string; model: string; consent: boolean }
  endpoints: string[]
}
type Progress = { status: string; total: number; completed: number; percent: number | null }
const bytes = (value: number) => {
  const unit = value >= 1e9 ? 'GB' : value >= 1e6 ? 'MB' : value >= 1000 ? 'KB' : 'B'
  const divisor = unit === 'GB' ? 1e9 : unit === 'MB' ? 1e6 : unit === 'KB' ? 1000 : 1
  return `${(value / divisor).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${unit}`
}
export function ModelManager({ onClose, scope = 'study', onChanged }: { onClose: () => void; scope?: 'study' | 'chat'; onChanged?: () => Promise<unknown> }) {
  const prefix = scope === 'chat' ? '/chat' : '/ai'
  async function refreshOwner() {
    await onChanged?.()
  }
  const [info, setInfo] = useState<Info | null>(null)
  const [runtime, setRuntime] = useState<Runtime | null>(null)
  const [modelSource, setModelSource] = useState<'ollama' | 'hugging-face' | 'installed'>('ollama')
  const [hfChoice, setHFChoice] = useState<HFChoice | null>(null)
  const [hardware, setHardware] = useState<ManualHardware | undefined>()
  const [catalog, setCatalog] = useState<CatalogModel[]>([])
  const [query, setQuery] = useState(''),
    [model, setModel] = useState('')
  const [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('')
  const [confirmation, setConfirmation] = useState<'pull' | 'delete' | null>(null)
  const [space, setSpace] = useState(false),
    [origin, setOrigin] = useState(false)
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
    const controller = new AbortController()
    void Promise.all([
      api<Info>(`${prefix}/settings`, { signal: controller.signal }),
      api<{ models: CatalogModel[] }>(`${prefix}/models/catalog`, { signal: controller.signal })
    ])
      .then(([settings, data]) => {
        if (controller.signal.aborted) return
        setInfo(settings)
        setCatalog(data.models)
      })
      .catch((error) => {
        if (!controller.signal.aborted) setError(error.message)
      })
    return () => {
      mounted.current = false
      controller.abort()
      abort()
    }
  }, [])
  async function work(label: string, task: (signal: AbortSignal) => Promise<void>, id?: string) {
    if (operation.current) return
    const controller = new AbortController()
    operation.current = { controller, id }
    setBusy(label)
    setError('')
    setNotice('')
    try {
      await task(controller.signal)
    } catch (error) {
      if (mounted.current)
        setError(
          controller.signal.aborted
            ? 'Operação cancelada. Camadas parciais podem permanecer no runtime; confirme novamente para tentar retomar.'
            : error instanceof Error
              ? error.message
              : 'Falha ao gerenciar modelos.'
        )
    } finally {
      if (operation.current?.controller === controller) operation.current = null
      if (mounted.current) setBusy('')
    }
  }
  async function settings(signal?: AbortSignal) {
    const data = await api<Info>(`${prefix}/settings`, { signal })
    if (mounted.current && !signal?.aborted) setInfo(data)
    return data
  }
  async function probe(signal: AbortSignal) {
    setRuntime(null)
    const data = await api<Runtime>(`${prefix}/models/runtime`, { signal })
    if (mounted.current && !signal.aborted) setRuntime(data)
  }
  const enabled = info?.settings.mode === 'LOCAL_SERVER' && info.settings.consent
  const selected = catalog.find((item) => item.name === model)
  const source =
    (hfChoice?.identifier === model ? hfChoice.modelCard : selected?.source) || `https://ollama.com/library/${encodeURIComponent(model.split(':')[0])}`
  async function pull(signal: AbortSignal, id: string) {
    const response = await fetch(`/api${prefix}/models/pull`, {
      method: 'POST',
      credentials: 'same-origin',
      signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, requestId: id, confirm: true, spaceConfirmed: true,
        ...(hfChoice?.identifier === model ? { source: 'hugging-face', selection: { repository: hfChoice.repository, revision: hfChoice.revision, filename: hfChoice.filename, sha256: hfChoice.sha256 }, hardware, networkConsent: true, licenseConfirmed: true } : {}) })
    })
    if (!response.ok)
      throw Error((await response.json().catch(() => ({}))).error || 'Download recusado.')
    if (!response.body) throw Error('Streaming indisponível.')
    const reader = response.body.getReader(),
      decoder = new TextDecoder()
    let buffer = '',
      done = false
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
  }
  return (
    <Dialog labelledBy="models-title" className="models-modal" onClose={onClose}>
      <header className="modal-heading">
        <div>
          <h2 id="models-title">{scope === 'chat' ? 'Cat Chat · Modelos' : 'IA · Modelos'}</h2>
          <p>Configurações do runtime Ollama</p>
        </div>
        <button type="button" className="icon-btn" aria-label="Fechar modelos" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <p className="models-location">
        Os modelos ficam no dispositivo que executa{' '}
        <strong>{info?.settings.endpoint || 'o runtime'}</strong>, não necessariamente
        neste navegador. Nenhum modelo é baixado ou carregado ao abrir esta tela.
      </p>
      {error && (
        <p role="alert" className="models-error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!info ? (
        <p role="status">Carregando configuração…</p>
      ) : (
        <>
          <section className="models-section">
            <h3>Conexão e privacidade</h3>
            <p>
              Estado: <strong>{enabled ? 'LOCAL_SERVER' : 'OFF · IA desligada'}</strong>
            </p>
            <p>{info.settings.endpoint || 'Nenhum runtime autorizado. Configure o provedor nas preferências de IA do Hub.'}</p>
            <button className="btn secondary" disabled={!!busy || !enabled}
              onClick={() => void work('probe', probe)}>
              <RefreshCw size={15} /> Verificar runtime
            </button>
            {runtime && (
              <p role="status">
                Ollama {runtime.version} disponível em {runtime.endpoint}.
              </p>
            )}
          </section>
          <nav className="models-actions" aria-label="Fontes de modelos">
            <button type="button" className="btn secondary" aria-pressed={modelSource === 'ollama'} disabled={!!busy} onClick={() => setModelSource('ollama')}>Ollama Library</button>
            <button type="button" className="btn secondary" aria-pressed={modelSource === 'hugging-face'} disabled={!!busy} onClick={() => setModelSource('hugging-face')}>Hugging Face</button>
            <button type="button" className="btn secondary" aria-pressed={modelSource === 'installed'} disabled={!!busy} onClick={() => setModelSource('installed')}>Modelos instalados</button>
          </nav>
          {modelSource === 'hugging-face' && (enabled ? <>
            <p>Baseline desta integração: Ollama estável 0.30.0+. Verifique o runtime; arquitetura/quantização podem ter limites adicionais.</p>
            {runtime && !runtime.huggingFaceSupported && <p role="status">Versão do runtime não aprovada para Hugging Face nesta integração.</p>}
            <AsyncFeature loader={loadHF} label="Catálogo Hugging Face">
              {(HF) => <HF prefix={prefix} endpoint={info.settings.endpoint} busy={!!busy} work={work}
                onSelect={(choice, profile) => { setHFChoice(choice); setHardware(profile); setModel(choice.identifier); setSpace(false); setOrigin(false); setConfirmation('pull') }} />}
            </AsyncFeature>
          </> : <p>Ative e autorize o provedor deste módulo nas configurações para consultar o Hugging Face.</p>)}
          <section className="models-section">
            <h3>Instalados e em execução</h3>
            {!runtime ? (
              <p>Verifique o runtime para consultar os modelos, sem carregá-los.</p>
            ) : (
              <>
                {!runtime.models.length && <p>Nenhum modelo local instalado.</p>}
                <ul className="models-list">
                  {runtime.models.map((item) => (
                    <li key={item.name}>
                      <div>
                        <strong>{item.name}</strong>
                        <small>
                          {bytes(item.size)} ·{' '}
                          {runtime.running.some((active) => active.name === item.name)
                            ? 'Em execução'
                            : 'Instalado'}
                          {info.settings.model === item.name ? ' · Padrão de conversa' : ''}
                        </small>
                        <small>{item.origin === 'hugging-face' ? 'Referência Hugging Face' : 'Origem não identificada pela API'}
                          {item.quantization ? ` · ${item.quantization}` : ''} · Ollama em {item.executionEndpoint || info.settings.endpoint}</small>
                      </div>
                      <div className="models-actions">
                        <button
                          className="btn secondary"
                          disabled={!!busy || info.settings.model === item.name}
                          onClick={() =>
                            void work('save', async (signal) => {
                              await api(`${prefix}/models/default`, {
                                method: 'PUT',
                                signal,
                                body: JSON.stringify({ model: item.name })
                              })
                              await settings(signal)
                              await refreshOwner()
                              if (mounted.current)
                                setNotice('Modelo padrão salvo. Nenhuma inferência foi iniciada.')
                            })
                          }
                        >
                          Usar como padrão
                        </button>
                        <button
                          className="icon-btn"
                          aria-label={`Excluir modelo ${item.name}`}
                          disabled={
                            !!busy || runtime.running.some((active) => active.name === item.name)
                          }
                          onClick={() => {
                            setModel(item.name)
                            setOrigin(false)
                            setConfirmation('delete')
                          }}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </section>
          {modelSource === 'ollama' && <section className="models-section">
            <h3>Catálogo revisado</h3>
            <p>
              Snapshot de 17/11/2026 da biblioteca oficial. Tamanhos aproximados; memória disponível
              não foi medida.
            </p>
            <label>
              Pesquisar catálogo
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            <ul className="models-list">
              {catalog
                .filter((item) => item.name.includes(query.toLowerCase()))
                .map((item) => (
                  <li key={item.name}>
                    <div>
                      <strong>{item.name}</strong>
                      <small>
                        {bytes(item.estimatedBytes)} · {item.license}
                      </small>
                      <p>{item.requirements}</p>
                      <a href={item.source} target="_blank" rel="noreferrer">
                        Origem e licença
                      </a>
                    </div>
                    <button
                      className="btn secondary"
                      disabled={!!busy}
                      onClick={() => setModel(item.name)}
                    >
                      Selecionar
                    </button>
                  </li>
                ))}
            </ul>
            {!catalog.some((item) => item.name.includes(query.toLowerCase())) && (
              <p>
                Nenhum resultado neste catálogo. Você pode informar um identificador oficial abaixo.
              </p>
            )}
            <label>
              Identificador do modelo
              <input
                aria-label="Identificador do modelo"
                value={model}
                maxLength={160}
                disabled={!!busy}
                placeholder="nome:tag"
                onChange={(event) => setModel(event.target.value)}
              />
            </label>
            <button
              className="btn secondary"
              disabled={!!busy || !enabled || !model.trim()}
              onClick={() => {
                setSpace(false)
                setOrigin(false)
                setConfirmation('pull')
              }}
            >
              <Download size={15} /> Baixar ou retomar modelo
            </button>
          </section>}
        </>
      )}
      {busy && (
        <p role="status">{busy === 'pull' ? 'Baixando no runtime…' : 'Consultando ou salvando…'}</p>
      )}
      {progress && (
        <section className="models-progress" aria-label="Progresso do download">
          <p>{progress.status}</p>
          <progress max={100} {...(progress.percent === null ? {} : { value: progress.percent })} />
          <p>
            {bytes(progress.completed)} / {bytes(progress.total)} ·{' '}
            {progress.percent === null
              ? 'Preparando'
              : `${progress.percent}% das camadas conhecidas`}
          </p>
        </section>
      )}
      {busy === 'pull' && (
        <button className="btn secondary" onClick={abort}>
          <Square size={15} /> Cancelar download
        </button>
      )}
      <p>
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
                  {hfChoice?.identifier === model ? 'model card no Hugging Face' : 'biblioteca oficial Ollama'}
                </a>
                . O runtime acessará a internet para baixar pesos; notas e mensagens não são
                enviadas.
              </p>
              <p>
                {hfChoice?.identifier === model
                  ? `${hfChoice.size === null ? 'Tamanho desconhecido' : bytes(hfChoice.size)} de download estimado \u00b7 ${hfChoice.license} \u00b7 ${hfChoice.quantization}`
                  : selected
                  ? `${bytes(selected.estimatedBytes)} estimados · ${selected.license}`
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
            <button className="btn secondary" onClick={() => setConfirmation(null)}>
              Voltar
            </button>
            <button
              className="btn primary"
              disabled={!origin || (confirmation === 'pull' && !space) || !!busy}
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

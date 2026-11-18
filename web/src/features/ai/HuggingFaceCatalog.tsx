import { useState } from 'react'
import {
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  HardDrive,
  Info,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles
} from 'lucide-react'
import { api } from '../../api'
import {
  compatibilityTone,
  describeHFReason,
  formatGiB,
  inferModelMetadata,
  matchesCatalogFilters
} from './modelCatalogUtils'
import type {
  CompatibilityFilter,
  CompatibilityLabel,
  SizeFilter,
  TaskFilter
} from './modelCatalogUtils'

export type HFChoice = {
  repository: string
  revision: string
  filename: string
  sha256: string
  identifier: string
  quantization: string | null
  size: number | null
  license: string
  modelCard: string
}

export type ManualHardware = {
  runtimeEndpoint: string
  ramGiB?: number
  vramGiB?: number
  freeDiskGiB?: number
  gpu?: string
}

type Details = {
  repository: string
  revision: string
  license: string | null
  gated: boolean
  private: boolean
  modelCard: string
  architecture: string | null
  chatTemplateAvailable: boolean
  formats: string[]
  files: Array<
    Omit<
      HFChoice,
      'repository' | 'revision' | 'license' | 'modelCard' | 'sha256' | 'identifier'
    > & {
      sha256: string | null
      identifier: string | null
      installable: boolean
      reasons: string[]
      estimate: {
        classification: CompatibilityLabel
        downloadBytes: number | null
        estimatedMemoryBytes: number | null
        diskSufficient: boolean | null
      }
    }
  >
}

export function HuggingFaceCatalog({
  prefix,
  endpoint,
  busy,
  canInstall,
  work,
  ram,
  setRam,
  vram,
  setVram,
  disk,
  setDisk,
  gpu,
  setGpu,
  taskFilter,
  sizeFilter,
  compatibilityFilter,
  onSelect
}: {
  prefix: string
  endpoint: string
  busy: boolean
  canInstall: boolean
  work: (label: string, task: (signal: AbortSignal) => Promise<void>) => Promise<void>
  ram: string
  setRam: (v: string) => void
  vram: string
  setVram: (v: string) => void
  disk: string
  setDisk: (v: string) => void
  gpu: string
  setGpu: (v: string) => void
  taskFilter: TaskFilter
  sizeFilter: SizeFilter
  compatibilityFilter: CompatibilityFilter
  onSelect: (selection: HFChoice, hardware: ManualHardware) => void
}) {
  const [query, setQuery] = useState('')
  const [networkConsent, setNetworkConsent] = useState(false)
  const [author, setAuthor] = useState('')
  const [models, setModels] = useState<{ repository: string; modelCard: string }[]>([])
  const [details, setDetails] = useState<Details | null>(null)
  const [estimatedProfile, setEstimatedProfile] = useState('')
  const [selectedFile, setSelectedFile] = useState('')

  const hardware: ManualHardware = {
    runtimeEndpoint: endpoint,
    ...(ram === '' ? {} : { ramGiB: Number(ram) }),
    ...(vram === '' ? {} : { vramGiB: Number(vram) }),
    ...(disk === '' ? {} : { freeDiskGiB: Number(disk) }),
    ...(gpu === '' ? {} : { gpu })
  }

  const file = details?.files.find((f) => f.filename === selectedFile)
  const profileChanged = estimatedProfile !== JSON.stringify(hardware)

  async function open(repository: string, signal: AbortSignal) {
    const result = await api<Details>(`${prefix}/models/hugging-face/details`, {
      method: 'POST',
      signal,
      body: JSON.stringify({ repository, hardware, networkConsent })
    })
    if (signal.aborted) return
    setDetails(result)
    setEstimatedProfile(JSON.stringify(hardware))
    setSelectedFile(details?.repository === repository && result.files.some((f) => f.filename === selectedFile)
      ? selectedFile : result.files[0]?.filename ?? '')
  }

  function search() {
    void work('hf-search', async (signal) => {
      const data = await api<{ models: typeof models }>(`${prefix}/models/hugging-face/search`, {
        method: 'POST',
        signal,
        body: JSON.stringify({
          query,
          ...(author ? { author } : {}),
          networkConsent
        })
      })
      if (!signal.aborted) {
        setModels(data.models)
        setDetails(null)
      }
    })
  }

  const filteredModels = models.filter((item) => {
    const isCurrentDetail = details?.repository === item.repository
    const activeDetailFile = isCurrentDetail ? file : undefined
    const meta = inferModelMetadata({
      identifier: item.repository,
      origin: 'hugging-face',
      quantization: activeDetailFile?.quantization ?? 'GGUF'
    })
    const itemCompat: CompatibilityLabel =
      activeDetailFile?.estimate.classification ?? 'Compatibilidade desconhecida'
    const itemBytes = activeDetailFile?.size ?? null

    if (
      !isCurrentDetail &&
      (sizeFilter !== 'all' || compatibilityFilter !== 'all')
    ) {
      // Uninspected HF search cards don't fetch file sizes automatically until inspected
      return taskFilter === 'all' || meta.taskCategory === taskFilter
    }

    return matchesCatalogFilters(
      {
        searchText: `${item.repository} ${meta.author} ${meta.modelType}`,
        bytes: itemBytes,
        taskCategory: meta.taskCategory,
        compatibility: itemCompat
      },
      {
        query: '',
        task: taskFilter,
        size: sizeFilter,
        compatibility: compatibilityFilter
      }
    )
  })

  return (
    <section className="models-section hf-catalog-section" aria-label="Catálogo Hugging Face">
      <div className="hf-top-bar">
        <div
          className="hf-search-bar"
          role="search"
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.stopPropagation()
              if (!busy && networkConsent && query.trim()) search()
            }
          }}
        >
          <label className="hf-search-field">
            <span>Nome ou autor/repositório</span>
            <div className="hf-input-with-icon">
              <Search size={15} aria-hidden="true" />
              <input
                aria-label="Pesquisar Hugging Face"
                placeholder="Ex.: Qwen, Llama, Gemma, GGUF…"
                value={query}
                maxLength={100}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          </label>
          <label className="hf-author-field">
            <span>Autor (opcional)</span>
            <input
              aria-label="Autor Hugging Face"
              placeholder="Ex.: bartowski, Qwen"
              value={author}
              maxLength={50}
              onChange={(e) => setAuthor(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="btn primary hf-search-submit"
            disabled={busy || !networkConsent || !query.trim()}
            onClick={search}
          >
            <Search size={15} /> Pesquisar no Hugging Face
          </button>
        </div>

        <fieldset className="hardware-profile-box" disabled={busy}>
          <legend>
            <Cpu size={14} /> Perfil manual de hardware do runtime ({endpoint})
          </legend>
          <p className="hardware-hint">
            Informe os recursos do servidor que executa o Ollama para calcular a compatibilidade
            estimada. Espaço de download e memória de inferência são distintos.
          </p>
          <div className="hardware-inputs-grid">
            <label>
              RAM (GiB)
              <input
                aria-label="RAM do runtime"
                type="number"
                min="0"
                max="100000"
                placeholder="Ex.: 16"
                value={ram}
                onChange={(e) => setRam(e.target.value)}
              />
            </label>
            <label>
              VRAM (GiB)
              <input
                aria-label="VRAM do runtime"
                type="number"
                min="0"
                max="100000"
                placeholder="Ex.: 8"
                value={vram}
                onChange={(e) => setVram(e.target.value)}
              />
            </label>
            <label>
              Disco livre (GiB)
              <input
                aria-label="Disco livre no runtime"
                type="number"
                min="0"
                max="100000"
                placeholder="Ex.: 40"
                value={disk}
                onChange={(e) => setDisk(e.target.value)}
              />
            </label>
            <label>
              GPU
              <input
                aria-label="GPU do runtime"
                maxLength={120}
                placeholder="Opcional (ex.: RTX 4060)"
                value={gpu}
                onChange={(e) => setGpu(e.target.value)}
              />
            </label>
          </div>
        </fieldset>
      </div>

      <p className="hf-privacy-caption">
        Pesquisar envia somente o termo/autor ao Hugging Face. Nenhuma nota ou conversa é enviada.
        Apenas repositórios públicos não gated com arquivos GGUF raiz verificados podem ser
        instalados.
      </p>
      <label className="ai-check">
        <input type="checkbox" checked={networkConsent} disabled={busy}
          onChange={(event) => setNetworkConsent(event.target.checked)} />
        Autorizo consultas de metadados públicos ao Hugging Face nesta tela, sem ativar IA.
      </label>
      {!canInstall && <p className="models-disabled-hint">O catálogo pode ser explorado sem inferência.
        Para instalar, autorize e verifique o runtime deste módulo e sua compatibilidade.</p>}

      <div className="hf-catalog-workspace">
        <div className="hf-results-column">
          {filteredModels.length === 0 ? (
            <div className="models-empty-card">
              <Sparkles size={18} />
              <p>
                {models.length === 0
                  ? 'Digite um termo acima e clique em Pesquisar no Hugging Face para explorar modelos GGUF.'
                  : 'Nenhum repositório corresponde aos filtros selecionados.'}
              </p>
            </div>
          ) : (
            <ul className="models-list model-cards-grid">
              {filteredModels.map((item) => {
                const isInspected = details?.repository === item.repository
                const inspectedFile = isInspected ? file : undefined
                const meta = inferModelMetadata({
                  identifier: item.repository,
                  origin: 'hugging-face',
                  quantization: inspectedFile?.quantization ?? 'Variantes GGUF'
                })
                const compatLabel: CompatibilityLabel =
                  inspectedFile?.estimate.classification ?? 'Compatibilidade desconhecida'
                const tone = compatibilityTone(compatLabel)

                return (
                  <li
                    key={item.repository}
                    className={`model-card ${isInspected ? 'is-selected' : ''}`}
                  >
                    <div className="model-card-top">
                      <div className="model-card-titles">
                        <strong className="model-card-name">{item.repository}</strong>
                        <span className="model-card-author">Autor: {meta.author}</span>
                      </div>
                      <span className="model-origin-badge is-hf">Hugging Face</span>
                    </div>

                    <div className="model-card-specs">
                      <span className="model-spec-pill" title="Tipo / Tarefa">
                        Tipo: {meta.modelType}
                      </span>
                      <span className="model-spec-pill" title="Quantização">
                        Quant: {inspectedFile?.quantization ?? 'Ver GGUF'}
                      </span>
                      <span className="model-spec-pill" title="Tamanho">
                        Tamanho: {inspectedFile ? formatGiB(inspectedFile.size) : 'Sob consulta'}
                      </span>
                      <span className="model-spec-pill" title="Licença">
                        Licença: {isInspected ? details?.license || 'Ausente' : 'No model card'}
                      </span>
                    </div>

                    <div className="model-card-compat-row">
                      <span className={`model-compat-badge is-${tone}`}>
                        {compatLabel}
                      </span>
                      <a
                        href={item.modelCard}
                        target="_blank"
                        rel="noreferrer"
                        className="model-origin-link"
                      >
                        Origem <ExternalLink size={12} />
                      </a>
                    </div>

                    <div className="model-card-actions">
                      <button
                        type="button"
                        className={`btn ${isInspected ? 'primary' : 'secondary'} sm-btn`}
                        disabled={busy || !networkConsent}
                        onClick={() =>
                          void work('hf-details', (signal) => open(item.repository, signal))
                        }
                      >
                        <Info size={14} /> Detalhes de {item.repository}
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {details && (
          <section
            className="model-details-panel"
            aria-label="Detalhes do modelo Hugging Face"
          >
            <header className="model-details-header">
              <div>
                <span className="model-origin-badge is-hf">Inspeção de Repositório</span>
                <h4>{details.repository}</h4>
              </div>
              <a
                href={details.modelCard}
                target="_blank"
                rel="noreferrer"
                className="btn secondary sm-btn"
              >
                Model card e termos de acesso <ExternalLink size={13} />
              </a>
            </header>

            <div className="model-details-meta-grid">
              <div>
                <small>Arquitetura</small>
                <strong>{details.architecture || 'desconhecida'}</strong>
              </div>
              <div>
                <small>Formatos detectados</small>
                <strong>{details.formats.join(', ') || 'não identificados'}</strong>
              </div>
              <div>
                <small>Licença declarada</small>
                <strong>{details.license || 'ausente — instalação bloqueada'}</strong>
              </div>
              <div>
                <small>Revisão SHA-1</small>
                <strong>{details.revision || 'ausente'}</strong>
              </div>
              <div>
                <small>Chat template nos metadados</small>
                <strong>{details.chatTemplateAvailable ? 'Disponível' : 'Ausente — compatibilidade desconhecida'}</strong>
              </div>
              <div>
                <small>SHA-256 LFS do arquivo selecionado</small>
                <strong>{file?.sha256 || 'ausente'}</strong>
              </div>
            </div>

            {(details.gated || details.private) && (
              <p role="status" className="model-details-warning">
                <ShieldAlert size={15} /> Repositório restrito. Resolva os termos no Hugging Face;
                esta versão não instala gated/privados.
              </p>
            )}

            {!details.files.length ? (
              <p className="model-details-warning">
                Formato incompatível: nenhum GGUF selecionável. Safetensors, LoRA, VAE, Diffusers e
                FLUX não são instalados aqui.
              </p>
            ) : (
              <label className="model-variant-select-label">
                <span>Arquivo e quantização</span>
                <select
                  aria-label="Arquivo GGUF"
                  value={selectedFile}
                  onChange={(e) => setSelectedFile(e.target.value)}
                >
                  {details.files.map((f) => (
                    <option key={f.filename} value={f.filename}>
                      {f.quantization ?? 'quantização desconhecida'} · {f.filename} ·{' '}
                      {formatGiB(f.size)}
                    </option>
                  ))}
                </select>
              </label>
            )}

            {file && (
              <div className="model-variant-summary">
                <div className="model-variant-metrics">
                  <span>
                    <HardDrive size={14} /> Download: <strong>{formatGiB(file.size)}</strong>
                  </span>
                  <span>
                    <Cpu size={14} /> Estimativa de memória:{' '}
                    <strong>{formatGiB(file.estimate.estimatedMemoryBytes)}</strong>
                  </span>
                </div>

                <p className={`model-compat-explanation is-${compatibilityTone(file.estimate.classification)}`}>
                  <CheckCircle2 size={14} />{' '}
                  <span>
                    {file.estimate.classification}. Inclui margem heurística; tamanho dos pesos não
                    garante inferência.
                  </span>
                </p>

                {profileChanged && (
                  <p role="status" className="model-details-warning">
                    Perfil alterado: atualize a estimativa antes de selecionar o arquivo.
                  </p>
                )}

                {file.reasons.length > 0 && (
                  <div role="status" className="model-details-warning">
                    <strong>Indisponível: {file.reasons.join(', ')}</strong>
                    <ul>
                      {file.reasons.map((r) => (
                        <li key={r}>{describeHFReason(r)}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {file.estimate.diskSufficient === false && (
                  <p role="status" className="model-details-warning">
                    Espaço informado insuficiente no runtime.
                  </p>
                )}

                <div className="model-details-actions">
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={busy || !networkConsent}
                    onClick={() =>
                      void work('hf-details', (signal) => open(details.repository, signal))
                    }
                  >
                    <RefreshCw size={14} /> Atualizar estimativa e metadados
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={
                      busy ||
                      !canInstall ||
                      !networkConsent ||
                      profileChanged ||
                      !file.installable ||
                      file.estimate.diskSufficient === false
                    }
                    onClick={() => {
                      if (!file.sha256 || !file.identifier || !details.license) return
                      onSelect(
                        {
                          repository: details.repository,
                          revision: details.revision,
                          filename: file.filename,
                          sha256: file.sha256,
                          identifier: file.identifier,
                          quantization: file.quantization,
                          size: file.size,
                          license: details.license,
                          modelCard: details.modelCard
                        },
                        hardware
                      )
                    }}
                  >
                    <Download size={15} /> Selecionar GGUF
                  </button>
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </section>
  )
}

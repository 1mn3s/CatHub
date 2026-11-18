import { Cpu, Trash2 } from 'lucide-react'
import { compatibilityTone, estimateClientHardware, formatBytes, inferModelMetadata } from './modelCatalogUtils'

export type RuntimeModel = { name: string; size: number; origin?: string; quantization?: string | null; executionEndpoint?: string }
export type Runtime = { endpoint: string; version: string; huggingFaceSupported?: boolean; compatibility?: { code: string; path: string; message: string } | null; models: RuntimeModel[]; running: { name: string; size: number }[] }
export type RuntimeStatus = { runtime: Runtime | null; connection: 'unverified' | 'checking' | 'connected' | 'unavailable'; error?: string }

export function InstalledModels({ runtime, defaultModel, endpoint, busy, hwProfile, onChoose, onDelete }: {
  runtime: Runtime | null; defaultModel: string; endpoint: string; busy: boolean
  hwProfile: { ramGiB?: number; vramGiB?: number; freeDiskGiB?: number }
  onChoose: (name: string) => void; onDelete: (name: string) => void
}) {
  return (
  <section className="models-section" aria-label="Modelos instalados no runtime">
    <div className="models-installed-header">
      <div>
        <h3>Instalados e em execução</h3>
        <p className="models-subtle">
          Modelos presentes no runtime local. Selecione um modelo instalado como padrão ou
          remova pesos não utilizados.
        </p>
      </div>
    </div>

    {!runtime ? (
      <p className="models-empty-card">
        Verifique o runtime para consultar os modelos, sem carregá-los.
      </p>
    ) : !runtime.models.length ? (
      <p className="models-empty-card">Nenhum modelo local instalado.</p>
    ) : (
      <ul className="models-list model-cards-grid">
        {runtime.models.map((item) => {
          const isRunning = runtime.running.some((active) => active.name === item.name)
          const isDefault = defaultModel === item.name
          const meta = inferModelMetadata({
            identifier: item.name,
            origin: item.origin,
            quantization: item.quantization
          })
          const est = estimateClientHardware(item.size, hwProfile)
          const tone = compatibilityTone(est.classification)

          return (
            <li
              key={item.name}
              className={`model-card ${isDefault ? 'is-selected' : ''}`}
            >
              <div className="model-card-top">
                <div className="model-card-titles">
                  <strong>{item.name}</strong>
                  <span className="model-card-author">Autor: {meta.author}</span>
                </div>
                <span
                  className={`model-origin-badge ${
                    item.origin === 'hugging-face' ? 'is-hf' : 'is-ollama'
                  }`}
                >
                  {item.origin === 'hugging-face' ? 'Hugging Face' : 'Runtime Local'}
                </span>
              </div>

              <div className="model-card-specs">
                <span className="model-spec-pill">Tipo: {meta.modelType}</span>
                <span className="model-spec-pill">
                  Quant: {item.quantization || meta.quantizationLabel}
                </span>
                <span className="model-spec-pill">Tamanho: {formatBytes(item.size)}</span>
                <span className="model-spec-pill">
                  Estado: {isRunning ? 'Em execução' : 'Instalado'}
                  {isDefault ? ' · Padrão de conversa' : ''}
                </span>
              </div>

              <small className="model-installed-provenance">
                {item.origin === 'hugging-face'
                  ? 'Referência Hugging Face'
                  : 'Origem não identificada pela API'}
                {item.quantization ? ` · ${item.quantization}` : ''} · Ollama em{' '}
                {item.executionEndpoint || endpoint}
              </small>

              <div className="model-card-compat-row">
                <span className={`model-compat-badge is-${tone}`}>
                  <Cpu size={12} /> {est.classification}
                </span>
              </div>

              <div className="models-actions model-card-actions">
                <button
                  type="button"
                  className="btn secondary sm-btn"
                  disabled={busy || isDefault}
                  onClick={() =>
                    onChoose(item.name)
                  }
                >
                  Usar como padrão
                </button>
                <button
                  type="button"
                  className="icon-btn sm"
                  aria-label={`Excluir modelo ${item.name}`}
                  disabled={busy || isRunning}
                  onClick={() => {
                    onDelete(item.name)
                  }}
                >
                  <Trash2 size={15} />
                </button>
              </div>
            </li>
          )
        })}
      </ul>
    )}
  </section>
  )
}

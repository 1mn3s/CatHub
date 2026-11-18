import { useState } from 'react'
import { api } from '../../api'

export type HFChoice = {
  repository: string; revision: string; filename: string; sha256: string
  identifier: string; quantization: string | null; size: number | null; license: string; modelCard: string
}
export type ManualHardware = { runtimeEndpoint: string; ramGiB?: number; vramGiB?: number; freeDiskGiB?: number; gpu?: string }
type Details = {
  repository: string; revision: string; license: string | null; gated: boolean; private: boolean
  modelCard: string; architecture: string | null; formats: string[]
  files: Array<Omit<HFChoice, 'repository' | 'revision' | 'license' | 'modelCard' | 'sha256' | 'identifier'> & {
    sha256: string | null; identifier: string | null
    installable: boolean; reasons: string[]
    estimate: { classification: string; downloadBytes: number | null; estimatedMemoryBytes: number | null; diskSufficient: boolean | null }
  }>
}
const size = (n: number | null) => n === null ? 'desconhecido' : `${(n / 1024 ** 3).toFixed(2)} GiB`
export function HuggingFaceCatalog({ prefix, endpoint, busy, work, onSelect }: {
  prefix: string; endpoint: string; busy: boolean
  work: (label: string, task: (signal: AbortSignal) => Promise<void>) => Promise<void>
  onSelect: (selection: HFChoice, hardware: ManualHardware) => void
}) {
  const [query, setQuery] = useState(''), [author, setAuthor] = useState('')
  const [models, setModels] = useState<{ repository: string; modelCard: string }[]>([])
  const [details, setDetails] = useState<Details | null>(null)
  const [estimatedProfile, setEstimatedProfile] = useState('')
  const [selectedFile, setSelectedFile] = useState('')
  const [ram, setRam] = useState(''), [vram, setVram] = useState(''), [disk, setDisk] = useState(''), [gpu, setGpu] = useState('')
  const hardware: ManualHardware = { runtimeEndpoint: endpoint,
    ...(ram === '' ? {} : { ramGiB: Number(ram) }), ...(vram === '' ? {} : { vramGiB: Number(vram) }),
    ...(disk === '' ? {} : { freeDiskGiB: Number(disk) }), ...(gpu === '' ? {} : { gpu }) }
  const file = details?.files.find((f) => f.filename === selectedFile)
  const profileChanged = estimatedProfile !== JSON.stringify(hardware)
  async function open(repository: string, signal: AbortSignal) {
    const result = await api<Details>(`${prefix}/models/hugging-face/details`, {
      method: 'POST', signal, body: JSON.stringify({ repository, hardware, networkConsent: true })
    })
    if (signal.aborted) return
    setDetails(result); setEstimatedProfile(JSON.stringify(hardware)); setSelectedFile(result.files[0]?.filename ?? '')
  }
  function search() {
    void work('hf-search', async (signal) => {
      const data = await api<{ models: typeof models }>(`${prefix}/models/hugging-face/search`, {
        method: 'POST', signal, body: JSON.stringify({ query, ...(author ? { author } : {}), networkConsent: true })
      })
      if (!signal.aborted) { setModels(data.models); setDetails(null) }
    })
  }
  return (
    <section className="models-section" aria-label="Catálogo Hugging Face">
      <h3>Hugging Face · GGUF</h3>
      <p>Pesquisar envia somente o termo/autor ao Hugging Face. Nenhuma nota ou conversa é enviada.
        Downloads são feitos pelo Ollama, após confirmação separada. Apenas repositórios públicos não gated.</p>
      <fieldset disabled={busy}>
        <legend>Hardware informado manualmente do runtime {endpoint}</legend>
        <p>Não detecta este navegador. Espaço de download e memória estimada de inferência são distintos.</p>
        <label>RAM (GiB)<input aria-label="RAM do runtime" type="number" min="0" max="100000" value={ram} onChange={(e) => setRam(e.target.value)} /></label>
        <label>VRAM (GiB)<input aria-label="VRAM do runtime" type="number" min="0" max="100000" value={vram} onChange={(e) => setVram(e.target.value)} /></label>
        <label>Disco livre (GiB)<input aria-label="Disco livre no runtime" type="number" min="0" max="100000" value={disk} onChange={(e) => setDisk(e.target.value)} /></label>
        <label>GPU<input aria-label="GPU do runtime" maxLength={120} value={gpu} onChange={(e) => setGpu(e.target.value)} /></label>
      </fieldset>
      <div role="search" onKeyDown={(event) => {
        if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); if (!busy && query.trim()) search() }
      }}>
        <label>Nome ou autor/repositório<input aria-label="Pesquisar Hugging Face" value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} /></label>
        <label>Autor (opcional)<input aria-label="Autor Hugging Face" value={author} maxLength={50} onChange={(e) => setAuthor(e.target.value)} /></label>
        <button type="button" className="btn secondary" disabled={busy || !query.trim()} onClick={search}>Pesquisar no Hugging Face</button>
      </div>
      <ul className="models-list">{models.map((model) => <li key={model.repository}>
        <span>{model.repository}</span>
        <button type="button" className="btn secondary" disabled={busy} onClick={() => void work('hf-details', (signal) => open(model.repository, signal))}>Detalhes de {model.repository}</button>
      </li>)}</ul>
      {details && <section aria-label="Detalhes do modelo Hugging Face">
        <h4>{details.repository}</h4>
        <p>Formatos: {details.formats.join(', ') || 'não identificados'} · Arquitetura: {details.architecture || 'desconhecida'}</p>
        <p>Licença informada: {details.license || 'ausente — instalação bloqueada'}</p>
        <a href={details.modelCard} target="_blank" rel="noreferrer">Model card e termos de acesso</a>
        {(details.gated || details.private) && <p role="status">Repositório restrito. Resolva os termos no Hugging Face; esta versão não instala gated/privados.</p>}
        {!details.files.length && <p>Formato incompatível: nenhum GGUF selecionável. Safetensors, LoRA, VAE, Diffusers e FLUX não são instalados aqui.</p>}
        <label>Arquivo e quantização<select aria-label="Arquivo GGUF" value={selectedFile} onChange={(e) => setSelectedFile(e.target.value)}>
          {details.files.map((f) => <option key={f.filename} value={f.filename}>{f.quantization ?? 'quantização desconhecida'} · {f.filename} · {size(f.size)}</option>)}
        </select></label>
        {file && <>
          <p>Download: {size(file.size)} · Estimativa de memória: {size(file.estimate.estimatedMemoryBytes)}</p>
          <p>{file.estimate.classification}. Inclui margem heurística; tamanho dos pesos não garante inferência.</p>
          {profileChanged && <p role="status">Perfil alterado: atualize a estimativa antes de selecionar o arquivo.</p>}
          {file.reasons.length > 0 && <p role="status">Indisponível: {file.reasons.join(', ')}</p>}
          {file.estimate.diskSufficient === false && <p role="status">Espaço informado insuficiente no runtime.</p>}
          <button type="button" className="btn secondary" disabled={busy} onClick={() => void work('hf-details', (signal) => open(details.repository, signal))}>Atualizar estimativa e metadados</button>
          <button type="button" className="btn secondary" disabled={busy || profileChanged || !file.installable || file.estimate.diskSufficient === false}
            onClick={() => { if (!file.sha256 || !file.identifier || !details.license) return; onSelect({ repository: details.repository, revision: details.revision,
              filename: file.filename, sha256: file.sha256, identifier: file.identifier,
              quantization: file.quantization, size: file.size, license: details.license, modelCard: details.modelCard }, hardware) }}>Selecionar GGUF</button>
        </>}
      </section>}
    </section>
  )
}

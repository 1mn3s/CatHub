import { AppError } from '../../http/errors.js'

export type HFFile = {
  filename: string; quantization: string | null; size: number | null; sha256: string | null
  identifier: string | null; installable: boolean; reasons: string[]
}
export type HFDetails = {
  repository: string; revision: string; license: string | null; gated: boolean; private: boolean
  modelCard: string; architecture: string | null; chatTemplateAvailable: boolean; formats: string[]; files: HFFile[]
}
export type HFSelection = { repository: string; revision: string; filename: string; sha256: string }
const HOST = 'https://huggingface.co'
const architectures = new Set(['llama', 'qwen2', 'qwen3', 'gemma', 'gemma2', 'gemma3', 'phi3'])
const quantizations = new Set(['Q2_K', 'Q3_K_S', 'Q3_K_M', 'Q3_K_L', 'Q4_0', 'Q4_1', 'Q4_K_S', 'Q4_K_M',
  'Q5_0', 'Q5_1', 'Q5_K_S', 'Q5_K_M', 'Q6_K', 'Q8_0', 'F16', 'BF16', 'F32',
  'IQ1_S', 'IQ1_M', 'IQ2_XXS', 'IQ2_XS', 'IQ2_S', 'IQ2_M', 'IQ3_XXS', 'IQ3_XS', 'IQ3_S', 'IQ3_M', 'IQ4_NL', 'IQ4_XS'])
const filePattern = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,139}\.gguf$/
const digestPattern = /^[a-f0-9]{64}$/
const revisionPattern = /^[a-f0-9]{40}$/
export function repositoryId(value: unknown): string {
  if (typeof value !== 'string' || value.length > 120 ||
      !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,49}\/[a-zA-Z0-9][a-zA-Z0-9_.-]{0,69}$/.test(value) || value.includes('..'))
    throw new AppError('Use autor/repositorio, sem URL, caminho ou parâmetros', 400)
  return value
}
export function hfReference(repository: string, filename: string) {
  repositoryId(repository)
  if (!filePattern.test(filename) || filename.includes('..')) throw new AppError('Arquivo GGUF raiz inválido', 400)
  const identifier = `hf.co/${repository}:${filename}`
  if (identifier.length > 160 || /cloud/i.test(identifier)) throw new AppError('Identificador fora dos limites locais', 400)
  return identifier
}
export function selectionInput(input: unknown): HFSelection {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('Seleção Hugging Face inválida', 400)
  const d = record(input)
  if (Object.keys(d).some((k) => !['repository', 'revision', 'filename', 'sha256'].includes(k)))
    throw new AppError('Seleção Hugging Face inválida', 400)
  const repository = repositoryId(d.repository)
  if (typeof d.filename !== 'string' || typeof d.revision !== 'string' || !revisionPattern.test(d.revision) ||
      typeof d.sha256 !== 'string' || !digestPattern.test(d.sha256)) throw new AppError('Seleção deve incluir revisão e SHA-256', 400)
  hfReference(repository, d.filename)
  return { repository, filename: d.filename, revision: d.revision, sha256: d.sha256 }
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new AppError('Metadados Hugging Face inválidos', 409)
  return value as Record<string, unknown>
}
const short = (v: unknown, max: number) => typeof v === 'string' && v.length <= max ? v : null
export function normalizeDetails(repository: string, input: unknown): HFDetails {
  const d = record(input), card = d.cardData && typeof d.cardData === 'object' ? d.cardData as Record<string, unknown> : {}
  const gguf = d.gguf && typeof d.gguf === 'object' ? d.gguf as Record<string, unknown> : {}
  if (d.id !== repository || !Array.isArray(d.siblings) || d.siblings.length > 1024)
    throw new AppError('Repositório inválido ou contém mais de 1024 arquivos', 409)
  const revision = typeof d.sha === 'string' && revisionPattern.test(d.sha) ? d.sha : ''
  const license = short(card.license, 80)?.trim() || null, architecture = short(gguf.architecture, 60)
  const gated = d.gated !== false, privateRepo = d.private !== false
  const chatTemplateAvailable = typeof gguf.chat_template === 'string' && !!gguf.chat_template.trim()
  const siblings = d.siblings.map(record)
  const auxiliary = siblings.some((f) => typeof f.rfilename === 'string' && /^(template|system|params)$/i.test(f.rfilename))
  const formats = [...new Set(siblings.flatMap((f) => typeof f.rfilename === 'string'
    ? [f.rfilename.split('.').pop()!.toLowerCase()] : []))].filter((f) => ['gguf', 'safetensors', 'bin', 'pt', 'ckpt'].includes(f))
  const files: HFFile[] = siblings.filter((f) => typeof f.rfilename === 'string' && /\.gguf$/i.test(f.rfilename)).map((f) => {
    const filename = f.rfilename as string, reasons: string[] = []
    const lfs = f.lfs && typeof f.lfs === 'object' ? f.lfs as Record<string, unknown> : {}
    const sha256 = typeof lfs.sha256 === 'string' && digestPattern.test(lfs.sha256) ? lfs.sha256 : null
    const size = typeof f.size === 'number' && Number.isSafeInteger(f.size) && f.size > 0 ? f.size : null
    const quantization = filename.match(/(?:^|[-_.])((?:I?Q)\d[A-Z0-9_]*|BF16|F16|F32)\.gguf$/i)?.[1].toUpperCase() ?? null
    let identifier: string | null = null
    try { identifier = hfReference(repository, filename) } catch { reasons.push('filename_unsupported') }
    if (/-\d{5}-of-\d{5}|mmproj|adapter|lora|vae|diffusion|flux/i.test(filename)) reasons.push('not_single_chat_weights')
    if (!architecture || !architectures.has(architecture) || d.pipeline_tag !== 'text-generation' ||
        !chatTemplateAvailable) reasons.push('chat_compatibility_unknown')
    if (gated || privateRepo) reasons.push('restricted_repository')
    if (!license) reasons.push('license_missing')
    if (!revision || !sha256) reasons.push('unverified_revision_or_digest')
    if (!quantization || !quantizations.has(quantization)) reasons.push('quantization_unknown')
    if (auxiliary) reasons.push('auxiliary_files_require_separate_review')
    return { filename: filename.slice(0, 250), quantization, size, sha256, identifier,
      installable: reasons.length === 0, reasons }
  })
  return { repository, revision, license, gated, private: privateRepo,
    modelCard: `${HOST}/${repository}`, architecture, chatTemplateAvailable, formats, files }
}

/** Fixed public metadata host only. No tokens, weights, README HTML or arbitrary upstream URL. */
export class HuggingFaceCatalog {
  private cache = new Map<string, { expires: number; value: unknown }>()
  private budgets = new Map<string, { until: number; count: number }>()
  private active = 0
  constructor(private fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init), private timeoutMs = 8000, private now = Date.now) {}
  private budget(owner: string) {
    const now = this.now()
    for (const [key, b] of this.budgets) if (b.until <= now) this.budgets.delete(key)
    for (const [key, b] of this.cache) if (b.expires <= now) this.cache.delete(key)
    for (const [key, max] of [[owner, 20], ['*', 100]] as const) {
      let b = this.budgets.get(key)
      if (!b) {
        if (this.budgets.size >= 1000) throw new AppError('Catálogo ocupado; tente depois', 429)
        b = { until: now + 60000, count: 0 }; this.budgets.set(key, b)
      }
      if (++b.count > max) throw new AppError('Limite de consultas Hugging Face; aguarde um minuto', 429)
    }
  }
  private async json(path: string, signal: AbortSignal): Promise<unknown> {
    if (++this.active > 4) { this.active--; throw new AppError('Catálogo ocupado', 429) }
    let response: Response | undefined
    try {
      response = await this.fetcher(HOST + path, { redirect: 'error', credentials: 'omit',
        headers: { accept: 'application/json' }, signal: AbortSignal.any([signal, AbortSignal.timeout(this.timeoutMs)]) })
      if (!response.ok) {
        if (response.status === 404) throw new AppError('Modelo Hugging Face não encontrado', 404)
        if (response.status === 401 || response.status === 403) throw new AppError('Repositório restrito; resolva os termos no Hugging Face', 409)
        throw new AppError('Hugging Face indisponível ou limitou consultas', response.status === 429 ? 429 : 409)
      }
      const reader = response.body?.getReader()
      if (!reader) throw new AppError('Metadados vazios', 409)
      const chunks: Uint8Array[] = []; let size = 0
      try {
        while (true) {
          const { done, value } = await reader.read(); if (done) break
          size += value.byteLength
          if (size > 2000000) throw new AppError('Metadados excedem 2 MB', 413)
          chunks.push(value)
        }
      } finally { await reader.cancel().catch(() => {}); reader.releaseLock() }
      return JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch (error) {
      if (error instanceof AppError) throw error
      throw new AppError(signal.aborted ? 'Consulta Hugging Face cancelada' : 'Falha ou timeout ao consultar Hugging Face', 409)
    } finally { await response?.body?.cancel().catch(() => {}); this.active-- }
  }
  private store(key: string, value: unknown) {
    if (this.cache.size >= 64) this.cache.delete(this.cache.keys().next().value!)
    this.cache.set(key, { expires: this.now() + 60000, value })
  }
  async search(owner: string, query: string, author: string | undefined, signal: AbortSignal) {
    if (!query.trim() || query.length > 100 || /[\x00-\x1f]/.test(query) ||
        (author !== undefined && !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,49}$/.test(author)))
      throw new AppError('Pesquisa inválida (1–100 caracteres)', 400)
    this.budget(owner)
    const params = new URLSearchParams({ search: query.trim(), limit: '20', full: 'true' })
    if (author) params.set('author', author)
    const key = '/api/models?' + params
    const cached = this.cache.get(key)
    if (cached) return structuredClone(cached.value) as { models: { repository: string; modelCard: string }[] }
    const data = await this.json(key, signal)
    if (!Array.isArray(data) || data.length > 100) throw new AppError('Pesquisa inválida recebida do Hub', 409)
    const value = { models: data.slice(0, 20).flatMap((item) => {
      try { const id = repositoryId(record(item).id); return [{ repository: id, modelCard: `${HOST}/${id}` }] } catch { return [] }
    }) }
    this.store(key, value); return value
  }
  async details(owner: string, repository: string, signal: AbortSignal, fresh = false): Promise<HFDetails> {
    repositoryId(repository); this.budget(owner)
    const key = `/api/models/${repository}?blobs=true`
    if (!fresh && this.cache.has(key)) return structuredClone(this.cache.get(key)!.value) as HFDetails
    const value = normalizeDetails(repository, await this.json(key, signal))
    this.store(key, value); return value
  }
  async verify(owner: string, selection: HFSelection, signal: AbortSignal) {
    const details = await this.details(owner, selection.repository, signal, true)
    const file = details.files.find((file) => file.filename === selection.filename)
    if (details.revision !== selection.revision || !file || file.sha256 !== selection.sha256)
      throw new AppError('O repositório/arquivo mudou; revise e selecione novamente', 409)
    if (!file.installable) throw new AppError('GGUF indisponível: ' + file.reasons.join(', '), 409)
    return { details, file }
  }
}
export const huggingFace = new HuggingFaceCatalog()

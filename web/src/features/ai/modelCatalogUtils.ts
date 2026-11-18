export type SizeFilter = 'all' | 'small' | 'medium' | 'large'
export type TaskFilter = 'all' | 'chat' | 'code'
export type CompatibilityLabel =
  | 'Provavelmente adequado'
  | 'Pode exigir RAM/offload'
  | 'Provavelmente pesado'
  | 'Compatibilidade desconhecida'
export type CompatibilityFilter = 'all' | CompatibilityLabel

const GiB = 1024 ** 3
const MiB = 1024 ** 2

const KNOWN_AUTHORS: Record<string, string> = {
  qwen: 'Alibaba / Qwen',
  qwen2: 'Alibaba / Qwen',
  qwen3: 'Alibaba / Qwen',
  llama: 'Meta',
  llama3: 'Meta',
  gemma: 'Google',
  gemma2: 'Google',
  gemma3: 'Google',
  phi: 'Microsoft',
  phi3: 'Microsoft',
  mistral: 'Mistral AI',
  deepseek: 'DeepSeek'
}

const HF_REASON_LABELS: Record<string, string> = {
  restricted_repository: 'Repositório restrito ou privado (gated)',
  license_missing: 'Licença ausente no model card',
  quantization_unknown: 'Quantização não reconhecida na lista segura',
  chat_compatibility_unknown: 'Sem chat_template ou arquitetura conversacional validada',
  filename_unsupported: 'Nome de arquivo fora do padrão GGUF raiz',
  not_single_chat_weights: 'Shards, mmproj, LoRA ou modelo de difusão não suportado',
  unverified_revision_or_digest: 'Revisão SHA-1 ou digest SHA-256 LFS ausente',
  auxiliary_files_require_separate_review: 'Contém arquivos auxiliares (template/system/params)'
}

export function describeHFReason(code: string): string {
  return HF_REASON_LABELS[code] || code
}

export function formatBytes(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) {
    return 'Tamanho sob consulta'
  }
  const unit = value >= 1e9 ? 'GB' : value >= 1e6 ? 'MB' : value >= 1000 ? 'KB' : 'B'
  const divisor = unit === 'GB' ? 1e9 : unit === 'MB' ? 1e6 : unit === 'KB' ? 1000 : 1
  return `${(value / divisor).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${unit}`
}

export function formatGiB(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) {
    return 'desconhecido'
  }
  return `${(value / GiB).toFixed(2)} GiB`
}

export function estimateClientHardware(
  bytes: number | null,
  profile?: { ramGiB?: number; vramGiB?: number; freeDiskGiB?: number }
): {
  classification: CompatibilityLabel
  downloadBytes: number | null
  estimatedMemoryBytes: number | null
  recommendedFreeDiskBytes: number | null
  diskSufficient: boolean | null
} {
  const memoryBytes = bytes === null ? null : Math.ceil(bytes * 1.3 + 512 * MiB)
  const diskBytes = bytes === null ? null : Math.ceil(bytes * 1.15 + 256 * MiB)
  let classification: CompatibilityLabel = 'Compatibilidade desconhecida'

  if (
    memoryBytes !== null &&
    (profile?.ramGiB !== undefined || profile?.vramGiB !== undefined)
  ) {
    const ram = (profile?.ramGiB ?? 0) * GiB
    const vram = (profile?.vramGiB ?? 0) * GiB
    if (memoryBytes <= vram * 0.8 && ram >= 512 * MiB) {
      classification = 'Provavelmente adequado'
    } else if (memoryBytes <= ram + vram) {
      classification = 'Pode exigir RAM/offload'
    } else {
      classification = 'Provavelmente pesado'
    }
  }

  return {
    classification,
    downloadBytes: bytes,
    estimatedMemoryBytes: memoryBytes,
    recommendedFreeDiskBytes: diskBytes,
    diskSufficient:
      diskBytes === null || profile?.freeDiskGiB === undefined
        ? null
        : profile.freeDiskGiB * GiB >= diskBytes
  }
}

export function compatibilityTone(
  classification: string
): 'good' | 'warn' | 'heavy' | 'unknown' {
  if (classification.startsWith('Provavelmente adequado')) return 'good'
  if (classification.startsWith('Pode exigir RAM')) return 'warn'
  if (classification.startsWith('Provavelmente pesado')) return 'heavy'
  return 'unknown'
}

export function sizeBucket(bytes: number | null): 'small' | 'medium' | 'large' | 'unknown' {
  if (bytes === null || !Number.isFinite(bytes) || bytes <= 0) return 'unknown'
  if (bytes <= 1e9) return 'small'
  if (bytes <= 4.5e9) return 'medium'
  return 'large'
}

export function inferModelMetadata(input: {
  identifier: string
  origin?: 'ollama' | 'hugging-face' | 'installed' | string
  quantization?: string | null
}): {
  displayName: string
  author: string
  modelType: string
  taskCategory: 'chat' | 'code'
  quantizationLabel: string
  originLabel: string
} {
  const raw = input.identifier.trim()

  // Hugging Face identifier hf.co/author/repo:file.gguf or author/repo
  if (raw.startsWith('hf.co/') || (input.origin === 'hugging-face' && raw.includes('/'))) {
    const withoutPrefix = raw.replace(/^hf\.co\//i, '')
    const [repoPart, filePart] = withoutPrefix.split(':')
    const [author = 'Hugging Face', repoName = repoPart] = repoPart.split('/')
    const inferredQuant =
      input.quantization ||
      filePart?.match(/(?:^|[-_.])((?:I?Q)\d[A-Z0-9_]*|BF16|F16|F32)(?:\.gguf)?$/i)?.[1]?.toUpperCase() ||
      'GGUF'
    const isCode = /coder|code|starcoder|codellama/i.test(raw)
    return {
      displayName: filePart ? `${repoName} (${filePart})` : repoName,
      author,
      modelType: isCode ? 'Código & Chat · GGUF' : 'Conversa · Text Generation (GGUF)',
      taskCategory: isCode ? 'code' : 'chat',
      quantizationLabel: inferredQuant,
      originLabel: 'Hugging Face'
    }
  }

  // Standard Ollama identifier family:tag
  const [family = raw, tag = 'latest'] = raw.split(':')
  const baseFamily = family.toLowerCase().replace(/[^a-z0-9]/g, '')
  const author =
    KNOWN_AUTHORS[baseFamily] ||
    KNOWN_AUTHORS[family.toLowerCase().replace(/\d+$/, '')] ||
    'Comunidade / Runtime'
  const inferredQuant =
    input.quantization ||
    raw.match(/((?:I?Q)\d[A-Z0-9_]*|BF16|F16|F32)(?:\.gguf)?$/i)?.[1]?.toUpperCase() ||
    `Tag ${tag}`
  const isCode = /coder|code|starcoder|codellama/i.test(raw)

  return {
    displayName: raw,
    author,
    modelType: isCode ? 'Código & Raciocínio · LLM' : 'Conversa & Estudo · Text Generation',
    taskCategory: isCode ? 'code' : 'chat',
    quantizationLabel: inferredQuant,
    originLabel:
      input.origin === 'ollama'
        ? 'Ollama Library'
        : input.origin === 'hugging-face'
          ? 'Hugging Face'
          : 'Runtime local'
  }
}

export function matchesCatalogFilters(
  item: {
    searchText: string
    bytes: number | null
    taskCategory: 'chat' | 'code'
    compatibility: CompatibilityLabel
  },
  filters: {
    query: string
    task: TaskFilter
    size: SizeFilter
    compatibility: CompatibilityFilter
  }
): boolean {
  const q = filters.query.trim().toLowerCase()
  if (q && !item.searchText.toLowerCase().includes(q)) return false
  if (filters.task !== 'all' && item.taskCategory !== filters.task) return false
  if (filters.size !== 'all') {
    const bucket = sizeBucket(item.bytes)
    if (bucket !== filters.size) return false
  }
  if (filters.compatibility !== 'all' && item.compatibility !== filters.compatibility) {
    return false
  }
  return true
}

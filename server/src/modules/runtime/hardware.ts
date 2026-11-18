import { AppError } from '../../http/errors.js'

export type HardwareProfile = {
  runtimeEndpoint: string
  ramGiB?: number
  vramGiB?: number
  freeDiskGiB?: number
  gpu?: string
}
const GiB = 1024 ** 3
export function hardwareProfile(input: unknown, endpoint: string): HardwareProfile | undefined {
  if (input === undefined) return undefined
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new AppError('Perfil de hardware inválido', 400)
  const data = input as Record<string, unknown>
  if (Object.keys(data).some((k) => !['runtimeEndpoint', 'ramGiB', 'vramGiB', 'freeDiskGiB', 'gpu'].includes(k)) ||
      data.runtimeEndpoint !== endpoint) throw new AppError('O perfil deve identificar o dispositivo do runtime autorizado', 400)
  for (const key of ['ramGiB', 'vramGiB', 'freeDiskGiB'])
    if (data[key] !== undefined && (typeof data[key] !== 'number' || !Number.isFinite(data[key]) ||
      (data[key] as number) < 0 || (data[key] as number) > 100000)) throw new AppError('Capacidade de hardware inválida', 400)
  if (data.gpu !== undefined && (typeof data.gpu !== 'string' || data.gpu.length > 120))
    throw new AppError('GPU inválida', 400)
  return data as HardwareProfile
}
export function estimateHardware(bytes: number | null, profile?: HardwareProfile) {
  const memoryBytes = bytes === null ? null : Math.ceil(bytes * 1.3 + 512 * 1024 ** 2)
  const diskBytes = bytes === null ? null : Math.ceil(bytes * 1.15 + 256 * 1024 ** 2)
  let classification = 'Compatibilidade desconhecida'
  if (memoryBytes !== null && (profile?.ramGiB !== undefined || profile?.vramGiB !== undefined)) {
    const ram = (profile?.ramGiB ?? 0) * GiB, vram = (profile?.vramGiB ?? 0) * GiB
    classification = memoryBytes <= vram * 0.8 && ram >= 512 * 1024 ** 2 ? 'Provavelmente adequado'
      : memoryBytes <= ram + vram ? 'Pode exigir RAM/offload' : 'Provavelmente pesado'
  }
  return { classification, downloadBytes: bytes, estimatedMemoryBytes: memoryBytes,
    recommendedFreeDiskBytes: diskBytes,
    diskSufficient: diskBytes === null || profile?.freeDiskGiB === undefined ? null : profile.freeDiskGiB * GiB >= diskBytes,
    basis: 'Perfil manual do runtime; estimativa heurística, não mede hardware nem garante inferência.' }
}

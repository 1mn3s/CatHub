import { AIError } from '../ai/types.js'

export type RuntimePath = '/api/version' | '/api/tags' | '/api/ps'
export type ConnectionCode = 'CONNECTION_REFUSED' | 'TIMEOUT' | 'HTTP_ERROR' | 'INVALID_RESPONSE'
  | 'VERSION_INCOMPATIBLE' | 'ENDPOINT_UNAUTHORIZED' | 'AI_OFF' | 'UNAVAILABLE' | 'CANCELLED'

const messages: Record<ConnectionCode, string> = {
  CONNECTION_REFUSED: 'Conexão recusada (ECONNREFUSED). Confira se o Ollama está em execução no dispositivo configurado e se a porta está correta.',
  TIMEOUT: 'Tempo de espera esgotado. Confira a conexão com o dispositivo do Ollama e as regras de firewall.',
  HTTP_ERROR: 'O Ollama respondeu com erro HTTP. Confira o serviço e as permissões do runtime.',
  INVALID_RESPONSE: 'O serviço respondeu em formato inválido ou excedeu os limites. Confira se essa porta pertence ao Ollama.',
  VERSION_INCOMPATIBLE: 'Versão do Ollama incompatível. Use uma versão estável; Hugging Face exige a baseline 0.30.0+ do Cat Hub.',
  ENDPOINT_UNAUTHORIZED: 'Endpoint não autorizado. Escolha uma origem local incluída na allowlist pelo administrador.',
  AI_OFF: 'IA desligada ou sem consentimento neste módulo. Autorize o runtime nas configurações para verificar a conexão.',
  UNAVAILABLE: 'Não foi possível alcançar o Ollama. Confira serviço, endereço, porta e firewall no dispositivo configurado.',
  CANCELLED: 'Verificação de conexão cancelada.'
}

export class RuntimeConnectionError extends AIError {
  constructor(code: ConnectionCode, readonly path: RuntimePath | null = null, readonly httpStatus?: number) {
    super(code, `${path ? `${path}: ` : ''}${messages[code]}${httpStatus ? ` HTTP ${httpStatus}.` : ''}`)
  }
}

// Inspect only known error codes; never copy upstream bodies, URLs, causes or stacks.
function refused(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 3) return false
  const e = error as { code?: unknown; cause?: unknown; errors?: unknown }
  return e.code === 'ECONNREFUSED' || refused(e.cause, depth + 1) ||
    (Array.isArray(e.errors) && e.errors.slice(0, 8).some((item) => refused(item, depth + 1)))
}

export async function runtimeCheck<T>(path: RuntimePath, signal: AbortSignal, task: () => Promise<T>): Promise<T> {
  try { return await task() } catch (error) {
    if (error instanceof RuntimeConnectionError) throw error
    if (signal.aborted) throw new RuntimeConnectionError(
      signal.reason?.name === 'TimeoutError' || signal.reason?.code === 'TIMEOUT' ? 'TIMEOUT' : 'CANCELLED', path)
    if (refused(error)) throw new RuntimeConnectionError('CONNECTION_REFUSED', path)
    if (error instanceof AIError) {
      if (error.httpStatus) throw new RuntimeConnectionError('HTTP_ERROR', path, error.httpStatus)
      if (['PROTOCOL', 'LIMIT', 'DISCONNECTED'].includes(error.code)) throw new RuntimeConnectionError('INVALID_RESPONSE', path)
    }
    if (error instanceof SyntaxError) throw new RuntimeConnectionError('INVALID_RESPONSE', path)
    throw new RuntimeConnectionError('UNAVAILABLE', path)
  }
}

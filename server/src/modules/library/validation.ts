import { AppError } from '../../http/errors.js'

export function pageInput(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError('Dados inválidos', 400)
  }
  return input as Record<string, unknown>
}

export function validateHierarchy(
  id: string,
  parentId: string | null,
  parentOf: (id: string) => string | null | undefined
) {
  const visited = new Set<string>([id])
  let ancestor = parentId
  while (ancestor) {
    if (visited.has(ancestor)) throw new AppError('Não é possível criar um ciclo de páginas', 400)
    visited.add(ancestor)
    const parent = parentOf(ancestor)
    if (parent === undefined) throw new AppError('Página-mãe inválida', 400)
    ancestor = parent
  }
}

import { derivative, evaluate, format, simplify } from 'mathjs'

export type CalcEvalResult = {
  expression: string
  result: string
  error?: string
}

export function evaluateMathExpression(
  expression: string,
  scope: Record<string, unknown> = {},
  precision = 8
): CalcEvalResult {
  const clean = expression.trim()
  if (!clean) return { expression: clean, result: '' }
  try {
    const raw = evaluate(clean, scope)
    const formatted = format(raw, { precision })
    return { expression: clean, result: formatted }
  } catch (err) {
    return {
      expression: clean,
      result: '',
      error: err instanceof Error ? err.message : 'Expressão inválida'
    }
  }
}

export function symbolicDerivative(expr: string, variable = 'x'): string {
  return derivative(expr, variable).toString()
}

export function symbolicSimplify(expr: string): string {
  return simplify(expr).toString()
}

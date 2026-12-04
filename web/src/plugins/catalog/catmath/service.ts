import { compile, derivative } from 'mathjs'

export type FunctionSample = {
  x: number
  y: number
}

export function sampleFunction(
  expr: string,
  xMin: number,
  xMax: number,
  steps = 240
): FunctionSample[] {
  const compiled = compile(expr)
  const pts: FunctionSample[] = []
  const dx = (xMax - xMin) / steps
  for (let i = 0; i <= steps; i++) {
    const x = xMin + i * dx
    try {
      const y = Number(compiled.evaluate({ x }))
      if (Number.isFinite(y) && Math.abs(y) < 1e6) {
        pts.push({ x, y })
      }
    } catch {
      // Skip domain singularities
    }
  }
  return pts
}

export function numericalIntegralSimpson(expr: string, a: number, b: number, n = 200): number {
  const compiled = compile(expr)
  const evenN = n % 2 === 0 ? n : n + 1
  const h = (b - a) / evenN
  const f = (x: number) => Number(compiled.evaluate({ x }))
  let sum = f(a) + f(b)
  for (let i = 1; i < evenN; i++) {
    const val = f(a + i * h)
    if (!Number.isFinite(val)) throw new Error('Descontinuidade encontrada no intervalo de integração.')
    sum += (i % 2 === 0 ? 2 : 4) * val
  }
  return (h / 3) * sum
}

export function findNumericalRoots(expr: string, xMin: number, xMax: number, segments = 200): number[] {
  const compiled = compile(expr)
  const f = (x: number) => Number(compiled.evaluate({ x }))
  const roots: number[] = []
  const step = (xMax - xMin) / segments
  for (let i = 0; i < segments; i++) {
    let lo = xMin + i * step
    let hi = lo + step
    let flo = f(lo)
    let fhi = f(hi)
    if (!Number.isFinite(flo) || !Number.isFinite(fhi)) continue
    if (Math.abs(flo) < 1e-9) {
      const root = Number(lo.toFixed(5))
      if (!roots.some((r) => Math.abs(r - root) < 1e-3)) roots.push(root)
      continue
    }
    if (flo * fhi < 0) {
      for (let it = 0; it < 36; it++) {
        const mid = (lo + hi) / 2
        const fmid = f(mid)
        if (flo * fmid <= 0) {
          hi = mid
          fhi = fmid
        } else {
          lo = mid
          flo = fmid
        }
      }
      const root = Number(((lo + hi) / 2).toFixed(5))
      if (!roots.some((r) => Math.abs(r - root) < 1e-3)) roots.push(root)
    }
  }
  return roots
}

export function symbolicDiff(expr: string): string {
  return derivative(expr, 'x').toString()
}

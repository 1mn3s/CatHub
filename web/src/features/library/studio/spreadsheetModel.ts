export function colIndexToLetter(index: number): string {
  let n = index
  let label = ''
  while (n >= 0) {
    label = String.fromCharCode((n % 26) + 65) + label
    n = Math.floor(n / 26) - 1
  }
  return label
}

function letterToColIndex(letters: string): number {
  let result = 0
  for (let i = 0; i < letters.length; i++) {
    result = result * 26 + (letters.charCodeAt(i) - 64)
  }
  return result - 1
}

function parseRef(ref: string): { col: number; row: number } | null {
  const m = ref.toUpperCase().match(/^([A-Z]+)(\d+)$/)
  if (!m) return null
  return { col: letterToColIndex(m[1]), row: Number(m[2]) - 1 }
}

function expandRange(startRef: string, endRef: string): string[] {
  const a = parseRef(startRef)
  const b = parseRef(endRef)
  if (!a || !b) return []
  const c1 = Math.min(a.col, b.col)
  const c2 = Math.max(a.col, b.col)
  const r1 = Math.min(a.row, b.row)
  const r2 = Math.max(a.row, b.row)
  const out: string[] = []
  if ((r2 - r1 + 1) * (c2 - c1 + 1) > 10000 || r1 < 0 || c1 < 0) return out
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      out.push(`${colIndexToLetter(c)}${r + 1}`)
    }
  }
  return out
}

function safeEvalArithmetic(expr: string): number {
  const input = expr.trim()
  if (!input || input.length > 200) return NaN
  let pos = 0
  const skipWs = () => {
    while (pos < input.length && /\s/.test(input[pos])) pos++
  }
  const parseExpr = (): number => {
    let val = parseTerm()
    while (true) {
      skipWs()
      if (input[pos] === '+') {
        pos++
        val += parseTerm()
      } else if (input[pos] === '-') {
        pos++
        val -= parseTerm()
      } else break
    }
    return val
  }
  const parseTerm = (): number => {
    let val = parseUnary()
    while (true) {
      skipWs()
      if (input[pos] === '*') {
        pos++
        val *= parseUnary()
      } else if (input[pos] === '/') {
        pos++
        val /= parseUnary()
      } else break
    }
    return val
  }
  const parseUnary = (): number => {
    skipWs()
    if (input[pos] === '+') {
      pos++
      return parseUnary()
    }
    if (input[pos] === '-') {
      pos++
      return -parseUnary()
    }
    return parsePrimary()
  }
  const parsePrimary = (): number => {
    skipWs()
    if (input[pos] === '(') {
      pos++
      const val = parseExpr()
      skipWs()
      if (input[pos] !== ')') return NaN
      pos++
      return val
    }
    const m = input.slice(pos).match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i)
    if (m) {
      pos += m[0].length
      return Number(m[0])
    }
    return NaN
  }
  const val = parseExpr()
  skipWs()
  return pos === input.length ? val : NaN
}

export function evaluateCell(
  ref: string,
  cells: Record<string, string>,
  visited = new Set<string>(),
  budget = { remaining: 10000 }
): string {
  const raw = cells[ref] ?? ''
  if (!raw.startsWith('=')) return raw
  if (visited.has(ref)) return '#CICLO'
  if (--budget.remaining < 0 || visited.size > 100 || raw.length > 2000) return '#LIMITE'
  const nextVisited = new Set(visited)
  nextVisited.add(ref)

  let formula = raw.slice(1).trim()
  if (/^[A-Za-z]+[1-9]\d*$/.test(formula)) return evaluateCell(formula.toUpperCase(), cells, nextVisited, budget)
  let dependencyError = ''
  const collect = (cellRef: string, nums: number[]) => {
    const value = evaluateCell(cellRef, cells, nextVisited, budget)
    if (value.startsWith('#')) dependencyError = value
    else if (value.trim() && Number.isFinite(Number(value))) nums.push(Number(value))
  }

  const getNumericValues = (argsRaw: string): number[] => {
    const nums: number[] = []
    for (const part of argsRaw.split(',').map((s) => s.trim()).filter(Boolean)) {
      const rangeMatch = part.match(/^([A-Za-z]+\d+):([A-Za-z]+\d+)$/)
      if (rangeMatch) {
        const refs = expandRange(rangeMatch[1], rangeMatch[2])
        if (!refs.length) dependencyError = '#LIMITE'
        for (const cellRef of refs) collect(cellRef, nums)
      } else if (/^[A-Za-z]+\d+$/.test(part)) {
        collect(part.toUpperCase(), nums)
      } else {
        const v = Number(part)
        if (Number.isFinite(v)) nums.push(v)
        else dependencyError = '#ERRO'
      }
    }
    return nums
  }

  for (let pass = 0; pass < 20 && /\b(SUM|AVG|AVERAGE|MIN|MAX|COUNT)\s*\(/i.test(formula); pass++) {
    const previous = formula
    formula = formula.replace(
    /\b(SUM|AVG|AVERAGE|MIN|MAX|COUNT)\s*\(([^()]*)\)/gi,
    (_, fnName: string, argsRaw: string) => {
      const nums = getNumericValues(argsRaw)
      const fn = fnName.toUpperCase()
      if (fn === 'COUNT') return String(nums.length)
      if (!nums.length) return '0'
      if (fn === 'SUM') return String(nums.reduce((a, b) => a + b, 0))
      if (fn === 'AVG' || fn === 'AVERAGE')
        return String(nums.reduce((a, b) => a + b, 0) / nums.length)
      if (fn === 'MIN') return String(Math.min(...nums))
      if (fn === 'MAX') return String(Math.max(...nums))
      return '0'
    }
  )
    if (previous === formula) break
  }
  if (dependencyError) return dependencyError

  let hasCycle = false
  formula = formula.replace(/\b([A-Za-z]+\d+)\b/g, (_, cellRef: string) => {
    const evaluated = evaluateCell(cellRef.toUpperCase(), cells, nextVisited, budget)
    if (evaluated.startsWith('#')) {
      dependencyError = evaluated
      hasCycle = true
      return '0'
    }
    const num = Number(evaluated)
    return Number.isFinite(num) ? String(num) : '0'
  })
  if (hasCycle) return dependencyError

  const result = safeEvalArithmetic(formula)
  if (!Number.isFinite(result)) return '#ERRO'
  return Number.isInteger(result) ? String(result) : String(Number(result.toPrecision(12)))
}


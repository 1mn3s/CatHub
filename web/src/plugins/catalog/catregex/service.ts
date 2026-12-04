export type RegexMatchItem = {
  index: number
  match: string
  groups: string[]
  namedGroups: Record<string, string>
}

export function evaluateRegex(
  pattern: string,
  flags: string,
  sample: string,
  replacement?: string
): {
  matches: RegexMatchItem[]
  replaced: string
  error: string | null
} {
  if (!pattern) return { matches: [], replaced: sample, error: null }
  const cleanFlags = Array.from(new Set(flags.replace(/[^gimsuyd]/g, '').split(''))).join('')
  try {
    const execFlags = cleanFlags.includes('g') ? cleanFlags : cleanFlags + 'g'
    const re = new RegExp(pattern, execFlags)
    const matches: RegexMatchItem[] = []
    let m: RegExpExecArray | null
    let guard = 0
    while ((m = re.exec(sample)) !== null && guard++ < 500) {
      matches.push({
        index: m.index,
        match: m[0],
        groups: m.slice(1),
        namedGroups: m.groups ? { ...m.groups } : {}
      })
      if (m[0].length === 0) re.lastIndex++
    }
    const repRe = new RegExp(pattern, cleanFlags)
    const replaced = replacement !== undefined ? sample.replace(repRe, replacement) : sample
    return { matches, replaced, error: null }
  } catch (err) {
    return {
      matches: [],
      replaced: sample,
      error: err instanceof Error ? err.message : 'Expressão regular inválida'
    }
  }
}

export function explainRegexTokens(pattern: string): Array<{ token: string; meaning: string }> {
  const hints: Array<[RegExp, string, string]> = [
    [/\^/, '^', 'Início da string ou da linha (com flag m)'],
    [/\$/, '$', 'Fim da string ou da linha (com flag m)'],
    [/\\d/, '\\d', 'Qualquer dígito numérico [0-9]'],
    [/\\w/, '\\w', 'Caractere alfanumérico ou underscore [A-Za-z0-9_]'],
    [/\\s/, '\\s', 'Espaço em branco (espaço, tab, quebra de linha)'],
    [/\+/, '+', 'Uma ou mais repetições do item anterior'],
    [/\*/, '*', 'Zero ou mais repetições do item anterior'],
    [/\?/, '?', 'Opcional (0 ou 1) ou quantificador preguiçoso'],
    [/\(/, '(...)', 'Grupo de captura'],
    [/\[/, '[...]', 'Classe de caracteres']
  ]
  return hints.filter(([rx]) => rx.test(pattern)).map(([, token, meaning]) => ({ token, meaning }))
}

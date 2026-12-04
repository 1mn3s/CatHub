export function stripAnsiCodes(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/\u001b\[[0-9;]*[a-zA-Z]/g, '')
}

export type MdnSearchResult = {
  title: string
  slug: string
  summary: string
  url: string
}

export function parseMdnSearchResponse(jsonText: string): MdnSearchResult[] {
  const data = JSON.parse(jsonText) as {
    documents?: Array<{ title?: string; mdn_url?: string; summary?: string }>
  }
  return (data.documents ?? []).slice(0, 12).map((d) => ({
    title: d.title || '',
    slug: d.mdn_url || '',
    summary: d.summary || '',
    url: d.mdn_url ? `https://developer.mozilla.org${d.mdn_url}` : ''
  }))
}

export const OFFLINE_DEV_CHEATS: ReadonlyArray<{
  id: string
  topic: string
  title: string
  content: string
}> = [
  {
    id: 'git-essentials',
    topic: 'git',
    title: 'Git — Comandos Essenciais',
    content: `# Criar branch e trocar
git switch -c feat/minha-feature

# Ver diff staged
git diff --staged

# Desfazer último commit mantendo arquivos staged
git reset --soft HEAD~1

# Histórico compacto em grafo
git log --oneline --graph --decorate -n 15`
  },
  {
    id: 'http-status',
    topic: 'http',
    title: 'Códigos de Status HTTP',
    content: `200 OK · 201 Created · 204 No Content
301 Moved Permanently · 304 Not Modified
400 Bad Request · 401 Unauthorized · 403 Forbidden · 404 Not Found · 409 Conflict · 429 Too Many Requests
500 Internal Server Error · 502 Bad Gateway · 503 Service Unavailable`
  },
  {
    id: 'sql-sqlite',
    topic: 'sql',
    title: 'SQL / SQLite — Consultas Rápidas',
    content: `SELECT category, COUNT(*) AS total, AVG(price) AS media
FROM products
WHERE active = 1
GROUP BY category
HAVING COUNT(*) > 2
ORDER BY total DESC
LIMIT 20;`
  },
  {
    id: 'linux-shell',
    topic: 'bash',
    title: 'Linux / Shell — Diagnóstico Rápido',
    content: `# Espaço em disco e pastas
df -h && du -sh *

# Portas em escuta
ss -tulnp

# Buscar texto recursivamente
grep -rn "termo" ./src`
  }
]

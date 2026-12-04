import type { StudioLanguage } from './types'

type ObjectValue = Record<string, unknown>
const object = (value: unknown): value is ObjectValue => !!value && typeof value === 'object' && !Array.isArray(value)
const text = (value: unknown) => typeof value === 'string'
const number = (value: unknown) => typeof value === 'number' && Number.isFinite(value)
const color = (value: unknown) => typeof value === 'string' && /^#[\da-f]{3}(?:[\da-f]{3})?$/i.test(value)
function items(value: unknown, check: (item: ObjectValue) => boolean, limit = 2000): boolean {
  if (!Array.isArray(value) || value.length > limit) return false
  const ids = new Set<string>()
  return value.every(item => {
    if (!object(item) || !text(item.id) || !item.id || ids.has(item.id as string)) return false
    ids.add(item.id as string)
    return check(item)
  })
}

/** Reject malformed imported data before mounting editors; never replace it with demo content. */
export function validateStudioSource(language: StudioLanguage, source: string): string | null {
  if (!source.trim()) return 'Este documento está vazio. Importe um arquivo ou escolha um modelo.'
  if (source.length > 2_000_000) return 'O arquivo excede o limite de 2 MB.'
  let data: unknown
  try { data = JSON.parse(source) } catch { return 'O arquivo não contém JSON válido. Seu conteúdo foi preservado.' }
  if (!object(data) || !text(data.title)) return 'O documento precisa de um título e de dados válidos.'
  let valid = false
  switch (language) {
    case 'mindmap': {
      const ids = new Set<string>()
      const node = (value: unknown, depth: number): boolean => {
        if (!object(value) || depth > 40 || ids.size >= 2000 || !text(value.id) || !value.id || ids.has(value.id as string)) return false
        ids.add(value.id as string)
        return text(value.label) && color(value.color) && Array.isArray(value.children) && value.children.every(child => node(child, depth + 1))
      }
      valid = node(data.root, 0)
      break
    }
    case 'canvas':
      valid = items(data.nodes, n => [n.x, n.y, n.w, n.h].every(number) && Number(n.w) > 0 && Number(n.h) > 0 && text(n.text) && color(n.color) && ['card', 'sticky', 'title'].includes(String(n.kind))) &&
        items(data.edges, e => text(e.from) && text(e.to) && (data.nodes as ObjectValue[]).some(n => n.id === e.from) && (data.nodes as ObjectValue[]).some(n => n.id === e.to))
      break
    case 'kanban':
      valid = Array.isArray(data.columns) && data.columns.length > 0 && items(data.columns, c => text(c.title) && items(c.cards, card => text(card.title) && text(card.tag) && ['baixa', 'media', 'alta'].includes(String(card.priority))))
      break
    case 'geomap':
      valid = ['world', 'south-america', 'north-america', 'europe', 'asia'].includes(String(data.region)) && items(data.pins, p => text(p.label) && text(p.note) && color(p.color) && number(p.lat) && number(p.lon) && Math.abs(Number(p.lat)) <= 90 && Math.abs(Number(p.lon)) <= 180)
      break
    case 'dashboard':
      valid = text(data.subtitle) && items(data.kpis, k => text(k.label) && text(k.value) && text(k.delta) && ['blue', 'green', 'amber', 'purple'].includes(String(k.accent))) && items(data.bars, b => text(b.label) && number(b.value) && number(b.target) && Number(b.target) > 0)
      break
    case 'datatable':
      valid = Array.isArray(data.columns) && data.columns.length > 0 && items(data.columns, c => text(c.name) && ['text', 'number', 'status', 'check'].includes(String(c.type))) && items(data.rows, r => object(r.cells) && Object.values(r.cells).every(v => text(v) || typeof v === 'boolean'))
      break
    case 'spreadsheet':
      valid = Number.isInteger(data.rows) && Number(data.rows) >= 2 && Number(data.rows) <= 200 && Number.isInteger(data.cols) && Number(data.cols) >= 2 && Number(data.cols) <= 26 && object(data.cells) && Object.entries(data.cells).every(([ref, v]) => /^[A-Z]+[1-9]\d*$/.test(ref) && text(v))
      break
    case 'handwriting':
      valid = ['blank', 'dots', 'ruled'].includes(String(data.paper)) && items(data.strokes, s => color(s.color) && number(s.width) && Number(s.width) > 0 && number(s.opacity) && Number(s.opacity) >= 0 && Number(s.opacity) <= 1 && Array.isArray(s.points) && s.points.length <= 20000 && s.points.every(p => Array.isArray(p) && p.length === 2 && p.every(number)), 10000)
  }
  return valid ? null : 'A estrutura deste documento é inválida ou excede os limites da ferramenta. Corrija os dados ou importe um arquivo compatível; o original foi preservado.'
}

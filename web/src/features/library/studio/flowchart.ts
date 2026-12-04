export type FlowNode = { id: string; label: string; shape: 'step' | 'decision' | 'terminal' }
export type FlowEdge = { from: string; to: string; label: string }
export type Flowchart = { direction: 'LR' | 'RL' | 'TB' | 'BT' | 'TD'; nodes: FlowNode[]; edges: FlowEdge[] }

/** Only enable visual editing when every statement can round-trip without losing syntax. */
export function parseFlowchart(source: string): Flowchart | null {
  const lines = source.trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const header = lines.shift()?.match(/^(?:flowchart|graph)\s+(LR|RL|TB|BT|TD)$/)
  if (!header) return null
  const result: Flowchart = { direction: header[1] as Flowchart['direction'], nodes: [], edges: [] }
  const defined = new Set<string>()
  const node = (raw: string): string | null => {
    const match = raw.trim().match(/^([A-Za-z_]\w*)(?:\[(.+)\]|\{(.+)\}|\(\((.+)\)\)|\((.+)\))?$/)
    if (!match) return null
    const [, id, step, decision, circle, terminal] = match
    const labelRaw = step ?? decision ?? circle ?? terminal
    // Double-circle syntax is preserved in source mode (not a supported visual shape).
    if (circle !== undefined) return null
    let label = labelRaw ?? id
    if (label.startsWith('"')) {
      try { label = JSON.parse(label) as string } catch { return null }
    } else if (/["[\]{}()|<>]/.test(label)) return null
    const existing = result.nodes.find(n => n.id === id)
    if (labelRaw !== undefined && defined.has(id)) return null
    const shape = decision !== undefined ? 'decision' : terminal !== undefined ? 'terminal' : 'step'
    if (existing && labelRaw !== undefined) Object.assign(existing, { label, shape })
    else if (!existing) result.nodes.push({ id, label, shape })
    if (labelRaw !== undefined) defined.add(id)
    return id
  }
  for (const line of lines) {
    if (line.startsWith('%%{')) return null
    if (line.startsWith('%%')) continue
    const edge = line.match(/^(.*?)\s*-->\s*(?:\|([^|]*)\|\s*)?(.*?)$/)
    if (edge) {
      const from = node(edge[1]), to = node(edge[3])
      if (!from || !to || /["<>\n]/.test(edge[2] || '')) return null
      result.edges.push({ from, to, label: edge[2] || '' })
    } else if (!node(line)) return null
  }
  return result.nodes.length <= 150 && result.edges.length <= 300 ? result : null
}

export function serializeFlowchart(data: Flowchart): string {
  const label = (value: string) => JSON.stringify(value.replace(/[<>]/g, '').replace(/[\r\n]/g, ' '))
  return [`flowchart ${data.direction}`, ...data.nodes.map(n => {
    const text = label(n.label || n.id)
    return `  ${n.id}${n.shape === 'decision' ? `{${text}}` : n.shape === 'terminal' ? `(${text})` : `[${text}]`}`
  }), ...data.edges.map(e => `  ${e.from} -->${e.label ? `|${e.label.replace(/[|"<>\r\n]/g, ' ')}|` : ''} ${e.to}`)].join('\n')
}

import type { MindmapNode } from './types'

export function updateTree(node: MindmapNode, id: string, update: (node: MindmapNode) => MindmapNode): MindmapNode {
  return node.id === id ? update(node) : { ...node, children: node.children.map(child => updateTree(child, id, update)) }
}
export function removeNode(node: MindmapNode, id: string): MindmapNode {
  return { ...node, children: node.children.filter(child => child.id !== id).map(child => removeNode(child, id)) }
}
export function flattenTree(root: MindmapNode): Array<{ node: MindmapNode; parent: MindmapNode | null; depth: number }> {
  const result: ReturnType<typeof flattenTree> = []
  const walk = (node: MindmapNode, parent: MindmapNode | null, depth: number) => {
    result.push({ node, parent, depth })
    node.children.forEach(child => walk(child, node, depth + 1))
  }
  walk(root, null, 0)
  return result
}
export function moveMindmapNode(root: MindmapNode, id: string, parentId: string): MindmapNode {
  const moving = flattenTree(root).find(item => item.node.id === id)
  if (!moving?.parent || !flattenTree(root).some(item => item.node.id === parentId) || flattenTree(moving.node).some(item => item.node.id === parentId)) return root
  return updateTree(removeNode(root, id), parentId, node => ({ ...node, collapsed: false, children: [...node.children, moving.node] }))
}
export function wrapLabel(label: string, length = 24, maxLines = 3): string[] {
  const words = label.trim().split(/\s+/).flatMap(word => word.match(new RegExp(`.{1,${length}}`, 'gu')) || [''])
  const lines: string[] = ['']
  for (const word of words) {
    const last = lines.length - 1
    if (lines[last] && lines[last].length + word.length + 1 > length) lines.push(word)
    else lines[last] += `${lines[last] ? ' ' : ''}${word}`
  }
  return lines.length > maxLines ? [...lines.slice(0, maxLines - 1), lines[maxLines - 1].slice(0, length - 1) + '…'] : lines
}
export function layoutMindmap(root: MindmapNode) {
  const items: Array<{ node: MindmapNode; x: number; y: number; parentX?: number; parentY?: number }> = []
  let row = 0
  const walk = (node: MindmapNode, depth: number): (typeof items)[number] => {
    const children = node.collapsed ? [] : node.children.map(child => walk(child, depth + 1))
    const item = { node, x: 120 + depth * 235, y: children.length ? (children[0].y + children.at(-1)!.y) / 2 : 60 + row++ * 100 }
    items.push(item)
    children.forEach(child => { child.parentX = item.x; child.parentY = item.y })
    return item
  }
  walk(root, 0)
  return { items, width: Math.max(...items.map(item => item.x)) + 125, height: Math.max(260, row * 100 + 20) }
}

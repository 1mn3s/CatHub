import { useId, useMemo, useRef, useState } from 'react'
import {
  defaultHandwriting,
  makeId,
  safeParseJson,
  type HandwritingData,
  type HandwritingStroke
} from './types'

const INK_COLORS = ['#0f172a', '#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed']

function pointsToPath(points: Array<[number, number]>): string {
  if (!points.length) return ''
  if (points.length === 1) return `M ${points[0][0]} ${points[0][1]} L ${points[0][0] + 0.1} ${points[0][1] + 0.1}`
  return points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ')
}

export function HandwritingBlock({
  source,
  onChange,
  readOnly = false
}: {
  source: string
  onChange?: (next: string) => void
  readOnly?: boolean
}) {
  const data = useMemo<HandwritingData>(() => {
    const parsed = safeParseJson<Partial<HandwritingData>>(source, {})
    const fallback = defaultHandwriting()
    return {
      title: typeof parsed.title === 'string' ? parsed.title : fallback.title,
      paper:
        parsed.paper === 'blank' || parsed.paper === 'dots' || parsed.paper === 'ruled'
          ? parsed.paper
          : fallback.paper,
      strokes: Array.isArray(parsed.strokes) ? parsed.strokes : fallback.strokes
    }
  }, [source])

  const [tool, setTool] = useState<'pen' | 'highlighter' | 'eraser'>('pen')
  const [color, setColor] = useState('#0f172a')
  const [width, setWidth] = useState(2.5)
  const [activeStroke, setActiveStroke] = useState<HandwritingStroke | null>(null)
  const activeStrokeRef = useRef<HandwritingStroke | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const paperId = useId().replace(/[^a-z0-9]/gi, '')

  const commit = (next: HandwritingData) => {
    if (readOnly) return
    onChange?.(JSON.stringify(next))
  }

  const getSvgCoords = (e: React.PointerEvent<SVGSVGElement>): [number, number] => {
    const matrix = svgRef.current!.getScreenCTM()
    if (!matrix) return [0, 0]
    const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse())
    return [Math.max(0, Math.min(800, Math.round(point.x * 10) / 10)), Math.max(0, Math.min(280, Math.round(point.y * 10) / 10))]
  }

  const eraseNear = (pt: [number, number]) => {
    const [px, py] = pt
    const filtered = data.strokes.filter(
      (s) => !s.points.some(([x, y]) => Math.hypot(x - px, y - py) < 14)
    )
    if (filtered.length !== data.strokes.length) {
      commit({ ...data, strokes: filtered })
    }
  }

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (readOnly || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const pt = getSvgCoords(e)
    if (tool === 'eraser') {
      eraseNear(pt)
      return
    }
    const stroke: HandwritingStroke = {
      id: makeId('st'),
      color,
      width: tool === 'highlighter' ? 14 : width,
      opacity: tool === 'highlighter' ? 0.35 : 1,
      points: [pt]
    }
    activeStrokeRef.current = stroke
    setActiveStroke(stroke)
  }

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (readOnly) return
    if (tool === 'eraser') {
      if (e.buttons === 1) eraseNear(getSvgCoords(e))
      return
    }
    const stroke = activeStrokeRef.current
    if (!stroke) return
    const pt = getSvgCoords(e)
    const last = stroke.points[stroke.points.length - 1]
    if (last && Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 2.2) return
    const next = { ...stroke, points: [...stroke.points, pt] }
    activeStrokeRef.current = next
    setActiveStroke(next)
  }

  const handlePointerUp = () => {
    const stroke = activeStrokeRef.current
    if (!stroke) return
    commit({ ...data, strokes: [...data.strokes, stroke] })
    activeStrokeRef.current = null
    setActiveStroke(null)
  }

  return (
    <div className="studio-block" contentEditable={false} aria-label="Bloco Handwriting">
      <div className="studio-header">
        <input
          className="studio-title-input"
          value={data.title}
          readOnly={readOnly}
          aria-label="Título do handwriting"
          onChange={(e) => commit({ ...data, title: e.target.value })}
        />
        {!readOnly && (
          <div className="studio-toolbar">
            <button
              type="button"
              className={`studio-btn ${tool === 'pen' ? 'active' : ''}`}
              onClick={() => setTool('pen')}
            >
              Caneta
            </button>
            <button
              type="button"
              className={`studio-btn ${tool === 'highlighter' ? 'active' : ''}`}
              onClick={() => setTool('highlighter')}
            >
              Marca-texto
            </button>
            <button
              type="button"
              className={`studio-btn ${tool === 'eraser' ? 'active' : ''}`}
              onClick={() => setTool('eraser')}
            >
              Borracha
            </button>
            {INK_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={`Cor da tinta ${c}`}
                onClick={() => {
                  setColor(c)
                  if (tool === 'eraser') setTool('pen')
                }}
                style={{
                  width: 18,
                  height: 18,
                  borderRadius: '50%',
                  background: c,
                  border: color === c ? '2px solid #94a3b8' : '1px solid #cbd5e1',
                  cursor: 'pointer'
                }}
              />
            ))}
            <select
              className="studio-select"
              aria-label="Espessura do traço"
              value={String(width)}
              onChange={(e) => setWidth(Number(e.target.value))}
            >
              <option value="1.5">Fino</option>
              <option value="2.5">Médio</option>
              <option value="5">Grosso</option>
            </select>
            <select
              className="studio-select"
              aria-label="Tipo de papel"
              value={data.paper}
              onChange={(e) =>
                commit({ ...data, paper: e.target.value as HandwritingData['paper'] })
              }
            >
              <option value="dots">Pontilhado</option>
              <option value="ruled">Pautado</option>
              <option value="blank">Liso</option>
            </select>
            <button
              type="button"
              className="studio-btn"
              disabled={!data.strokes.length}
              onClick={() => commit({ ...data, strokes: data.strokes.slice(0, -1) })}
            >
              Remover último traço
            </button>
            <button
              type="button"
              className="studio-btn danger"
              disabled={!data.strokes.length}
              onClick={() => { if (window.confirm('Limpar todos os traços? Você pode desfazer essa ação.')) commit({ ...data, strokes: [] }) }}
            >
              Limpar
            </button>
          </div>
        )}
      </div>

      <div className={`studio-handwriting-stage paper-${data.paper}`}>
        <svg
          ref={svgRef}
          className="studio-handwriting-svg"
          viewBox="0 0 800 280"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={() => { activeStrokeRef.current = null; setActiveStroke(null) }}
        >
          <defs><pattern id={paperId} width="18" height={data.paper === 'ruled' ? 26 : 18} patternUnits="userSpaceOnUse">
            <rect width="18" height={data.paper === 'ruled' ? 26 : 18} fill="#ffffff" />
            {data.paper === 'dots' && <circle cx="2" cy="2" r="1" fill="#cbd5e1" />}
            {data.paper === 'ruled' && <path d="M0 25 H18" stroke="#e2e8f0" strokeWidth="1" />}
          </pattern></defs>
          <rect width="800" height="280" fill={`url(#${paperId})`} />
          {data.strokes.map((stroke) => (
            <path
              key={stroke.id}
              d={pointsToPath(stroke.points)}
              fill="none"
              stroke={stroke.color}
              strokeWidth={stroke.width}
              strokeOpacity={stroke.opacity}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          ))}
          {activeStroke && (
            <path
              d={pointsToPath(activeStroke.points)}
              fill="none"
              stroke={activeStroke.color}
              strokeWidth={activeStroke.width}
              strokeOpacity={activeStroke.opacity}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
        </svg>
      </div>
    </div>
  )
}

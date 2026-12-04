import { lazy, Suspense, useMemo, useState } from 'react'
import { MERMAID_TEMPLATES, makeId } from './types'
import { parseFlowchart, serializeFlowchart, type Flowchart, type FlowNode } from './flowchart'

const BlockPreview = lazy(() => import('../BlockPreview'))

export function MermaidEditor({ source, onChange, readOnly = false }: {
  source: string; onChange?: (source: string) => void; readOnly?: boolean
}) {
  const chart = useMemo(() => parseFlowchart(source), [source])
  const [code, setCode] = useState(() => !parseFlowchart(source))
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [label, setLabel] = useState('')
  const update = (next: Flowchart) => onChange?.(serializeFlowchart(next))
  const addNode = (shape: FlowNode['shape']) => {
    if (chart) update({ ...chart, nodes: [...chart.nodes, { id: makeId('N').replaceAll('-', '_'), label: shape === 'decision' ? 'Condição?' : 'Nova etapa', shape }] })
  }
  return <div className="studio-block studio-mermaid-editor" aria-label="Editor de fluxogramas">
    <div className="studio-header">
      <strong>Fluxograma / diagrama</strong>
      <div className="studio-toolbar">
        {!readOnly && <>
          <select className="studio-select" aria-label="Modelo de diagrama" value="" onChange={e => {
            const template = MERMAID_TEMPLATES.find(t => t.id === e.target.value)
            if (template && window.confirm('Substituir o diagrama por este modelo? Você pode desfazer essa ação.')) { setCode(!parseFlowchart(template.code)); onChange?.(template.code) }
          }}>
            <option value="">Escolher modelo…</option>
            {MERMAID_TEMPLATES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <button type="button" className="studio-btn" aria-pressed={code || !chart} disabled={!chart} onClick={() => setCode(v => !v)}>{code ? 'Edição visual' : 'Editar código'}</button>
        </>}
      </div>
    </div>
    <div className={readOnly ? '' : 'studio-diagram-layout'}>
      {!readOnly && <div className="studio-diagram-controls">
        {chart && !code ? <>
          <p className="studio-help">Crie etapas e conecte os destinos. O desenho se organiza automaticamente.</p>
          <label>Direção <select className="studio-select" aria-label="Direção do fluxograma" value={chart.direction} onChange={e => update({ ...chart, direction: e.target.value as Flowchart['direction'] })}>
            <option value="LR">Esquerda → direita</option><option value="TB">Cima → baixo</option><option value="RL">Direita → esquerda</option><option value="BT">Baixo → cima</option><option value="TD">Vertical</option>
          </select></label>
          <div className="studio-toolbar"><button type="button" className="studio-btn primary" onClick={() => addNode('step')}>+ Etapa</button><button type="button" className="studio-btn" onClick={() => addNode('decision')}>+ Decisão</button><button type="button" className="studio-btn" onClick={() => addNode('terminal')}>+ Início / fim</button></div>
          {chart.nodes.map(n => <div key={n.id} className="studio-flow-node-row">
            <input className="studio-input" aria-label={`Texto da etapa ${n.id}`} value={n.label} onChange={e => update({ ...chart, nodes: chart.nodes.map(item => item.id === n.id ? { ...item, label: e.target.value } : item) })} />
            <select className="studio-select" aria-label={`Forma da etapa ${n.id}`} value={n.shape} onChange={e => update({ ...chart, nodes: chart.nodes.map(item => item.id === n.id ? { ...item, shape: e.target.value as FlowNode['shape'] } : item) })}><option value="step">Etapa</option><option value="decision">Decisão</option><option value="terminal">Início / fim</option></select>
            <button type="button" className="studio-btn danger" aria-label={`Remover etapa ${n.label}`} onClick={() => update({ ...chart, nodes: chart.nodes.filter(item => item.id !== n.id), edges: chart.edges.filter(edge => edge.from !== n.id && edge.to !== n.id) })}>×</button>
          </div>)}
          <fieldset className="studio-flow-connect"><legend>Conectar etapas</legend>
            <select className="studio-select" aria-label="Origem da conexão" value={from} onChange={e => setFrom(e.target.value)}><option value="">Origem…</option>{chart.nodes.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}</select>
            <select className="studio-select" aria-label="Destino da conexão" value={to} onChange={e => setTo(e.target.value)}><option value="">Destino…</option>{chart.nodes.map(n => <option key={n.id} value={n.id}>{n.label}</option>)}</select>
            <input className="studio-input" aria-label="Legenda da conexão" placeholder="Legenda (opcional)" value={label} onChange={e => setLabel(e.target.value)} />
            <button type="button" className="studio-btn" disabled={!chart.nodes.some(n => n.id === from) || !chart.nodes.some(n => n.id === to) || from === to || chart.edges.some(e => e.from === from && e.to === to && e.label === label)} onClick={() => { update({ ...chart, edges: [...chart.edges, { from, to, label }] }); setLabel('') }}>Conectar etapas</button>
          </fieldset>
          {chart.edges.map((e, i) => <div className="studio-flow-edge-row" key={`${e.from}-${e.to}-${i}`}><span>{chart.nodes.find(n => n.id === e.from)?.label} → {chart.nodes.find(n => n.id === e.to)?.label}{e.label && ` (${e.label})`}</span><button type="button" className="studio-btn danger" aria-label={`Remover conexão ${i + 1}`} onClick={() => update({ ...chart, edges: chart.edges.filter((_, index) => index !== i) })}>×</button></div>)}
        </> : <>
          {!chart && <p className="studio-help">Este diagrama usa sintaxe avançada. Edite o código; seu conteúdo é mantido integralmente.</p>}
          <textarea className="studio-source-editor" aria-label="Código do fluxograma" spellCheck={false} value={source} onChange={e => { setCode(true); onChange?.(e.target.value) }} />
        </>}
      </div>}
      <Suspense fallback={<p role="status">Preparando diagrama…</p>}><BlockPreview language="mermaid" source={source} /></Suspense>
    </div>
  </div>
}

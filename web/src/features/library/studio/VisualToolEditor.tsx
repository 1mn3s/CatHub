import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { isStudioLanguage, type StudioLanguage } from './types'
import { validateStudioSource } from './validation'
import { downloadFile, downloadSvg } from './download'
import './studio.css'

const Blocks = lazy(() => import('./StudioBlockRenderer'))
const Mermaid = lazy(() => import('./MermaidEditor').then(module => ({ default: module.MermaidEditor })))

export default function VisualToolEditor({ language, source, onChange, readOnly = false }: {
  language: StudioLanguage | 'mermaid'; source: string; onChange?: (next: string) => void; readOnly?: boolean
}) {
  const host = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const history = useRef<{ past: string[]; future: string[]; current: string }>({ past: [], future: [], current: source })
  const [, redraw] = useState(0)
  const [expanded, setExpanded] = useState(false)
  const [error, setError] = useState('')
  const invalid = isStudioLanguage(language) ? validateStudioSource(language, source) : null
  useEffect(() => {
    // External document replacement must not expose the previous document through undo.
    if (history.current.current !== source) history.current = { past: [], future: [], current: source }
    redraw(n => n + 1)
  }, [source])
  useEffect(() => {
    if (!expanded) return
    const exit = (event: KeyboardEvent) => { if (event.key === 'Escape') setExpanded(false) }
    document.addEventListener('keydown', exit)
    return () => document.removeEventListener('keydown', exit)
  }, [expanded])
  const update = (next: string) => {
    if (readOnly || next === source) return
    const state = history.current
    state.past = [...state.past, source].slice(-80)
    let bytes = state.past.reduce((sum, value) => sum + value.length, 0)
    while (bytes > 4_000_000 && state.past.length > 1) bytes -= state.past.shift()!.length
    state.future = []
    state.current = next
    setError('')
    onChange?.(next)
    redraw(n => n + 1)
  }
  const travel = (direction: 'past' | 'future') => {
    const state = history.current
    const next = state[direction].pop()
    if (next === undefined) return
    state[direction === 'past' ? 'future' : 'past'].push(source)
    state.current = next
    onChange?.(next)
    redraw(n => n + 1)
  }
  let title = language as string
  if (language !== 'mermaid' && !invalid) title = String(JSON.parse(source).title || language)
  return <div ref={host} className={`studio-tool-editor${expanded ? ' expanded' : ''}`}>
    <div className="studio-tool-actions" role="toolbar" aria-label="Ações do documento visual">
      {!readOnly && <>
        <button type="button" className="studio-btn" disabled={!history.current.past.length} onClick={() => travel('past')}>Desfazer alteração</button>
        <button type="button" className="studio-btn" disabled={!history.current.future.length} onClick={() => travel('future')}>Refazer alteração</button>
        <button type="button" className="studio-btn" onClick={() => file.current?.click()}>Importar {language === 'mermaid' ? 'diagrama' : 'JSON'}</button>
        <input ref={file} hidden type="file" accept={language === 'mermaid' ? '.mmd,.mermaid,.txt' : '.json'} onChange={async e => {
          const input = e.currentTarget, selected = input.files?.[0]
          input.value = ''
          if (!selected) return
          if (selected.size > 2_000_000) { setError('Importe um arquivo de até 2 MB.'); return }
          try {
            const text = await selected.text()
            const problem = isStudioLanguage(language) ? validateStudioSource(language, text) : text.length > 16000 ? 'Diagrama limitado a 16 mil caracteres.' : null
            if (problem) { setError(problem); return }
            if (window.confirm('Substituir o conteúdo pelo arquivo importado? Você pode desfazer essa ação.')) update(text)
          } catch { setError('Não foi possível ler o arquivo. Tente novamente.') }
        }} />
      </>}
      <button type="button" className="studio-btn" onClick={() => downloadFile(`${title}.${language === 'mermaid' ? 'mmd' : 'json'}`, source, language === 'mermaid' ? 'text/plain' : 'application/json')}>Exportar {language === 'mermaid' ? 'diagrama' : 'JSON'}</button>
      {['mindmap', 'geomap', 'handwriting', 'mermaid'].includes(language) && <button type="button" className="studio-btn" disabled={!!invalid} onClick={() => {
        const svg = host.current?.querySelector<SVGSVGElement>('svg')
        if (svg) downloadSvg(svg, title)
        else setError('Aguarde a prévia terminar antes de exportar.')
      }}>Exportar SVG</button>}
      <button type="button" className="studio-btn" aria-pressed={expanded} onClick={() => setExpanded(v => !v)}>{expanded ? 'Sair da tela ampliada' : 'Ampliar editor'}</button>
    </div>
    {error && <p className="studio-notice" role="alert">{error}</p>}
    {invalid ? <div className="studio-block"><p role="alert">{invalid}</p>{!readOnly && <label>Corrigir dados do documento<textarea className="studio-source-editor" aria-label="Dados do documento visual" value={source} onChange={e => update(e.target.value)} /></label>}</div> : <Suspense fallback={<p role="status">Abrindo ferramenta…</p>}>
      {language === 'mermaid' ? <Mermaid source={source} onChange={update} readOnly={readOnly} /> : <Blocks language={language} source={source} onChange={update} readOnly={readOnly} />}
    </Suspense>}
  </div>
}

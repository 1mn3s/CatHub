import { lazy, Suspense, useEffect, useState } from 'react'
import type { NoteDoc } from '../../types'
import { isStudioLanguage } from './studio/types'
import { updateVisualSource, visualSource } from './documentViews'
import type { DocumentView } from './documentViews'

const StudioBlockRenderer = lazy(() => import('./studio/StudioBlockRenderer'))
const BlockPreview = lazy(() => import('./BlockPreview'))

export default function VisualDocument({ content, view, onChange }: {
  content: NoteDoc; view: DocumentView; onChange: (doc: NoteDoc) => void
}) {
  const [doc, setDoc] = useState(content)
  useEffect(() => setDoc(content), [content])
  const source = visualSource(doc, view)
  const update = (next: string) => {
    const updated = updateVisualSource(doc, view, next)
    setDoc(updated)
    onChange(updated)
  }
  return <section className="visual-document" aria-label="Editor visual do documento">
    <Suspense fallback={<p role="status">Abrindo documento visual…</p>}>
      {isStudioLanguage(view)
        ? <StudioBlockRenderer language={view} source={source} onChange={update} />
        : <div className="document-diagram">
          <label>Conteúdo do fluxograma
            <textarea aria-label="Código do fluxograma" value={source} onChange={event => update(event.target.value)} spellCheck={false} />
          </label>
          <BlockPreview language="mermaid" source={source} />
        </div>}
    </Suspense>
  </section>
}

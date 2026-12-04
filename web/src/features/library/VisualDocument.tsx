import { lazy, Suspense, useEffect, useState } from 'react'
import type { NoteDoc } from '../../types'
import { isStudioLanguage } from './studio/types'
import { updateVisualSource, visualSource } from './documentViews'
import type { DocumentView } from './documentViews'

const VisualToolEditor = lazy(() => import('./studio/VisualToolEditor'))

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
      {(isStudioLanguage(view) || view === 'mermaid') && <VisualToolEditor key={view} language={view} source={source} onChange={update} />}
    </Suspense>
  </section>
}

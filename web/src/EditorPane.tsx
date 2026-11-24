import type { NoteDoc, PageMeta } from './api'
import { AsyncFeature } from './components/AsyncFeature'

const loadEditor = () =>
  import('./EditorPaneImpl').then((module) => ({ default: module.EditorPane }))

export type EditorPaneProps = {
  content: NoteDoc
  onChange: (content: NoteDoc) => void
  onError: (message: string) => void
  documents?: PageMeta[]
  onOpenDocument?: (id: string) => void
}

export function EditorPane(props: EditorPaneProps) {
  return (
    <AsyncFeature loader={loadEditor} label="editor">
      {(RichEditor) => <RichEditor {...props} />}
    </AsyncFeature>
  )
}

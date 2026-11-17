import type { NoteDoc } from './api'
import { AsyncFeature } from './components/AsyncFeature'

const loadEditor = () =>
  import('./EditorPaneImpl').then((module) => ({ default: module.EditorPane }))

type Props = {
  content: NoteDoc
  onChange: (content: NoteDoc) => void
  onError: (message: string) => void
}

export function EditorPane(props: Props) {
  return (
    <AsyncFeature loader={loadEditor} label="editor">
      {(RichEditor) => <RichEditor {...props} />}
    </AsyncFeature>
  )
}

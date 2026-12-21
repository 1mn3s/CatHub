import type { NoteDoc, PageMeta } from './api'
import { AsyncFeature } from './components/AsyncFeature'

const loadEditor = () =>
  import('./EditorPaneImpl').then((module) => ({ default: module.EditorPane }))

export type EditorHeading = {
  level: number
  text: string
  index: number
}

export type EditorMetrics = {
  chars: number
  words: number
  headings: EditorHeading[]
}

export type EditorControls = {
  focusStart: () => void
  focusEnd: () => void
}

export type EditorPaneProps = {
  documentId?: string
  primary?: boolean
  onDetach?: (id: string) => void
  content: NoteDoc
  onChange: (content: NoteDoc) => void
  onChangeLazy?: (getContent: () => NoteDoc) => void
  onError: (message: string) => void
  documents?: PageMeta[]
  onOpenDocument?: (id: string) => void
  onMetrics?: (metrics: EditorMetrics) => void
  onCreateFlashcard?: (selectedText: string) => void
  onOpenAssetPreview?: (asset: { href: string; name: string }) => void
  onFocusTitle?: () => void
  onReady?: (controls: EditorControls | null) => void
  readOnly?: boolean
}

export function EditorPane(props: EditorPaneProps) {
  return (
    <AsyncFeature loader={loadEditor} label="editor">
      {(RichEditor) => <RichEditor key={props.documentId} {...props} />}
    </AsyncFeature>
  )
}

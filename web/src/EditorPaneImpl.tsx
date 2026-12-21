import { readPrivateText, removePrivateText } from './features/security/browserVault'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useId, useMemo, useRef, useState } from 'react'
import { useEditor, useEditorState, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { RichImage, ParagraphIndent } from './features/library/RichImage'
import { readAutoImageLayout, setAutoImageLayoutPref } from './features/library/editorPreferences'
import Placeholder from '@tiptap/extension-placeholder'
import { TableKit } from '@tiptap/extension-table'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details'
import { BubbleMenu } from '@tiptap/react/menus'
import { history, undoDepth, redoDepth } from '@tiptap/pm/history'
import { Schema } from '@tiptap/pm/model'
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state'
import type { ChainedCommands, Editor } from '@tiptap/core'
import {
  HighlightedCode,
  Columns,
  Column,
  Callout,
  TextHighlight,
  InlineMath
} from './features/library/AdvancedBlocks'
import { VideoBlock } from './features/library/VideoBlock'
import type { VideoInsertResult } from './features/library/VideoInsertDialog'
import { ContextMenu } from './components/ContextMenu'

const VideoInsertDialog = lazy(() =>
  import('./features/library/VideoInsertDialog').then((m) => ({ default: m.VideoInsertDialog }))
)
import { defaultSourceForStudio } from './features/library/studio/types'
import { DocumentViewAttribute } from './features/library/DocumentViewAttribute'
import {
  EditorKeyboardFlow,
  handleEditorTab,
  looksLikeMarkdown,
  normalizeSearchText
} from './features/library/editorKeyboardFlow'
import { SearchHighlight, searchHighlightKey } from './features/library/searchHighlight'
import { BilingualSpellcheck, type SpellingMenu } from './features/library/BilingualSpellcheck'
import { EditorBlockHandle } from './features/library/EditorBlockHandle'
import { usePlugins } from './features/plugins/PluginsContext'
import { computeEditorMetrics } from './features/library/docMetrics'
import type { EditorMetrics, EditorPaneProps } from './EditorPane'
import {
  Bold,
  BookA,
  Italic,
  Languages,
  Underline,
  Strikethrough,
  Code,
  Code2,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  ListTodo,
  Quote,
  ImagePlus,
  Link2,
  Undo2,
  Redo2,
  Minus,
  CloudUpload,
  Paperclip,
  Highlighter,
  Search,
  Layers,
  RemoveFormatting,
  Table,
  Calculator,
  GitBranch,
  BarChart3,
  ChevronDownSquare,
  Columns2,
  Sigma,
  Info,
  Lightbulb,
  AlertTriangle,
  BookOpen,
  ExternalLink,
  Copy,
  Pencil,
  Unlink,
  Check,
  ChevronDown,
  Sparkles,
  X,
  Kanban,
  MapPin,
  LayoutDashboard,
  FileSpreadsheet,
  Frame,
  PenTool,
  Network,
  Film,
  Download
} from 'lucide-react'
import { download, uploadImage } from './api'
import { textToNoteDoc, uploadWorkspaceAsset } from './features/library/fileImport'
import type { NoteDoc } from './api'
import { useAI, useAIActions } from './features/ai/AIContext'
import type { Action } from './features/ai/AIContext'

const allowedLink = (url: string) => /^https?:\/\//i.test(url) || /^mailto:/i.test(url)
const isHttpUrl = (url: string) => /^https?:\/\//i.test(url)

function findPlainUrlAtOffset(text: string, offset: number): string | null {
  const re = /https?:\/\/[^\s<>()[\]"']+/gi
  let match: RegExpExecArray | null
  while ((match = re.exec(text))) {
    const start = match.index
    const raw = match[0].replace(/[.,;:!?]+$/, '')
    const end = start + raw.length
    if (offset >= start && offset <= end && isHttpUrl(raw)) {
      return raw
    }
  }
  return null
}

// prosemirror-history keeps a module-level reference to the plugins of the last
// edited state. Its plugin closures retain the entire destroyed TipTap editor.
// Replace that cache entry using a detached state with no editor, view or user data.
// No transaction is dispatched to either live pane.
function releaseHistoryReferences() {
  const state = EditorState.create({
    schema: new Schema({ nodes: { doc: { content: 'text*' }, text: {} } }),
    plugins: [history()]
  })
  state.apply(state.tr.insertText(' '))
}

function EditorAISelectionBar({
  selectedText,
  onOffer
}: {
  selectedText: string
  onOffer: (action: Action) => void
}) {
  const ai = useAI()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const mode = ai.info?.settings.mode
  const canShow =
    (mode === 'LOCAL_SERVER' || mode === 'GEMINI' || mode === 'CLOUD') &&
    Boolean(ai.info?.settings.consent) &&
    Boolean(selectedText.trim())

  useEffect(() => {
    if (!canShow) setOpen(false)
  }, [canShow])

  useEffect(() => {
    if (!open) return
    const onOutside = (event: MouseEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onOutside)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  if (!canShow) return null

  return (
    <div ref={wrapRef} className="bubble-ai-wrap">
      <button
        type="button"
        className={`bubble-ai-btn ${open ? 'active' : ''}`}
        aria-label="Ações de IA para seleção"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={ai.busy}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((v) => !v)}
      >
        <Sparkles size={13} aria-hidden="true" />
        <span>IA</span>
        <ChevronDown size={11} aria-hidden="true" />
      </button>
      {open && (
        <div className="bubble-ai-menu" role="menu" aria-label="Ações de IA para seleção">
          {(
            [
              ['correct', 'Corrigir'],
              ['summarize', 'Resumir'],
              ['explain', 'Explicar'],
              ['translate', 'Traduzir']
            ] as const
          ).map(([action, label]) => (
            <button
              type="button"
              role="menuitem"
              key={action}
              aria-label={`IA: ${label} seleção`}
              disabled={!selectedText.trim() || ai.busy}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setOpen(false)
                onOffer(action)
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export function EditorPane({
  documentId, primary, onDetach,
  content,
  onChange,
  onChangeLazy,
  onError,
  documents = [],
  onOpenDocument,
  onMetrics,
  onCreateFlashcard,
  onOpenAssetPreview,
  onFocusTitle,
  onReady,
  readOnly = false
}: EditorPaneProps) {
  const lifetime = useRef(new AbortController())
  const frames = useRef(new Set<number>())
  const copyTimer = useRef<number | undefined>(undefined)
  const scheduleFrame = useCallback((task: () => void) => {
    const frame = window.requestAnimationFrame(() => {
      frames.current.delete(frame)
      if (!lifetime.current.signal.aborted) task()
    })
    frames.current.add(frame)
  }, [])
  const ai = useAIActions()
  const { openPlugin, isEnabled } = usePlugins()
  const catVideoEnabled = isEnabled('catvideo')
  const catVideoEnabledRef = useRef(catVideoEnabled)
  catVideoEnabledRef.current = catVideoEnabled
  const hintId = useId()
  const wrapRef = useRef<HTMLDivElement>(null)
  const uploadRef = useRef<HTMLInputElement>(null)
  const fileUploadRef = useRef<HTMLInputElement>(null)
  const linkInputRef = useRef<HTMLInputElement>(null)
  const findInputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [videoDialog, setVideoDialog] = useState<{
    open: boolean
    initialUrl: string
    insertAfterPos: number | null
  }>({ open: false, initialUrl: '', insertAfterPos: null })
  const [spellingMenu, setSpellingMenu] = useState<SpellingMenu | null>(null)
  const [autoImageLayout, setAutoImageLayout] = useState(readAutoImageLayout)
  useEffect(() => {
    const onPrefs = (event: Event) => {
      const detail = (event as CustomEvent<{ autoImageLayout?: boolean }>).detail
      setAutoImageLayout(
        detail?.autoImageLayout !== undefined ? detail.autoImageLayout !== false : readAutoImageLayout()
      )
    }
    window.addEventListener('cathub:editor-prefs-changed', onPrefs)
    return () => window.removeEventListener('cathub:editor-prefs-changed', onPrefs)
  }, [])
  const [linkContextMenu, setLinkContextMenu] = useState<{
    x: number
    y: number
    href: string
    insertAfterPos: number
  } | null>(null)
  const [fileDropActive, setFileDropActive] = useState(false)
  const [slashHidden, setSlashHidden] = useState(false)
  const [slashIndex, setSlashIndex] = useState(0)
  const [wikiHidden, setWikiHidden] = useState(false)
  const [wikiIndex, setWikiIndex] = useState(0)
  const [findOpen, setFindOpen] = useState(false)
  const [advancedTools, setAdvancedTools] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [debouncedFindQuery, setDebouncedFindQuery] = useState('')
  const [replaceQuery, setReplaceQuery] = useState('')
  const [showReplace, setShowReplace] = useState(false)
  const [matchCase, setMatchCase] = useState(false)
  const [findIdx, setFindIdx] = useState(0)
  const [linkPopover, setLinkPopover] = useState<{ open: boolean; value: string }>({
    open: false,
    value: ''
  })
  const [linkCard, setLinkCard] = useState<{
    href: string
    top: number
    left: number
    copied?: boolean
  } | null>(null)
  const [highlightColor, setHighlightColor] = useState<'yellow' | 'green' | 'blue' | 'pink' | 'purple'>(
    'yellow'
  )
  const [highlightPickerOpen, setHighlightPickerOpen] = useState(false)
  const [turnIntoOpen, setTurnIntoOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null)
  const slashMenuRef = useRef<HTMLDivElement>(null)
  const wikiMenuRef = useRef<HTMLDivElement>(null)
  const editorInstanceRef = useRef<Editor | null>(null)
  const menuKeys = useRef<((key: string) => boolean) | null>(null)
  const metricsTimer = useRef<number | undefined>(undefined)
  const lastMetricsRef = useRef<EditorMetrics | null>(null)
  const onMetricsRef = useRef(onMetrics)
  onMetricsRef.current = onMetrics
  const onChangeRef = useRef(onChange)
  onChangeRef.current = onChange
  const onChangeLazyRef = useRef(onChangeLazy)
  onChangeLazyRef.current = onChangeLazy
  const onFocusTitleRef = useRef(onFocusTitle)
  onFocusTitleRef.current = onFocusTitle
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady

  useLayoutEffect(() => {
    const controller = new AbortController()
    lifetime.current = controller
    return () => {
      controller.abort()
      for (const frame of frames.current) window.cancelAnimationFrame(frame)
      frames.current.clear()
      window.clearTimeout(copyTimer.current)
      window.clearTimeout(metricsTimer.current)
      editorInstanceRef.current = null
      menuKeys.current = null
      if (documentId) onDetach?.(documentId)
    }
  }, [documentId, onDetach])
  const emitMetrics = useCallback((ed: Editor) => {
    if (lifetime.current.signal.aborted || !onMetricsRef.current || ed.isDestroyed) return
    const next = computeEditorMetrics(ed.state.doc)
    const prev = lastMetricsRef.current
    if (
      prev &&
      prev.chars === next.chars &&
      prev.words === next.words &&
      prev.headings.length === next.headings.length &&
      prev.headings.every(
        (h, i) =>
          h.level === next.headings[i].level &&
          h.text === next.headings[i].text &&
          h.index === next.headings[i].index
      )
    ) {
      return
    }
    lastMetricsRef.current = next
    onMetricsRef.current(next)
  }, [])

  const scheduleMetrics = useCallback(
    (ed: Editor, immediate = false) => {
      if (!onMetricsRef.current) return
      window.clearTimeout(metricsTimer.current)
      if (immediate) {
        emitMetrics(ed)
        return
      }
      metricsTimer.current = window.setTimeout(() => emitMetrics(ed), 650)
    },
    [emitMetrics]
  )

  const edited = useRef(false)
  const editor = useEditor({
    extensions: [
      DocumentViewAttribute,
      StarterKit.configure({
        codeBlock: false,
        link: {
          openOnClick: false,
          isAllowedUri: (url, context) =>
            /^#document=[a-z0-9-]{1,100}$/i.test(url) || context.defaultValidate(url),
          HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer nofollow' }
        }
      }),
      RichImage.configure({
        allowBase64: false,
        HTMLAttributes: { loading: 'lazy' }
      }),
      ParagraphIndent,
      TableKit.configure({ table: { resizable: true } }),
      TaskList,
      TaskItem.configure({
        nested: true,
        a11y: { checkboxLabel: (node) => `Tarefa: ${node.textContent || 'Novo item'}` }
      }),
      Details.configure({
        persist: true,
        renderToggleButton: ({ element, isOpen }) => {
          element.setAttribute('aria-label', isOpen ? 'Recolher bloco' : 'Expandir bloco')
          element.setAttribute('aria-expanded', String(isOpen))
        }
      }),
      DetailsSummary,
      DetailsContent,
      Columns,
      Column,
      Callout,
      TextHighlight,
      InlineMath,
      HighlightedCode,
      VideoBlock,
      SearchHighlight,
      BilingualSpellcheck.configure({ onMenu: setSpellingMenu }),
      EditorKeyboardFlow.configure({
        onFocusTitle: () => onFocusTitleRef.current?.()
      }),
      Placeholder.configure({
        placeholder: 'Escreva… (digite / para blocos ou [[ para vincular notas)'
      })
    ],
    content,
    editable: !readOnly,
    editorProps: {
      attributes: {
        class: 'tiptap-body',
        spellcheck: 'false',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': 'Conteúdo do editor',
        'aria-describedby': hintId
      },
      handleKeyDown(_view, event) {
        if (event.key === 'Escape') {
          setLinkCard(null)
        }
        if (menuKeys.current?.(event.key)) {
          event.preventDefault()
          return true
        }
        if (event.key === 'Tab' && !event.ctrlKey && !event.metaKey && !event.altKey) {
          event.preventDefault()
          event.stopPropagation()
          const ed = editorInstanceRef.current
          if (ed && !ed.isDestroyed) {
            handleEditorTab(ed, event.shiftKey)
          }
          return true
        }
        return false
      },
      handleDOMEvents: {
        contextmenu(view, event) {
          if (!catVideoEnabledRef.current) return false
          const target = event.target as HTMLElement | null
          if (!target) return false
          const anchor = target.closest('a[href]') as HTMLAnchorElement | null
          const anchorHref = anchor?.getAttribute('href')?.trim() || ''
          const coordsPos = view.posAtCoords({ left: event.clientX, top: event.clientY })
          let href = isHttpUrl(anchorHref) ? anchorHref : ''
          let resolvedPos: number | null = coordsPos?.pos ?? null

          if (!href && coordsPos) {
            const $pos = view.state.doc.resolve(coordsPos.pos)
            if ($pos.parent.isTextblock && $pos.parent.type.name !== 'codeBlock') {
              const found = findPlainUrlAtOffset($pos.parent.textContent, $pos.parentOffset)
              if (found) href = found
            }
          }
          if (!href) return false

          if (resolvedPos === null && anchor) {
            try {
              resolvedPos = view.posAtDOM(anchor, 0)
            } catch {
              resolvedPos = view.state.selection.to
            }
          }
          const safePos = Math.max(0, Math.min(resolvedPos ?? view.state.doc.content.size, view.state.doc.content.size))
          const $pos = view.state.doc.resolve(safePos)
          const insertAfterPos = $pos.depth >= 1 ? $pos.after(1) : view.state.doc.content.size

          event.preventDefault()
          setLinkCard(null)
          setLinkContextMenu({
            x: event.clientX,
            y: event.clientY,
            href,
            insertAfterPos
          })
          return true
        }
      },
      handleClick(_view, _position, event) {
        const attachment = (event.target as HTMLElement).closest(
          'a[href^="/api/workspace/assets/"]'
        )
        if (attachment) {
          event.preventDefault()
          setLinkCard(null)
          const href = attachment.getAttribute('href')!
          const name = attachment.textContent || 'anexo'
          const ext = name.toLowerCase().split('.').pop() || ''
          if (
            onOpenAssetPreview &&
            !event.shiftKey &&
            ['pdf', 'png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)
          ) {
            onOpenAssetPreview({ href, name })
            return true
          }
          void download(href.slice(4), name).catch((error) => onError(error.message))
          return true
        }
        const internalLink = (event.target as HTMLElement).closest('a[href^="#document="]')
        if (internalLink && onOpenDocument) {
          event.preventDefault()
          setLinkCard(null)
          onOpenDocument(internalLink.getAttribute('href')!.slice('#document='.length))
          return true
        }
        const externalLink = (event.target as HTMLElement).closest('a[href]')
        const externalHref = externalLink?.getAttribute('href') || ''
        if (externalLink && allowedLink(externalHref)) {
          if (event.ctrlKey || event.metaKey) {
            event.preventDefault()
            setLinkCard(null)
            window.open(externalHref, '_blank', 'noopener,noreferrer')
            return true
          }
          const wrapBox = wrapRef.current?.getBoundingClientRect()
          const linkBox = externalLink.getBoundingClientRect()
          if (wrapBox) {
            const left = Math.max(8, Math.min(linkBox.left - wrapBox.left, Math.max(8, wrapBox.width - 310)))
            const top = Math.max(44, linkBox.bottom - wrapBox.top + 6)
            setLinkCard({ href: externalHref, top, left })
          }
          return false
        }
        setLinkCard(null)
        return false
      },
      handlePaste(view, event) {
        const file = [...(event.clipboardData?.files || [])].find((f) =>
          f.type.startsWith('image/')
        )
        if (file) {
          const { signal } = lifetime.current
          void uploadImage(file, signal)
            .then((src) => {
              if (!signal.aborted && !view.isDestroyed) {
                const node = view.state.schema.nodes.image.create({ src })
                view.dispatch(view.state.tr.replaceSelectionWith(node))
              }
            })
            .catch((e) => { if (!signal.aborted) onError(e.message) })
          return true
        }
        const html = event.clipboardData?.getData('text/html')
        const plain = event.clipboardData?.getData('text/plain') || ''
        if (!html && plain && looksLikeMarkdown(plain)) {
          const { $from } = view.state.selection
          let inCode = false
          for (let d = $from.depth; d >= 1; d--) {
            if ($from.node(d).type.name === 'codeBlock') {
              inCode = true
              break
            }
          }
          if (!inCode) {
            const parsed = textToNoteDoc(plain, true)
            const blocks = Array.isArray(parsed.content) ? parsed.content : []
            const ed = editorInstanceRef.current
            if (blocks.length > 0 && ed && !ed.isDestroyed) {
              event.preventDefault()
              if (
                blocks.length === 1 &&
                blocks[0].type === 'paragraph' &&
                Array.isArray(blocks[0].content) &&
                blocks[0].content.length > 0
              ) {
                ed.chain().focus().insertContent(blocks[0].content).run()
              } else {
                ed.chain().focus().insertContent(blocks).run()
              }
              return true
            }
          }
        }
        return false
      },
      handleDrop(view, event, _slice, moved) {
        if (moved) return false
        const files = [...(event.dataTransfer?.files || [])]
        if (!files.length) return false
        event.preventDefault()
        setFileDropActive(false)
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY })
        const { signal } = lifetime.current
        void (async () => {
          setUploading(true)
          try {
            let insertPos = coords?.pos ?? view.state.selection.from
            for (const file of files) {
              if (signal.aborted || view.isDestroyed) return
              if (file.type.startsWith('image/')) {
                const src = await uploadImage(file, signal)
                if (signal.aborted || view.isDestroyed) return
                const node = view.state.schema.nodes.image.create({ src, alt: file.name })
                const pos = Math.min(insertPos, view.state.doc.content.size)
                view.dispatch(view.state.tr.insert(pos, node))
                insertPos = pos + node.nodeSize
              } else {
                const attachment = await uploadWorkspaceAsset(file, signal)
                if (signal.aborted || view.isDestroyed) return
                const linkMark = view.state.schema.marks.link.create({ href: attachment.href })
                const linkText = view.state.schema.text(file.name, [linkMark])
                const spacer = view.state.schema.text(' ')
                const pos = Math.min(insertPos, view.state.doc.content.size)
                view.dispatch(view.state.tr.insert(pos, [linkText, spacer]))
                insertPos = pos + linkText.nodeSize + spacer.nodeSize
              }
            }
          } catch (e) {
            if (!signal.aborted) onError(e instanceof Error ? e.message : 'Falha ao enviar arquivo')
          } finally {
            if (!signal.aborted) setUploading(false)
          }
        })()
        return true
      }
    },
    onCreate({ editor: e }) {
      scheduleMetrics(e, true)
    },
    onDestroy() {
      if (edited.current) releaseHistoryReferences()
    },
    onUpdate({ editor: e }) {
      if (lifetime.current.signal.aborted || e.isDestroyed) return
      edited.current = true
      setSlashHidden((prev) => (prev ? false : prev))
      setSlashIndex((prev) => (prev === 0 ? prev : 0))
      setWikiHidden((prev) => (prev ? false : prev))
      setWikiIndex((prev) => (prev === 0 ? prev : 0))
      setLinkCard((prev) => (prev ? null : prev))
      if (onChangeLazyRef.current) {
        // ProseMirror nodes are persistent. Serialize this exact edit even after unmount.
        const doc = e.state.doc
        onChangeLazyRef.current(() => doc.toJSON() as NoteDoc)
      } else {
        onChangeRef.current(e.getJSON() as NoteDoc)
      }
      scheduleMetrics(e)
    },
    immediatelyRender: false
  })

  useLayoutEffect(() => {
    editorInstanceRef.current = editor
    if (!editor) return
    const { signal } = lifetime.current
    const ready = onReadyRef.current
    ready?.({
      focusStart: () => {
        if (signal.aborted || editor.isDestroyed) return
        const { state, view } = editor
        view.dispatch(state.tr.setSelection(TextSelection.atStart(state.doc)).scrollIntoView())
        view.focus()
      },
      focusEnd: () => {
        if (signal.aborted || editor.isDestroyed) return
        const { state, view } = editor
        view.dispatch(state.tr.setSelection(TextSelection.atEnd(state.doc)).scrollIntoView())
        view.focus()
      }
    })
    return () => {
      window.clearTimeout(metricsTimer.current)
      editorInstanceRef.current = null
      ready?.(null)
    }
  }, [editor])

  useEffect(() => {
    const onOutside = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null
      if (!wrapRef.current?.contains(target)) {
        setSlashHidden(true)
        setWikiHidden(true)
        setLinkCard(null)
        setHighlightPickerOpen(false)
        setTurnIntoOpen(false)
        return
      }
      if (!target?.closest('.toolbar-hl-popover') && !target?.closest('.hl-picker-trigger')) {
        setHighlightPickerOpen(false)
      }
      if (!target?.closest('.bubble-turn-wrap')) {
        setTurnIntoOpen(false)
      }
    }
    document.addEventListener('mousedown', onOutside)
    return () => document.removeEventListener('mousedown', onOutside)
  }, [])

  useEffect(() => {
    if (!editor) return
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key !== 'f' && key !== 'h') return
      if (!wrapRef.current?.contains(document.activeElement)) return
      event.preventDefault()
      setFindOpen(true)
      if (key === 'h') setShowReplace(true)
      scheduleFrame(() => {
        findInputRef.current?.focus()
        findInputRef.current?.select()
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editor])

  const collectMatches = useCallback(
    (term: string, caseSensitive: boolean) => {
      if (!editor || !term) return [] as Array<{ from: number; to: number }>
      const needle = caseSensitive ? term : term.toLocaleLowerCase('pt-BR')
      const results: Array<{ from: number; to: number }> = []
      editor.state.doc.descendants((node, pos) => {
        if (!node.isText || !node.text) return
        const hay = caseSensitive ? node.text : node.text.toLocaleLowerCase('pt-BR')
        let start = 0
        while (start < hay.length) {
          const hit = hay.indexOf(needle, start)
          if (hit < 0) break
          results.push({ from: pos + hit, to: pos + hit + term.length })
          start = hit + Math.max(1, term.length)
        }
      })
      return results
    },
    [editor]
  )

  useEffect(() => {
    if (!findOpen || !findQuery) {
      setDebouncedFindQuery('')
      return
    }
    const timer = window.setTimeout(() => setDebouncedFindQuery(findQuery), 140)
    return () => window.clearTimeout(timer)
  }, [findOpen, findQuery])

  const searchDoc = findOpen && debouncedFindQuery ? editor?.state.doc : null
  const findMatches = useMemo(
    () => (findOpen && debouncedFindQuery ? collectMatches(debouncedFindQuery, matchCase) : []),
    [findOpen, debouncedFindQuery, matchCase, collectMatches, searchDoc]
  )

  const highlightsActive = useRef(false)
  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    if (!highlightsActive.current && !findMatches.length) return
    highlightsActive.current = findMatches.length > 0
    const matches = findOpen && debouncedFindQuery ? findMatches : []
    const activeIndex = matches.length
      ? ((findIdx % matches.length) + matches.length) % matches.length
      : -1
    editor.view.dispatch(editor.state.tr.setMeta(searchHighlightKey, { matches, activeIndex }))
  }, [editor, findOpen, debouncedFindQuery, findMatches, findIdx])

  const jumpToMatch = (nextIndex: number) => {
    if (!editor || !findMatches.length) return
    const safeIdx = ((nextIndex % findMatches.length) + findMatches.length) % findMatches.length
    setFindIdx(safeIdx)
    const hit = findMatches[safeIdx]
    editor.chain().setTextSelection(hit).scrollIntoView().run()
  }

  const replaceCurrent = () => {
    if (!editor || !findMatches.length) return
    const safeIdx = findIdx % findMatches.length
    const hit = findMatches[safeIdx]
    editor.chain().focus().insertContentAt(hit, replaceQuery).run()
  }

  const replaceAll = () => {
    if (!editor || !findMatches.length) return
    const tr = editor.state.tr
    for (let i = findMatches.length - 1; i >= 0; i--) {
      const hit = findMatches[i]
      tr.insertText(replaceQuery, hit.from, hit.to)
    }
    editor.view.dispatch(tr)
  }

  useEffect(() => {
    if (!editor || !primary || !documentId) return
    const { signal } = lifetime.current
    const insert = (payload: { nodes?: unknown[]; documentId?: string }) => {
      if (!payload?.nodes?.length || signal.aborted || editor.isDestroyed || !editor.isEditable) return false
      if (payload.documentId && payload.documentId !== documentId) return false
      return editor.chain().focus('end').insertContent(payload.nodes).run()
    }
    const handleInsert = (event: Event) => insert((event as CustomEvent).detail)
    window.addEventListener('cathub:editor-insert', handleInsert)
    try {
      const key = 'cathub.pending-editor-insert'
      const pending = readPrivateText(key, sessionStorage)
      if (pending && insert(JSON.parse(pending))) removePrivateText(key, sessionStorage)
    } catch {
      onError('Não foi possível inserir o conteúdo pendente.')
    }
    return () => window.removeEventListener('cathub:editor-insert', handleInsert)
  }, [editor, primary, documentId, onError])

  // Subscribe only to toolbar flags + slash/wiki trigger text + selection non-empty state.
  useEditorState({
    editor,
    selector: ({ editor: current }) => {
      if (!current) return ''
      const sel = current.state.selection
      const parent = sel.$from.parent
      const beforeText =
        sel.empty && parent.isTextblock && parent.type.name !== 'codeBlock'
          ? parent.textBetween(0, sel.$from.parentOffset)
          : ''
      const slashFound =
        parent.type.name === 'paragraph' ? beforeText.match(/(?:^|\s)(\/[^\s/]*)$/) : null
      const slashSig = slashFound ? slashFound[1] : ''
      const wikiMatch = beforeText.match(/\[\[([^\]]*)$/)
      const wikiSig = wikiMatch ? wikiMatch[1] : ''
      const selSig = sel.empty ? '' : `${sel.from}:${sel.to}`
      return (
        [
          current.isActive('bold'),
          current.isActive('italic'),
          current.isActive('underline'),
          current.isActive('strike'),
          current.isActive('code'),
          current.isActive('highlight'),
          current.isActive('bulletList'),
          current.isActive('orderedList'),
          current.isActive('taskList'),
          current.isActive('blockquote'),
          current.isActive('codeBlock'),
          current.isActive('link'),
          current.isActive('heading', { level: 1 }),
          current.isActive('heading', { level: 2 }),
          current.isActive('heading', { level: 3 }),
          current.isActive('table'),
          undoDepth(current.state) > 0,
          redoDepth(current.state) > 0
        ].join(',') + `|${slashSig}|${wikiSig}|${selSig}`
      )
    }
  })

  type SlashCommand = {
    label: string
    description: string
    keywords: string[]
    Icon: typeof Bold
    inSelect?: boolean
    run: (chain: ChainedCommands) => ChainedCommands
  }

  const commands = useMemo<SlashCommand[]>(() => {
    const code =
      (language: string, text = '') =>
      (chain: ChainedCommands) =>
        chain.insertContent({
          type: 'codeBlock',
          attrs: { language },
          content: text ? [{ type: 'text', text }] : []
        })
    return [
      {
        label: 'Título H1',
        description: 'Seção principal',
        keywords: ['h1', 'titulo', 'cabecalho', 'heading', 'grande'],
        Icon: Heading1,
        run: (chain) => chain.toggleHeading({ level: 1 })
      },
      {
        label: 'Título H2',
        description: 'Subseção média',
        keywords: ['h2', 'titulo', 'subtitulo', 'heading'],
        Icon: Heading2,
        run: (chain) => chain.toggleHeading({ level: 2 })
      },
      {
        label: 'Título H3',
        description: 'Tópico menor',
        keywords: ['h3', 'titulo', 'subtitulo', 'heading'],
        Icon: Heading3,
        run: (chain) => chain.toggleHeading({ level: 3 })
      },
      {
        label: 'Lista',
        description: 'Lista com marcadores',
        keywords: ['lista', 'bullet', 'topicos', 'itens', 'ul'],
        Icon: List,
        run: (chain) => chain.toggleBulletList()
      },
      {
        label: 'Lista numerada',
        description: 'Lista em sequência',
        keywords: ['numerada', 'ordem', 'passos', 'ol', '1'],
        Icon: ListOrdered,
        run: (chain) => chain.toggleOrderedList()
      },
      {
        label: 'Checklist',
        description: 'Lista de tarefas marcáveis',
        keywords: ['checklist', 'tarefa', 'todo', 'check', 'caixa'],
        Icon: ListTodo,
        inSelect: true,
        run: (chain) => chain.toggleTaskList()
      },
      {
        label: 'Citação',
        description: 'Destaque em bloco citado',
        keywords: ['citacao', 'quote', 'blockquote', 'trecho'],
        Icon: Quote,
        run: (chain) => chain.toggleBlockquote()
      },
      {
        label: 'Linha divisória',
        description: 'Separador horizontal',
        keywords: ['divisor', 'linha', 'hr', 'separador'],
        Icon: Minus,
        run: (chain) => chain.setHorizontalRule()
      },
      {
        label: 'Tabela',
        description: 'Grade 3×3 editável',
        keywords: ['tabela', 'table', 'grade', 'matriz'],
        Icon: Table,
        inSelect: true,
        run: (chain) => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true })
      },
      {
        label: 'Código',
        description: 'Bloco com destaque de sintaxe',
        keywords: ['codigo', 'code', 'bloco', 'js', 'python', 'script'],
        Icon: Code2,
        inSelect: true,
        run: code('javascript', '// Seu código')
      },
      {
        label: 'Callout / Nota',
        description: 'Caixa de observação importante',
        keywords: ['callout', 'nota', 'destaque', 'info', 'aviso'],
        Icon: Info,
        inSelect: true,
        run: (chain) =>
          chain.insertContent({
            type: 'callout',
            attrs: { variant: 'note' },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ponto importante…' }] }]
          })
      },
      {
        label: 'Dica',
        description: 'Bloco verde de dica de estudo',
        keywords: ['dica', 'tip', 'callout', 'sugestao'],
        Icon: Lightbulb,
        inSelect: true,
        run: (chain) =>
          chain.insertContent({
            type: 'callout',
            attrs: { variant: 'tip' },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Dica de estudo…' }] }]
          })
      },
      {
        label: 'Atenção',
        description: 'Bloco de alerta e cuidado',
        keywords: ['atencao', 'aviso', 'warning', 'cuidado', 'callout'],
        Icon: AlertTriangle,
        inSelect: true,
        run: (chain) =>
          chain.insertContent({
            type: 'callout',
            attrs: { variant: 'warning' },
            content: [
              { type: 'paragraph', content: [{ type: 'text', text: 'Cuidado com este detalhe…' }] }
            ]
          })
      },
      {
        label: 'Definição',
        description: 'Conceito ou termo formal',
        keywords: ['definicao', 'conceito', 'glossario', 'termo', 'callout'],
        Icon: BookOpen,
        inSelect: true,
        run: (chain) =>
          chain.insertContent({
            type: 'callout',
            attrs: { variant: 'definition' },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Definição formal…' }] }]
          })
      },
      {
        label: 'LaTeX',
        description: 'Bloco matemático com prévia KaTeX',
        keywords: ['latex', 'math', 'matematica', 'equacao', 'formula'],
        Icon: Sigma,
        inSelect: true,
        run: code('latex', 'E = mc^2')
      },
      {
        label: 'Fórmula inline',
        description: 'Equação no meio da frase ($...$)',
        keywords: ['formula', 'inline', 'math', 'latex', 'equacao'],
        Icon: Sigma,
        inSelect: true,
        run: (chain) => chain.insertContent({ type: 'inlineMath', attrs: { formula: 'E = mc^2' } })
      },
      {
        label: 'Diagramas Mermaid',
        description: 'Diagrama ou fluxograma com modelos Mermaid',
        keywords: ['mermaid', 'diagrama', 'diagramas', 'fluxograma', 'grafo', 'sequencia'],
        Icon: GitBranch,
        inSelect: true,
        run: code('mermaid', 'graph LR\n  A[Ideia] --> B[Estudo]')
      },
      {
        label: 'Tabela Estruturada',
        description: 'Tabela interativa com filtro, ordenação e tipos',
        keywords: ['tabela', 'datatable', 'banco', 'dados', 'database', 'grade'],
        Icon: Table,
        inSelect: true,
        run: code('datatable', defaultSourceForStudio('datatable'))
      },
      {
        label: 'Quadro Kanban',
        description: 'Colunas e cartões arrastáveis por status',
        keywords: ['kanban', 'quadro', 'board', 'colunas', 'tarefas', 'sprint'],
        Icon: Kanban,
        inSelect: true,
        run: code('kanban', defaultSourceForStudio('kanban'))
      },
      {
        label: 'Geomapa',
        description: 'Mapa interativo offline com marcadores',
        keywords: ['geomapa', 'mapa', 'geo', 'geografia', 'locais', 'pins'],
        Icon: MapPin,
        inSelect: true,
        run: code('geomap', defaultSourceForStudio('geomap'))
      },
      {
        label: 'Apresentação Dashboard',
        description: 'KPIs e barras de progresso com modo apresentação',
        keywords: ['dashboard', 'apresentacao', 'painel', 'kpi', 'indicadores', 'metricas'],
        Icon: LayoutDashboard,
        inSelect: true,
        run: code('dashboard', defaultSourceForStudio('dashboard'))
      },
      {
        label: 'Spreadsheet',
        description: 'Planilha com fórmulas (=SUM, =AVG, =MIN, =MAX)',
        keywords: ['spreadsheet', 'planilha', 'excel', 'formulas', 'calculo', 'celulas'],
        Icon: FileSpreadsheet,
        inSelect: true,
        run: code('spreadsheet', defaultSourceForStudio('spreadsheet'))
      },
      {
        label: 'Tela',
        description: 'Quadro livre com cartões arrastáveis e conexões',
        keywords: ['tela', 'canvas', 'whiteboard', 'quadro', 'lousa', 'postit'],
        Icon: Frame,
        inSelect: true,
        run: code('canvas', defaultSourceForStudio('canvas'))
      },
      {
        label: 'Handwriting',
        description: 'Escrita à mão livre com caneta, marca-texto e borracha',
        keywords: ['handwriting', 'desenho', 'caneta', 'rabisco', 'escrita', 'caderno'],
        Icon: PenTool,
        inSelect: true,
        run: code('handwriting', defaultSourceForStudio('handwriting'))
      },
      {
        label: 'Mapa Mental',
        description: 'Árvore visual interativa de ideias e subtópicos',
        keywords: ['mapa', 'mental', 'mindmap', 'ideias', 'arvore', 'ramificacao'],
        Icon: Network,
        inSelect: true,
        run: code('mindmap', defaultSourceForStudio('mindmap'))
      },
      {
        label: 'Gráfico',
        description: 'Gráfico interativo de valores',
        keywords: ['grafico', 'chart', 'dados', 'linha'],
        Icon: BarChart3,
        inSelect: true,
        run: code('chart', '[2, 5, 3, 8, 6]')
      },
      {
        label: 'Calculadora',
        description: 'Calculadora embutida na nota',
        keywords: ['calculadora', 'calc', 'conta', 'math'],
        Icon: Calculator,
        inSelect: true,
        run: code('calculator')
      },
      {
        label: 'Expansível',
        description: 'Bloco recolhível (toggle)',
        keywords: ['expansivel', 'details', 'toggle', 'sanfona', 'ocultar'],
        Icon: ChevronDownSquare,
        inSelect: true,
        run: (chain) =>
          chain.insertContent({
            type: 'details',
            attrs: { open: true },
            content: [
              { type: 'detailsSummary', content: [{ type: 'text', text: 'Mais detalhes' }] },
              { type: 'detailsContent', content: [{ type: 'paragraph' }] }
            ]
          })
      },
      {
        label: 'Colunas',
        description: 'Layout em duas colunas lado a lado',
        keywords: ['colunas', 'columns', 'layout', 'lado'],
        Icon: Columns2,
        inSelect: true,
        run: (chain) =>
          chain.insertContent({
            type: 'columns',
            content: [
              {
                type: 'column',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Coluna 1' }] }]
              },
              {
                type: 'column',
                content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Coluna 2' }] }]
              }
            ]
          })
      },
      {
        label: 'Imagem',
        description: 'Enviar imagem local',
        keywords: ['imagem', 'foto', 'img', 'upload', 'figura'],
        Icon: ImagePlus,
        run: (chain) => {
          scheduleFrame(() => uploadRef.current?.click())
          return chain
        }
      },
      ...(catVideoEnabled
        ? [
            {
              label: 'Vídeo',
              description: 'Baixar vídeo por URL, enviar arquivo ou escolher da biblioteca',
              keywords: ['video', 'youtube', 'vimeo', 'mp4', 'webm', 'baixar', 'filme', 'midia'],
              Icon: Film,
              inSelect: true,
              run: (chain: ChainedCommands) => {
                scheduleFrame(() =>
                  setVideoDialog({ open: true, initialUrl: '', insertAfterPos: null })
                )
                return chain
              }
            }
          ]
        : [])
    ]
  }, [catVideoEnabled, scheduleFrame])

  const insertVideoBlock = ({ video, width, caption }: VideoInsertResult) => {
    if (!editor || editor.isDestroyed) return
    const nodes = [
      {
        type: 'video',
        attrs: {
          src: video.src,
          title: video.title,
          sourceUrl: video.sourceUrl || null,
          caption,
          mimeType: video.mimeType || 'video/mp4',
          width
        }
      },
      { type: 'paragraph' }
    ]
    if (videoDialog.insertAfterPos !== null) {
      const targetPos = Math.max(0, Math.min(videoDialog.insertAfterPos, editor.state.doc.content.size))
      editor.chain().focus().insertContentAt(targetPos, nodes).run()
      return
    }
    editor.chain().focus().insertContent(nodes).run()
  }

  const imageUpload = async (file: File) => {
    if (!editor || editor.isDestroyed) return
    const { signal } = lifetime.current
    try {
      setUploading(true)
      const src = await uploadImage(file, signal)
      if (signal.aborted || editor.isDestroyed) return
      editor.chain().focus().setImage({ src, alt: file.name }).run()
    } catch (e) {
      if (!signal.aborted) onError(e instanceof Error ? e.message : 'Falha no upload')
    } finally {
      if (!signal.aborted) setUploading(false)
    }
  }

  const attachFiles = async (files: FileList | File[]) => {
    if (!editor || editor.isDestroyed) return
    const { signal } = lifetime.current
    try {
      setUploading(true)
      for (const file of Array.from(files)) {
        if (file.type.startsWith('image/')) {
          const src = await uploadImage(file, signal)
          if (signal.aborted || editor.isDestroyed) return
          editor.chain().focus().setImage({ src, alt: file.name }).run()
        } else {
          const attachment = await uploadWorkspaceAsset(file, signal)
          if (signal.aborted || editor.isDestroyed) return
          editor
            .chain()
            .focus()
            .insertContent({
              type: 'text',
              text: file.name,
              marks: [{ type: 'link', attrs: { href: attachment.href } }]
            })
            .insertContent(' ')
            .run()
        }
      }
    } catch (e) {
      if (!signal.aborted) onError(e instanceof Error ? e.message : 'Falha ao anexar arquivo')
    } finally {
      if (!signal.aborted) setUploading(false)
    }
  }

  const openLinkPopover = () => {
    if (!editor) return
    const currentHref = String(editor.getAttributes('link').href || '')
    setLinkPopover({ open: true, value: currentHref || 'https://' })
    scheduleFrame(() => {
      linkInputRef.current?.focus()
      linkInputRef.current?.select()
    })
  }

  const applyLinkPopover = (raw: string) => {
    if (!editor) return
    const trimmed = raw.trim()
    setLinkPopover({ open: false, value: '' })
    if (!trimmed) {
      editor.chain().focus().unsetLink().run()
      return
    }
    if (!allowedLink(trimmed) && !/^#document=[a-z0-9-]{1,100}$/i.test(trimmed)) {
      onError('Use links https://, http:// ou mailto:')
      return
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: trimmed }).run()
  }

  // Compute floating caret coordinates whenever slash or wiki menu is open
  const caretParent = editor?.state.selection.$from.parent
  const beforeCaretText =
    editor &&
    editor.state.selection.empty &&
    caretParent?.isTextblock &&
    caretParent.type.name !== 'codeBlock'
      ? caretParent.textBetween(0, editor.state.selection.$from.parentOffset)
      : ''

  const slashMatch =
    !slashHidden && caretParent?.type.name === 'paragraph'
      ? beforeCaretText.match(/(?:^|\s)(\/[^\s/]*)$/)
      : null
  const slashToken = slashMatch ? slashMatch[1] : ''
  const slash = !!slashMatch
  const slashQuery = slash ? normalizeSearchText(slashToken.slice(1)) : ''
  const matches = slash
    ? commands
        .map((command) => {
          if (!slashQuery) return { command, score: 1 }
          const labelNorm = normalizeSearchText(command.label)
          if (labelNorm.startsWith(slashQuery)) return { command, score: 3 }
          if (command.keywords.some((kw) => kw.startsWith(slashQuery))) return { command, score: 2 }
          if (
            labelNorm.includes(slashQuery) ||
            command.keywords.some((kw) => kw.includes(slashQuery)) ||
            normalizeSearchText(command.description).includes(slashQuery)
          )
            return { command, score: 1 }
          return { command, score: 0 }
        })
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score)
        .map((entry) => entry.command)
    : []

  const wikiMatch = !wikiHidden && documents.length ? beforeCaretText.match(/\[\[([^\]]*)$/) : null
  const wikiQuery = wikiMatch ? normalizeSearchText(wikiMatch[1]) : ''
  const wikiMatches = wikiMatch
    ? documents
        .filter((d) => !wikiQuery || normalizeSearchText(d.title).includes(wikiQuery))
        .slice(0, 8)
    : []

  const menuActive = (slash && matches.length > 0) || (!!wikiMatch && wikiMatches.length > 0)
  const caretFrom = editor?.state.selection.from ?? 0

  useEffect(() => {
    if (!editor || !menuActive || !wrapRef.current) {
      setMenuPos(null)
      return
    }
    try {
      const coords = editor.view.coordsAtPos(caretFrom)
      const box = wrapRef.current.getBoundingClientRect()
      const left = Math.max(8, Math.min(coords.left - box.left, Math.max(8, box.width - 280)))
      const top = Math.max(44, coords.bottom - box.top + 6)
      setMenuPos({ top, left })
    } catch {
      setMenuPos(null)
    }
  }, [editor, menuActive, caretFrom])

  useEffect(() => {
    const activeBtn = slashMenuRef.current?.querySelector('button.active')
    if (activeBtn && 'scrollIntoView' in activeBtn) {
      activeBtn.scrollIntoView({ block: 'nearest' })
    }
  }, [slashIndex, slash])

  useEffect(() => {
    const activeBtn = wikiMenuRef.current?.querySelector('button.active')
    if (activeBtn && 'scrollIntoView' in activeBtn) {
      activeBtn.scrollIntoView({ block: 'nearest' })
    }
  }, [wikiIndex, wikiMatch])

  useEffect(() => {
    if (editor && !editor.isDestroyed) {
      editor.setEditable(!readOnly, false)
    }
  }, [editor, readOnly])

  if (!editor) return <div className="editor-loading">Preparando editor...</div>

  const { from, to } = editor.state.selection
  const selectedText = from !== to ? editor.state.doc.textBetween(from, to, '\n') : ''

  const runSlash = (index: number) => {
    const command = matches[index]
    if (!command || !slashToken) return
    command
      .run(
        editor
          .chain()
          .focus()
          .deleteRange({ from: from - slashToken.length, to: from })
      )
      .run()
    setSlashHidden(true)
  }

  const runWiki = (index: number) => {
    const doc = wikiMatches[index]
    if (!doc || !wikiMatch) return
    editor
      .chain()
      .focus()
      .deleteRange({ from: from - wikiMatch[0].length, to: from })
      .insertContent({
        type: 'text',
        text: doc.title,
        marks: [{ type: 'link', attrs: { href: `#document=${doc.id}` } }]
      })
      .insertContent(' ')
      .run()
    setWikiHidden(true)
  }

  menuKeys.current = (key) => {
    if (slash && matches.length) {
      if (key === 'Escape') {
        setSlashHidden(true)
        return true
      }
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        setSlashIndex(
          (index) => (index + (key === 'ArrowDown' ? 1 : -1) + matches.length) % matches.length
        )
        return true
      }
      if (key === 'Enter' || key === 'Tab') {
        runSlash(slashIndex % matches.length)
        return true
      }
    }
    if (wikiMatch && wikiMatches.length) {
      if (key === 'Escape') {
        setWikiHidden(true)
        return true
      }
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        setWikiIndex(
          (index) =>
            (index + (key === 'ArrowDown' ? 1 : -1) + wikiMatches.length) % wikiMatches.length
        )
        return true
      }
      if (key === 'Enter' || key === 'Tab') {
        runWiki(wikiIndex % wikiMatches.length)
        return true
      }
    }
    return false
  }

  const offer = (action: Action) => {
    if (!selectedText.trim()) {
      onError('Selecione um trecho no editor.')
      return
    }
    if (selectedText.length > 6000) {
      onError('Selecione até 6 mil caracteres para a IA.')
      return
    }
    const snapshot = editor.state.doc
    const { signal } = lifetime.current
    ai.select({
      text: selectedText,
      action,
      apply: (text) => {
        if (signal.aborted || editor.isDestroyed || !editor.isEditable || !editor.state.doc.eq(snapshot)) return false
        const content = text.split('\n').map((line) => ({
          type: 'paragraph',
          content: line ? [{ type: 'text', text: line }] : []
        }))
        // Structured text only: never interpret model output as HTML or commands.
        return editor.chain().focus().insertContentAt({ from, to }, content).run()
      }
    })
  }

  const item = (
    label: string,
    Icon: typeof Bold,
    execute: () => void,
    active?: boolean,
    disabled = false
  ) => (
    <button
      type="button"
      className={`edit-tool ${active ? 'active' : ''}`}
      title={label}
      aria-label={label}
      aria-pressed={active}
      onMouseDown={(event) => event.preventDefault()}
      onClick={execute}
      disabled={disabled}
    >
      <Icon size={17} />
    </button>
  )

  return (
    <div
      className={`editor-wrap ${fileDropActive ? 'is-file-drop' : ''} ${readOnly ? 'is-readonly' : ''}`}
      ref={wrapRef}
      onDragOver={(event) => {
        if (readOnly) return
        if (event.dataTransfer?.types?.includes('Files')) {
          event.preventDefault()
          setFileDropActive(true)
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setFileDropActive(false)
      }}
      onDrop={() => setFileDropActive(false)}
    >
      {!readOnly && (
      <div className="editor-toolbar" role="group" aria-label="Formatação do texto" data-expanded={advancedTools}>
        <div className="toolbar-group">
          {item(
            'Negrito',
            Bold,
            () => editor.chain().focus().toggleBold().run(),
            editor.isActive('bold')
          )}
          {item(
            'Itálico',
            Italic,
            () => editor.chain().focus().toggleItalic().run(),
            editor.isActive('italic')
          )}
          {item(
            'Sublinhado',
            Underline,
            () => editor.chain().focus().toggleUnderline().run(),
            editor.isActive('underline')
          )}
          {item(
            'Riscado',
            Strikethrough,
            () => editor.chain().focus().toggleStrike().run(),
            editor.isActive('strike')
          )}
          {item(
            'Código inline',
            Code,
            () => editor.chain().focus().toggleCode().run(),
            editor.isActive('code')
          )}
          <div className="toolbar-hl-split">
            <button
              type="button"
              className={`edit-tool toolbar-hl-main ${editor.isActive('highlight') ? 'active' : ''}`}
              data-hl-color={highlightColor}
              title="Marca-texto"
              aria-label="Marca-texto"
              aria-pressed={editor.isActive('highlight')}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                if (editor.isActive('highlight', { color: highlightColor })) {
                  editor.chain().focus().unsetMark('highlight').run()
                } else {
                  editor.chain().focus().setMark('highlight', { color: highlightColor }).run()
                }
              }}
            >
              <Highlighter size={17} />
            </button>
            <button
              type="button"
              className={`edit-tool toolbar-hl-caret hl-picker-trigger ${highlightPickerOpen ? 'active' : ''}`}
              title="Escolher cor de marca-texto"
              aria-label="Cores de marca-texto"
              aria-expanded={highlightPickerOpen}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setHighlightPickerOpen((v) => !v)}
            >
              <ChevronDown size={13} />
            </button>
          </div>
        </div>
        <div className="toolbar-group editor-structure-tools">
          {item(
            'Título H1',
            Heading1,
            () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
            editor.isActive('heading', { level: 1 })
          )}
          {item(
            'Título H2',
            Heading2,
            () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
            editor.isActive('heading', { level: 2 })
          )}
          {item(
            'Título H3',
            Heading3,
            () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
            editor.isActive('heading', { level: 3 })
          )}
          {item(
            'Lista',
            List,
            () => editor.chain().focus().toggleBulletList().run(),
            editor.isActive('bulletList')
          )}
          {item(
            'Lista numerada',
            ListOrdered,
            () => editor.chain().focus().toggleOrderedList().run(),
            editor.isActive('orderedList')
          )}
          {item(
            'Checklist',
            ListTodo,
            () => editor.chain().focus().toggleTaskList().run(),
            editor.isActive('taskList')
          )}
          {item(
            'Citação',
            Quote,
            () => editor.chain().focus().toggleBlockquote().run(),
            editor.isActive('blockquote')
          )}
        </div>
        <div className="toolbar-group editor-advanced-tools" hidden={!advancedTools}>
          {item(
            'Código em bloco',
            Code2,
            () => editor.chain().focus().toggleCodeBlock().run(),
            editor.isActive('codeBlock')
          )}
          {item('Link', Link2, openLinkPopover, editor.isActive('link'))}
          {item('Linha divisória', Minus, () => editor.chain().focus().setHorizontalRule().run())}
          {item(
            'Adicionar imagem',
            ImagePlus,
            () => uploadRef.current?.click(),
            undefined,
            uploading
          )}
          {item(
            'Anexar arquivo local',
            Paperclip,
            () => fileUploadRef.current?.click(),
            undefined,
            uploading
          )}
          {catVideoEnabled &&
            item(
              'Inserir ou baixar vídeo (CatVideo)',
              Film,
              () => setVideoDialog({ open: true, initialUrl: '', insertAfterPos: null }),
              videoDialog.open,
              uploading
            )}
          {item(
            'Limpar formatação',
            RemoveFormatting,
            () => editor.chain().focus().unsetAllMarks().clearNodes().run()
          )}
        </div>
        <div className="toolbar-group secondary-tools">
          {item(
            'Desfazer',
            Undo2,
            () => editor.chain().focus().undo().run(),
            undefined,
            undoDepth(editor.state) === 0
          )}
          {item(
            'Refazer',
            Redo2,
            () => editor.chain().focus().redo().run(),
            undefined,
            redoDepth(editor.state) === 0
          )}
          {item(
            autoImageLayout
              ? 'Auto imagens: ATIVO (lado a lado automático — clique para modo livre)'
              : 'Auto imagens: DESATIVADO (modo livre — clique para organizar lado a lado)',
            Columns2,
            () => setAutoImageLayoutPref(!autoImageLayout),
            autoImageLayout
          )}
          {item(
            'Localizar e substituir (Ctrl+F)',
            Search,
            () => {
              setFindOpen((v) => !v)
              scheduleFrame(() => findInputRef.current?.focus())
            },
            findOpen
          )}
        </div>
        {uploading && (
          <span className="upload-busy" role="status">
            <CloudUpload size={14} /> Enviando
          </span>
        )}
        <button type="button" className="editor-tools-toggle" aria-expanded={advancedTools}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setAdvancedTools(value => !value)}>
          <ChevronDown size={15} aria-hidden="true" /> {advancedTools ? 'Menos ferramentas' : 'Mais ferramentas'}
        </button>
        <div className="block-insert-tools" role="group" aria-label="Inserir blocos">
          <select
            aria-label="Inserir bloco"
            value=""
            onChange={(event) => {
              const command = commands.find((item) => item.label === event.target.value)
              command?.run(editor.chain().focus()).run()
            }}
          >
            <option value="">+ Inserir bloco</option>
            {commands
              .filter((command) => command.inSelect)
              .map((command) => (
                <option key={command.label}>{command.label}</option>
              ))}
          </select>
          {!!documents.length && advancedTools && (
            <select
              aria-label="Link interno"
              value=""
              onChange={(event) => {
                const doc = documents.find((item) => item.id === event.target.value)
                if (doc)
                  editor
                    .chain()
                    .focus()
                    .insertContent({
                      type: 'text',
                      text: doc.title,
                      marks: [{ type: 'link', attrs: { href: `#document=${doc.id}` } }]
                    })
                    .run()
              }}
            >
              <option value="">Link para documento</option>
              {documents.map((page) => (
                <option key={page.id} value={page.id}>
                  {page.title}
                </option>
              ))}
            </select>
          )}
          {editor.isActive('table') && (
            <>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => editor.chain().focus().addRowAfter().run()}
              >
                Adicionar linha
              </button>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => editor.chain().focus().deleteRow().run()}
              >
                Remover linha
              </button>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => editor.chain().focus().addColumnAfter().run()}
              >
                Adicionar coluna
              </button>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => editor.chain().focus().deleteColumn().run()}
              >
                Remover coluna
              </button>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => editor.chain().focus().toggleHeaderRow().run()}
              >
                Cabeçalho
              </button>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => editor.chain().focus().mergeOrSplit().run()}
              >
                Mesclar/Dividir
              </button>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => editor.chain().focus().deleteTable().run()}
              >
                Excluir tabela
              </button>
            </>
          )}
        </div>
      </div>
      )}
      {!readOnly && highlightPickerOpen && (
        <div className="toolbar-hl-popover" role="group" aria-label="Paleta de marca-texto">
          <span className="toolbar-hl-label">Cor do destaque:</span>
          {(['yellow', 'green', 'blue', 'pink', 'purple'] as const).map((color) => (
            <button
              key={color}
              type="button"
              className={`bubble-hl-dot hl-${color} ${highlightColor === color ? 'is-current' : ''}`}
              title={`Marca-texto ${color}`}
              aria-label={`Selecionar marca-texto ${color}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setHighlightColor(color)
                setHighlightPickerOpen(false)
                editor.chain().focus().setMark('highlight', { color }).run()
              }}
            />
          ))}
          {editor.isActive('highlight') && (
            <button
              type="button"
              className="btn quiet sm"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setHighlightPickerOpen(false)
                editor.chain().focus().unsetMark('highlight').run()
              }}
            >
              Remover
            </button>
          )}
        </div>
      )}
      {findOpen && (
        <div className="editor-find-bar" role="search" aria-label="Localizar e substituir na nota">
          <input
            ref={findInputRef}
            type="text"
            aria-label="Localizar na nota"
            placeholder="Localizar na nota…"
            value={findQuery}
            onChange={(e) => {
              setFindQuery(e.target.value)
              setFindIdx(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                jumpToMatch(e.shiftKey ? findIdx - 1 : findIdx + 1)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                setFindOpen(false)
                editor.commands.focus()
              }
            }}
          />
          <button
            type="button"
            className={`btn sm ${matchCase ? 'primary' : 'quiet'}`}
            title="Diferenciar maiúsculas e minúsculas"
            aria-pressed={matchCase}
            onClick={() => {
              setMatchCase((v) => !v)
              setFindIdx(0)
            }}
          >
            Aa
          </button>
          <span className="find-counter">
            {findQuery
              ? findMatches.length
                ? `${(findIdx % findMatches.length) + 1}/${findMatches.length}`
                : '0'
              : ''}
          </span>
          <button
            type="button"
            className="btn secondary sm"
            disabled={!findMatches.length}
            onClick={() => jumpToMatch(findIdx - 1)}
          >
            Anterior
          </button>
          <button
            type="button"
            className="btn secondary sm"
            disabled={!findMatches.length}
            onClick={() => jumpToMatch(findIdx + 1)}
          >
            Próximo
          </button>
          <button
            type="button"
            className="btn quiet sm"
            onClick={() => setShowReplace((v) => !v)}
          >
            {showReplace ? 'Ocultar substituição' : 'Substituir'}
          </button>
          {showReplace && (
            <>
              <input
                type="text"
                aria-label="Substituir por"
                placeholder="Substituir por…"
                value={replaceQuery}
                onChange={(e) => setReplaceQuery(e.target.value)}
              />
              <button
                type="button"
                className="btn secondary sm"
                disabled={!findMatches.length}
                onClick={replaceCurrent}
              >
                Trocar
              </button>
              <button
                type="button"
                className="btn primary sm"
                disabled={!findMatches.length}
                onClick={replaceAll}
              >
                Trocar tudo
              </button>
            </>
          )}
          <button
            type="button"
            className="icon-btn sm"
            aria-label="Fechar busca"
            onClick={() => {
              setFindOpen(false)
              editor.commands.focus()
            }}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {linkPopover.open && (
        <form
          className="inline-link-popover"
          onSubmit={(e) => {
            e.preventDefault()
            applyLinkPopover(linkPopover.value)
          }}
        >
          <input
            ref={linkInputRef}
            type="url"
            aria-label="URL do link"
            placeholder="https://exemplo.com"
            value={linkPopover.value}
            onChange={(e) => setLinkPopover({ open: true, value: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                setLinkPopover({ open: false, value: '' })
                editor.commands.focus()
              }
            }}
          />
          <button type="submit" className="btn primary sm">
            Aplicar
          </button>
          {editor.isActive('link') && (
            <button
              type="button"
              className="btn secondary sm"
              onClick={() => applyLinkPopover('')}
            >
              Remover
            </button>
          )}
          <button
            type="button"
            className="btn quiet sm"
            onClick={() => {
              setLinkPopover({ open: false, value: '' })
              editor.commands.focus()
            }}
          >
            Cancelar
          </button>
        </form>
      )}
      {linkCard && !linkPopover.open && (
        <div
          className="link-action-popover"
          style={{ top: linkCard.top, left: linkCard.left }}
          role="toolbar"
          aria-label="Ações do link"
        >
          <a
            className="link-action-url"
            href={linkCard.href}
            target="_blank"
            rel="noopener noreferrer"
            title={linkCard.href}
            onClick={() => setLinkCard(null)}
          >
            <ExternalLink size={13} />
            <span>{linkCard.href.replace(/^https?:\/\//i, '')}</span>
          </a>
          <button
            type="button"
            className="link-action-btn"
            title="Editar link"
            aria-label="Editar link"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const href = linkCard.href
              setLinkCard(null)
              setLinkPopover({ open: true, value: href })
              scheduleFrame(() => {
                linkInputRef.current?.focus()
                linkInputRef.current?.select()
              })
            }}
          >
            <Pencil size={13} />
          </button>
          <button
            type="button"
            className="link-action-btn"
            title={linkCard.copied ? 'Copiado!' : 'Copiar link'}
            aria-label="Copiar link"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              const { signal } = lifetime.current
              void navigator.clipboard.writeText(linkCard.href).then(() => {
                if (signal.aborted) return
                setLinkCard((prev) => (prev ? { ...prev, copied: true } : null))
                window.clearTimeout(copyTimer.current)
                copyTimer.current = window.setTimeout(
                  () => setLinkCard((prev) => (prev ? { ...prev, copied: false } : null)),
                  1500
                )
              }).catch(() => { if (!signal.aborted) onError('Não foi possível copiar o link.') })
            }}
          >
            {linkCard.copied ? <Check size={13} /> : <Copy size={13} />}
          </button>
          <button
            type="button"
            className="link-action-btn danger"
            title="Remover link"
            aria-label="Remover link"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              editor.chain().focus().extendMarkRange('link').unsetLink().run()
              setLinkCard(null)
            }}
          >
            <Unlink size={13} />
          </button>
        </div>
      )}
      {slash && !!matches.length && (
        <div
          ref={slashMenuRef}
          className="slash-menu slash-menu-rich floating-caret-menu"
          style={menuPos ? { top: menuPos.top, left: menuPos.left } : undefined}
          role="menu"
          aria-label="Comandos do editor"
        >
          {matches.map((command, index) => {
            const CmdIcon = command.Icon
            return (
              <button
                type="button"
                role="menuitem"
                key={command.label}
                className={index === slashIndex % matches.length ? 'active' : ''}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => runSlash(index)}
              >
                <span className="slash-item-icon" aria-hidden="true">
                  <CmdIcon size={15} />
                </span>
                <span className="slash-item-copy">
                  <strong>{command.label}</strong>
                  <small>{command.description}</small>
                </span>
              </button>
            )
          })}
        </div>
      )}
      {wikiMatch && !!wikiMatches.length && (
        <div
          ref={wikiMenuRef}
          className="slash-menu floating-caret-menu wiki-menu"
          style={menuPos ? { top: menuPos.top, left: menuPos.left } : undefined}
          role="menu"
          aria-label="Vincular documento interno"
        >
          {wikiMatches.map((doc, index) => (
            <button
              type="button"
              role="menuitem"
              key={doc.id}
              className={index === wikiIndex % wikiMatches.length ? 'active' : ''}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => runWiki(index)}
            >
              {doc.title}
            </button>
          ))}
        </div>
      )}
      {!readOnly && (
      <BubbleMenu
        editor={editor}
        className="context-formatting"
        shouldShow={({ state }) =>
          !state.selection.empty &&
          !(state.selection instanceof NodeSelection) &&
          !editor.isActive('codeBlock') &&
          !editor.isActive('image') &&
          !editor.isActive('video')
        }
      >
        <EditorAISelectionBar selectedText={selectedText} onOffer={offer} />
        <div className="bubble-turn-wrap">
          <button
            type="button"
            className={`bubble-turn-btn ${turnIntoOpen ? 'active' : ''}`}
            aria-label="Transformar bloco em"
            aria-expanded={turnIntoOpen}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setTurnIntoOpen((v) => !v)}
          >
            <span>
              {editor.isActive('heading', { level: 1 })
                ? 'H1'
                : editor.isActive('heading', { level: 2 })
                  ? 'H2'
                  : editor.isActive('heading', { level: 3 })
                    ? 'H3'
                    : editor.isActive('bulletList')
                      ? 'Lista'
                      : editor.isActive('orderedList')
                        ? '1. Lista'
                        : editor.isActive('taskList')
                          ? 'Check'
                          : editor.isActive('blockquote')
                            ? 'Citação'
                            : 'Texto'}
            </span>
            <ChevronDown size={12} />
          </button>
          {turnIntoOpen && (
            <div className="bubble-turn-menu" role="menu" aria-label="Transformar em">
              {(
                [
                  ['Parágrafo', () => editor.chain().focus().setParagraph().run()],
                  ['Título H1', () => editor.chain().focus().toggleHeading({ level: 1 }).run()],
                  ['Título H2', () => editor.chain().focus().toggleHeading({ level: 2 }).run()],
                  ['Título H3', () => editor.chain().focus().toggleHeading({ level: 3 }).run()],
                  ['Lista', () => editor.chain().focus().toggleBulletList().run()],
                  ['Lista numerada', () => editor.chain().focus().toggleOrderedList().run()],
                  ['Checklist', () => editor.chain().focus().toggleTaskList().run()],
                  ['Citação', () => editor.chain().focus().toggleBlockquote().run()]
                ] as const
              ).map(([label, action]) => (
                <button
                  key={label}
                  type="button"
                  role="menuitem"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    action()
                    setTurnIntoOpen(false)
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          className={editor.isActive('bold') ? 'active' : ''}
          onMouseDown={(event) => event.preventDefault()}
          aria-label="Negrito na seleção"
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <strong>B</strong>
        </button>
        <button
          type="button"
          className={editor.isActive('italic') ? 'active' : ''}
          onMouseDown={(event) => event.preventDefault()}
          aria-label="Itálico na seleção"
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <em>I</em>
        </button>
        <button
          type="button"
          className={editor.isActive('underline') ? 'active' : ''}
          onMouseDown={(event) => event.preventDefault()}
          aria-label="Sublinhado na seleção"
          onClick={() => editor.chain().focus().toggleUnderline().run()}
        >
          <u>U</u>
        </button>
        <button
          type="button"
          className={editor.isActive('strike') ? 'active' : ''}
          onMouseDown={(event) => event.preventDefault()}
          aria-label="Riscado na seleção"
          onClick={() => editor.chain().focus().toggleStrike().run()}
        >
          <s>S</s>
        </button>
        <button
          type="button"
          className={editor.isActive('code') ? 'active' : ''}
          onMouseDown={(event) => event.preventDefault()}
          aria-label="Código inline na seleção"
          title="Código inline"
          onClick={() => editor.chain().focus().toggleCode().run()}
        >
          <Code size={13} />
        </button>
        <button
          type="button"
          className={editor.isActive('link') ? 'active' : ''}
          aria-label="Link na seleção"
          onMouseDown={(event) => event.preventDefault()}
          onClick={openLinkPopover}
        >
          Link
        </button>
        <span className="bubble-hl-group" role="group" aria-label="Cores de marca-texto">
          {(['yellow', 'green', 'blue', 'pink', 'purple'] as const).map((color) => (
            <button
              key={color}
              type="button"
              className={`bubble-hl-dot hl-${color}`}
              title={`Marca-texto ${color}`}
              aria-label={`Destacar em ${color}`}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                if (editor.isActive('highlight', { color })) {
                  editor.chain().focus().unsetMark('highlight').run()
                } else {
                  editor.chain().focus().setMark('highlight', { color }).run()
                }
              }}
            />
          ))}
        </span>
        <button
          type="button"
          title="Limpar formatação"
          aria-label="Limpar formatação da seleção"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => editor.chain().focus().unsetAllMarks().run()}
        >
          <RemoveFormatting size={13} />
        </button>
        {onCreateFlashcard && selectedText.trim() && (
          <button
            type="button"
            className="bubble-fc-btn"
            aria-label="Criar flashcard da seleção"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onCreateFlashcard(selectedText.trim())}
          >
            <Layers size={13} /> Card
          </button>
        )}
        {isEnabled('catlingua') && selectedText.trim() && selectedText.trim().length <= 80 && (
          <button
            type="button"
            className="bubble-fc-btn"
            title="Consultar no CatLingua (Dicionário)"
            aria-label="Consultar seleção no dicionário"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => openPlugin('catdictionary', selectedText.trim())}
          >
            <BookA size={13} /> Dict
          </button>
        )}
        {isEnabled('catlingua') && selectedText.trim() && (
          <button
            type="button"
            className="bubble-fc-btn"
            title="Traduzir no CatLingua"
            aria-label="Traduzir seleção"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => openPlugin('cattranslate', selectedText.trim().slice(0, 600))}
          >
            <Languages size={13} /> Traduzir
          </button>
        )}
      </BubbleMenu>
      )}
      {!readOnly && <EditorBlockHandle editor={editor} wrapRef={wrapRef} />}
      <EditorContent
        editor={editor}
        className="editor-content"
        onMouseDown={(event) => {
          if (event.button !== 0 || editor.isDestroyed) return
          const dom = editor.view.dom
          if (event.target !== dom && event.target !== event.currentTarget) return
          const lastEl = dom.lastElementChild
          if (!lastEl) return
          const rect = lastEl.getBoundingClientRect()
          if (event.clientY <= rect.bottom + 4) return
          event.preventDefault()
          const { state, view } = editor
          const lastNode = state.doc.lastChild
          if (lastNode && lastNode.type.name !== 'paragraph' && state.schema.nodes.paragraph) {
            const endPos = state.doc.content.size
            const tr = state.tr.insert(endPos, state.schema.nodes.paragraph.create())
            tr.setSelection(TextSelection.near(tr.doc.resolve(endPos + 1)))
            view.dispatch(tr.scrollIntoView())
            view.focus()
          } else {
            editor.chain().focus('end').run()
          }
        }}
      />
      <input
        ref={uploadRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void imageUpload(file)
          e.target.value = ''
        }}
      />
      <input
        ref={fileUploadRef}
        type="file"
        multiple
        hidden
        aria-label="Anexar arquivo na nota"
        onChange={(e) => {
          if (e.target.files?.length) void attachFiles(e.target.files)
          e.target.value = ''
        }}
      />
      <div className="sr-only" id={hintId}>
        Ctrl+B negrito, Ctrl+I itálico, Tab para recuar, Ctrl+Enter para sair de blocos, barra para blocos e colchetes duplos para vincular notas.
      </div>
      {spellingMenu && (
        <ContextMenu x={spellingMenu.x} y={spellingMenu.y} label="Correção em português e inglês"
          onClose={() => setSpellingMenu(null)}>
          {spellingMenu.suggestions.length ? spellingMenu.suggestions.map(word => (
            <button key={word} type="button" role="menuitem" onClick={() => spellingMenu.replace(word)}>{word}</button>
          )) : <span role="status">Nenhuma sugestão em português ou inglês.</span>}
          <hr className="context-menu-sep" />
          <button type="button" role="menuitem" onClick={() => spellingMenu.addToDictionary()}>
            Adicionar &ldquo;{spellingMenu.word}&rdquo; ao dicionário
          </button>
        </ContextMenu>
      )}
      {catVideoEnabled && linkContextMenu && (
        <ContextMenu
          x={linkContextMenu.x}
          y={linkContextMenu.y}
          label="Opções do link"
          onClose={() => setLinkContextMenu(null)}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = linkContextMenu
              setLinkContextMenu(null)
              setVideoDialog({
                open: true,
                initialUrl: target.href,
                insertAfterPos: target.insertAfterPos
              })
            }}
          >
            <Download size={14} aria-hidden="true" /> Baixar vídeo e colocar abaixo
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const href = linkContextMenu.href
              setLinkContextMenu(null)
              window.open(href, '_blank', 'noopener,noreferrer')
            }}
          >
            <ExternalLink size={14} aria-hidden="true" /> Abrir link em nova aba
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const href = linkContextMenu.href
              setLinkContextMenu(null)
              void navigator.clipboard?.writeText(href).catch(() => {})
            }}
          >
            <Copy size={14} aria-hidden="true" /> Copiar link
          </button>
        </ContextMenu>
      )}
      {catVideoEnabled && videoDialog.open && (
        <Suspense fallback={null}>
          <VideoInsertDialog
            open={videoDialog.open}
            initialUrl={videoDialog.initialUrl}
            insertHint={
              videoDialog.insertAfterPos !== null
                ? 'Após baixar, o player será inserido logo abaixo do link na nota.'
                : undefined
            }
            onClose={() => setVideoDialog({ open: false, initialUrl: '', insertAfterPos: null })}
            onInsert={insertVideoBlock}
          />
        </Suspense>
      )}
    </div>
  )
}

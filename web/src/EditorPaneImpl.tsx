import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useEditor, useEditorState, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import { TableKit } from '@tiptap/extension-table'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details'
import { BubbleMenu } from '@tiptap/react/menus'
import type { ChainedCommands, Editor } from '@tiptap/core'
import {
  HighlightedCode,
  Columns,
  Column,
  Callout,
  TextHighlight,
  InlineMath
} from './features/library/AdvancedBlocks'
import type { EditorHeading, EditorMetrics, EditorPaneProps } from './EditorPane'
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Code2,
  Heading1,
  Heading2,
  List,
  ListOrdered,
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
  X
} from 'lucide-react'
import { download, uploadImage } from './api'
import { uploadWorkspaceAsset } from './features/library/fileImport'
import type { NoteDoc } from './api'
import { useAI, useAIActions } from './features/ai/AIContext'
import type { Action } from './features/ai/AIContext'

const allowedLink = (url: string) => /^https?:\/\//i.test(url) || /^mailto:/i.test(url)

function computeMetrics(editor: Editor): EditorMetrics {
  const parts: string[] = []
  const headings: EditorHeading[] = []
  let idx = 0
  editor.state.doc.descendants((node) => {
    if (node.type.name === 'heading') {
      const level = Number(node.attrs?.level || 1)
      if (level >= 1 && level <= 3) {
        const headingText = node.textContent.trim()
        if (headingText) headings.push({ level, text: headingText, index: idx })
        idx++
      }
    } else if (node.type.name === 'inlineMath' && typeof node.attrs?.formula === 'string') {
      parts.push(node.attrs.formula)
    }
  })
  const text = (editor.state.doc.textContent || '') + (parts.length ? ' ' + parts.join(' ') : '')
  const trimmed = text.trim()
  const words = trimmed ? trimmed.split(/\s+/).length : 0
  return { chars: text.length, words, headings }
}

function EditorAISelectionBar({
  selectedText,
  onOffer
}: {
  selectedText: string
  onOffer: (action: Action) => void
}) {
  const ai = useAI()
  if (
    ai.info?.settings.mode !== 'LOCAL_SERVER' ||
    !ai.info.settings.consent ||
    !selectedText.trim()
  )
    return null
  return (
    <div className="editor-ai-actions" role="group" aria-label="Ações de IA para seleção">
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
          key={action}
          aria-label={`IA: ${label} seleção`}
          disabled={!selectedText.trim() || ai.busy}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => onOffer(action)}
        >
          {label}
        </button>
      ))}
      <span>Somente a seleção, com prévia antes de aplicar.</span>
    </div>
  )
}

export function EditorPane({
  content,
  onChange,
  onError,
  documents = [],
  onOpenDocument,
  onMetrics,
  onCreateFlashcard,
  onOpenAssetPreview
}: EditorPaneProps) {
  const ai = useAIActions()
  const hintId = useId()
  const wrapRef = useRef<HTMLDivElement>(null)
  const uploadRef = useRef<HTMLInputElement>(null)
  const fileUploadRef = useRef<HTMLInputElement>(null)
  const linkInputRef = useRef<HTMLInputElement>(null)
  const findInputRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [fileDropActive, setFileDropActive] = useState(false)
  const [slashHidden, setSlashHidden] = useState(false)
  const [slashIndex, setSlashIndex] = useState(0)
  const [wikiHidden, setWikiHidden] = useState(false)
  const [wikiIndex, setWikiIndex] = useState(0)
  const [findOpen, setFindOpen] = useState(false)
  const [findQuery, setFindQuery] = useState('')
  const [replaceQuery, setReplaceQuery] = useState('')
  const [showReplace, setShowReplace] = useState(false)
  const [matchCase, setMatchCase] = useState(false)
  const [findIdx, setFindIdx] = useState(0)
  const [linkPopover, setLinkPopover] = useState<{ open: boolean; value: string }>({
    open: false,
    value: ''
  })
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null)
  const menuKeys = useRef<((key: string) => boolean) | null>(null)
  const metricsTimer = useRef<number | undefined>(undefined)
  const onMetricsRef = useRef(onMetrics)
  onMetricsRef.current = onMetrics

  const scheduleMetrics = useCallback((ed: Editor, immediate = false) => {
    if (!onMetricsRef.current) return
    window.clearTimeout(metricsTimer.current)
    if (immediate) {
      onMetricsRef.current(computeMetrics(ed))
      return
    }
    metricsTimer.current = window.setTimeout(() => {
      if (!ed.isDestroyed) onMetricsRef.current?.(computeMetrics(ed))
    }, 220)
  }, [])

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        codeBlock: false,
        link: {
          openOnClick: false,
          isAllowedUri: (url, context) =>
            /^#document=[a-z0-9-]{1,100}$/i.test(url) || context.defaultValidate(url),
          HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer nofollow' }
        }
      }),
      Image.configure({
        allowBase64: false,
        resize: { enabled: true, alwaysPreserveAspectRatio: true },
        HTMLAttributes: { loading: 'lazy' }
      }),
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
      Placeholder.configure({
        placeholder:
          'Comece a escrever… Use / para blocos, [[ para vincular notas ou cole imagens.'
      })
    ],
    content,
    editorProps: {
      attributes: {
        class: 'tiptap-body',
        spellcheck: 'true',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': 'Conteúdo do editor',
        'aria-describedby': hintId
      },
      handleKeyDown(_view, event) {
        return menuKeys.current?.(event.key) || false
      },
      handleClick(_view, _position, event) {
        const attachment = (event.target as HTMLElement).closest(
          'a[href^="/api/workspace/assets/"]'
        )
        if (attachment) {
          event.preventDefault()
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
        const link = (event.target as HTMLElement).closest('a[href^="#document="]')
        if (link && onOpenDocument) {
          event.preventDefault()
          onOpenDocument(link.getAttribute('href')!.slice('#document='.length))
          return true
        }
        return false
      },
      handlePaste(view, event) {
        const file = [...(event.clipboardData?.files || [])].find((f) =>
          f.type.startsWith('image/')
        )
        if (!file) return false
        void uploadImage(file)
          .then((src) => {
            if (!view.isDestroyed) {
              const node = view.state.schema.nodes.image.create({ src })
              view.dispatch(view.state.tr.replaceSelectionWith(node))
            }
          })
          .catch((e) => onError(e.message))
        return true
      },
      handleDrop(view, event, _slice, moved) {
        if (moved) return false
        const files = [...(event.dataTransfer?.files || [])]
        if (!files.length) return false
        event.preventDefault()
        setFileDropActive(false)
        const coords = view.posAtCoords({ left: event.clientX, top: event.clientY })
        void (async () => {
          setUploading(true)
          try {
            let insertPos = coords?.pos ?? view.state.selection.from
            for (const file of files) {
              if (view.isDestroyed) return
              if (file.type.startsWith('image/')) {
                const src = await uploadImage(file)
                if (view.isDestroyed) return
                const node = view.state.schema.nodes.image.create({ src, alt: file.name })
                const pos = Math.min(insertPos, view.state.doc.content.size)
                view.dispatch(view.state.tr.insert(pos, node))
                insertPos = pos + node.nodeSize
              } else {
                const attachment = await uploadWorkspaceAsset(file)
                if (view.isDestroyed) return
                const linkMark = view.state.schema.marks.link.create({ href: attachment.href })
                const linkText = view.state.schema.text(file.name, [linkMark])
                const spacer = view.state.schema.text(' ')
                const pos = Math.min(insertPos, view.state.doc.content.size)
                view.dispatch(view.state.tr.insert(pos, [linkText, spacer]))
                insertPos = pos + linkText.nodeSize + spacer.nodeSize
              }
            }
          } catch (e) {
            onError(e instanceof Error ? e.message : 'Falha ao enviar arquivo')
          } finally {
            setUploading(false)
          }
        })()
        return true
      }
    },
    onCreate({ editor: e }) {
      scheduleMetrics(e, true)
    },
    onUpdate({ editor: e }) {
      setSlashHidden(false)
      setSlashIndex(0)
      setWikiHidden(false)
      setWikiIndex(0)
      onChange(e.getJSON() as NoteDoc)
      scheduleMetrics(e)
    },
    immediatelyRender: false
  })

  useEffect(() => () => window.clearTimeout(metricsTimer.current), [])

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
      requestAnimationFrame(() => {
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

  const findMatches = useMemo(
    () => (findOpen && findQuery ? collectMatches(findQuery, matchCase) : []),
    [findOpen, findQuery, matchCase, collectMatches, editor?.state.doc]
  )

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
    if (!editor) return
    const handleInsert = (event: Event) => {
      const detail = (event as CustomEvent<{ nodes?: unknown[] }>).detail
      if (!detail?.nodes?.length || editor.isDestroyed) return
      editor.chain().focus('end').insertContent(detail.nodes).run()
    }
    window.addEventListener('cathub:editor-insert', handleInsert)
    return () => window.removeEventListener('cathub:editor-insert', handleInsert)
  }, [editor])

  // Subscribe only to toolbar flags + slash/wiki trigger text + selection non-empty state.
  useEditorState({
    editor,
    selector: ({ editor: current }) => {
      if (!current) return ''
      const sel = current.state.selection
      const parent = sel.$from.parent
      const beforeText =
        sel.empty && parent.type.name === 'paragraph'
          ? parent.textBetween(0, sel.$from.parentOffset)
          : ''
      const slashSig = /^\/[^\s/]*$/.test(beforeText) ? beforeText : ''
      const wikiMatch = beforeText.match(/\[\[([^\]]*)$/)
      const wikiSig = wikiMatch ? wikiMatch[1] : ''
      const selSig = sel.empty ? '' : `${sel.from}:${sel.to}`
      return (
        [
          current.isActive('bold'),
          current.isActive('italic'),
          current.isActive('underline'),
          current.isActive('strike'),
          current.isActive('highlight'),
          current.isActive('bulletList'),
          current.isActive('orderedList'),
          current.isActive('blockquote'),
          current.isActive('codeBlock'),
          current.isActive('link'),
          current.isActive('heading', { level: 1 }),
          current.isActive('heading', { level: 2 }),
          current.isActive('table'),
          current.can().undo(),
          current.can().redo()
        ].join(',') + `|${slashSig}|${wikiSig}|${selSig}`
      )
    }
  })

  const commands = useMemo(() => {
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
        label: 'Tabela',
        run: (chain: ChainedCommands) =>
          chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true })
      },
      { label: 'Checklist', run: (chain: ChainedCommands) => chain.toggleTaskList() },
      { label: 'Código', run: code('javascript', '// Seu código') },
      { label: 'LaTeX', run: code('latex', 'E = mc^2') },
      {
        label: 'Fórmula inline',
        run: (chain: ChainedCommands) =>
          chain.insertContent({ type: 'inlineMath', attrs: { formula: 'E = mc^2' } })
      },
      {
        label: 'Callout / Nota',
        run: (chain: ChainedCommands) =>
          chain.insertContent({
            type: 'callout',
            attrs: { variant: 'note' },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Ponto importante…' }] }]
          })
      },
      {
        label: 'Dica',
        run: (chain: ChainedCommands) =>
          chain.insertContent({
            type: 'callout',
            attrs: { variant: 'tip' },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Dica de estudo…' }] }]
          })
      },
      {
        label: 'Atenção',
        run: (chain: ChainedCommands) =>
          chain.insertContent({
            type: 'callout',
            attrs: { variant: 'warning' },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Cuidado com este detalhe…' }] }]
          })
      },
      {
        label: 'Definição',
        run: (chain: ChainedCommands) =>
          chain.insertContent({
            type: 'callout',
            attrs: { variant: 'definition' },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Definição formal…' }] }]
          })
      },
      { label: 'Mermaid', run: code('mermaid', 'graph LR\n  A[Ideia] --> B[Estudo]') },
      { label: 'Gráfico', run: code('chart', '[2, 5, 3, 8, 6]') },
      { label: 'Calculadora', run: code('calculator') },
      {
        label: 'Expansível',
        run: (chain: ChainedCommands) =>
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
        run: (chain: ChainedCommands) =>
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
      }
    ]
  }, [])

  const imageUpload = async (file: File) => {
    if (!editor) return
    try {
      setUploading(true)
      const src = await uploadImage(file)
      editor.chain().focus().setImage({ src, alt: file.name }).run()
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Falha no upload')
    } finally {
      setUploading(false)
    }
  }

  const attachFiles = async (files: FileList | File[]) => {
    if (!editor) return
    try {
      setUploading(true)
      for (const file of Array.from(files)) {
        if (file.type.startsWith('image/')) {
          const src = await uploadImage(file)
          editor.chain().focus().setImage({ src, alt: file.name }).run()
        } else {
          const attachment = await uploadWorkspaceAsset(file)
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
      onError(e instanceof Error ? e.message : 'Falha ao anexar arquivo')
    } finally {
      setUploading(false)
    }
  }

  const openLinkPopover = () => {
    if (!editor) return
    const currentHref = String(editor.getAttributes('link').href || '')
    setLinkPopover({ open: true, value: currentHref || 'https://' })
    requestAnimationFrame(() => {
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
  const beforeCaretText =
    editor &&
    editor.state.selection.empty &&
    editor.state.selection.$from.parent.type.name === 'paragraph'
      ? editor.state.selection.$from.parent.textBetween(0, editor.state.selection.$from.parentOffset)
      : ''

  const slash = !slashHidden && /^\/[^\s/]*$/.test(beforeCaretText)
  const matches = slash
    ? commands.filter((command) =>
        command.label.toLocaleLowerCase().startsWith(beforeCaretText.slice(1).toLocaleLowerCase())
      )
    : []

  const wikiMatch = !wikiHidden && documents.length ? beforeCaretText.match(/\[\[([^\]]*)$/) : null
  const wikiQuery = wikiMatch ? wikiMatch[1].trim().toLocaleLowerCase('pt-BR') : ''
  const wikiMatches = wikiMatch
    ? documents
        .filter((d) => !wikiQuery || d.title.toLocaleLowerCase('pt-BR').includes(wikiQuery))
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
      const left = Math.max(8, Math.min(coords.left - box.left, Math.max(8, box.width - 240)))
      const top = Math.max(44, coords.bottom - box.top + 6)
      setMenuPos({ top, left })
    } catch {
      setMenuPos(null)
    }
  }, [editor, menuActive, caretFrom])

  if (!editor) return <div className="editor-loading">Preparando editor...</div>

  const { from, to } = editor.state.selection
  const selectedText = from !== to ? editor.state.doc.textBetween(from, to, '\n') : ''

  const runSlash = (index: number) => {
    const command = matches[index]
    if (!command) return
    command
      .run(
        editor
          .chain()
          .focus()
          .deleteRange({ from: from - beforeCaretText.length, to: from })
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
      if (key === 'Enter') {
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
      if (key === 'Enter') {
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
    ai.select({
      text: selectedText,
      action,
      apply: (text) => {
        if (editor.isDestroyed || !editor.state.doc.eq(snapshot)) return false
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
      className={`editor-wrap ${fileDropActive ? 'is-file-drop' : ''}`}
      ref={wrapRef}
      onDragOver={(event) => {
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
      <div className="editor-toolbar" role="group" aria-label="Formatação do texto">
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
            'Marca-texto',
            Highlighter,
            () => editor.chain().focus().toggleMark('highlight', { color: 'yellow' }).run(),
            editor.isActive('highlight')
          )}
        </div>
        <div className="toolbar-group">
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
            'Citação',
            Quote,
            () => editor.chain().focus().toggleBlockquote().run(),
            editor.isActive('blockquote')
          )}
        </div>
        <div className="toolbar-group">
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
        </div>
        <div className="toolbar-group secondary-tools">
          {item(
            'Desfazer',
            Undo2,
            () => editor.chain().focus().undo().run(),
            undefined,
            !editor.can().undo()
          )}
          {item(
            'Refazer',
            Redo2,
            () => editor.chain().focus().redo().run(),
            undefined,
            !editor.can().redo()
          )}
          {item(
            'Localizar e substituir (Ctrl+F)',
            Search,
            () => {
              setFindOpen((v) => !v)
              requestAnimationFrame(() => findInputRef.current?.focus())
            },
            findOpen
          )}
        </div>
        {uploading && (
          <span className="upload-busy" role="status">
            <CloudUpload size={14} /> Enviando
          </span>
        )}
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
            {commands.map((command) => (
              <option key={command.label}>{command.label}</option>
            ))}
          </select>
          {!!documents.length && (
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
      {slash && !!matches.length && (
        <div
          className="slash-menu floating-caret-menu"
          style={menuPos ? { top: menuPos.top, left: menuPos.left } : undefined}
          role="menu"
          aria-label="Comandos do editor"
        >
          {matches.map((command, index) => (
            <button
              type="button"
              role="menuitem"
              key={command.label}
              className={index === slashIndex % matches.length ? 'active' : ''}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => runSlash(index)}
            >
              {command.label}
            </button>
          ))}
        </div>
      )}
      {wikiMatch && !!wikiMatches.length && (
        <div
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
      <BubbleMenu
        editor={editor}
        className="context-formatting"
        shouldShow={({ state }) => !state.selection.empty && !editor.isActive('codeBlock')}
      >
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          aria-label="Negrito na seleção"
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          B
        </button>
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          aria-label="Itálico na seleção"
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          I
        </button>
        <button
          type="button"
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
      </BubbleMenu>
      <EditorAISelectionBar selectedText={selectedText} onOffer={offer} />
      <EditorContent editor={editor} className="editor-content" />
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
      <div className="editor-hint" id={hintId}>
        Ctrl/⌘+B negrito · Ctrl/⌘+I itálico · / blocos · [[ vincular nota · Arraste imagens (5 MB) ou arquivos (20 MB)
        <span className="editor-mobile-guide">
          Deslize a barra de formatação para ver mais opções.
        </span>
      </div>
    </div>
  )
}

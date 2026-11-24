import { useId, useRef, useState } from 'react'
import { useEditor, useEditorState, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import { TableKit } from '@tiptap/extension-table'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { Details, DetailsSummary, DetailsContent } from '@tiptap/extension-details'
import { BubbleMenu } from '@tiptap/react/menus'
import type { ChainedCommands } from '@tiptap/core'
import { HighlightedCode, Columns, Column } from './features/library/AdvancedBlocks'
import type { EditorPaneProps } from './EditorPane'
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
  CloudUpload
} from 'lucide-react'
import { download, uploadImage } from './api'
import type { NoteDoc } from './api'
import { useAI } from './features/ai/AIContext'
import type { Action } from './features/ai/AIContext'

const allowedLink = (url: string) => /^https?:\/\//i.test(url) || /^mailto:/i.test(url)
export function EditorPane({
  content,
  onChange,
  onError,
  documents = [],
  onOpenDocument
}: EditorPaneProps) {
  const ai = useAI()
  const hintId = useId()
  const uploadRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [slashHidden, setSlashHidden] = useState(false)
  const [slashIndex, setSlashIndex] = useState(0)
  const slashKeys = useRef<((key: string) => boolean) | null>(null)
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
      HighlightedCode,
      Placeholder.configure({
        placeholder: 'Comece a escrever… Cole textos ou adicione imagens pela barra de formatação.'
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
        return slashKeys.current?.(event.key) || false
      },
      handleClick(_view, _position, event) {
        const attachment = (event.target as HTMLElement).closest(
          'a[href^="/api/workspace/assets/"]'
        )
        if (attachment) {
          event.preventDefault()
          void download(
            attachment.getAttribute('href')!.slice(4),
            attachment.textContent || 'anexo'
          ).catch((error) => onError(error.message))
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
      }
    },
    onUpdate({ editor: e }) {
      setSlashHidden(false)
      setSlashIndex(0)
      onChange(e.getJSON() as NoteDoc)
    },
    immediatelyRender: false
  })
  // Selection-only changes must update toggle states and undo/redo availability too.
  useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current
        ? [
            ...[
              'bold',
              'italic',
              'underline',
              'strike',
              'bulletList',
              'orderedList',
              'blockquote',
              'codeBlock',
              'link'
            ].map((name) => current.isActive(name)),
            current.isActive('heading', { level: 1 }),
            current.isActive('heading', { level: 2 }),
            current.can().undo(),
            current.can().redo()
          ].join(',') +
          `:${current.state.selection.from}:${current.state.selection.to}:${current.state.selection.$from.parent.textContent}:${current.isActive('table')}`
        : ''
  })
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
  const addLink = () => {
    if (!editor) return
    const current = String(editor.getAttributes('link').href || '')
    const input = window.prompt('Link completo (https://...)', current || 'https://')
    if (input === null) return
    if (!input.trim()) {
      editor.chain().focus().unsetLink().run()
      return
    }
    if (!allowedLink(input.trim())) {
      onError('Use links https://, http:// ou mailto:')
      return
    }
    editor.chain().focus().extendMarkRange('link').setLink({ href: input.trim() }).run()
  }
  if (!editor) return <div className="editor-loading">Preparando editor...</div>
  const { from, to } = editor.state.selection
  const selectedText = editor.state.doc.textBetween(from, to, '\n')
  const code =
    (language: string, text = '') =>
    (chain: ChainedCommands) =>
      chain.insertContent({
        type: 'codeBlock',
        attrs: { language },
        content: text ? [{ type: 'text', text }] : []
      })
  const commands = [
    {
      label: 'Tabela',
      run: (chain: ChainedCommands) => chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true })
    },
    { label: 'Checklist', run: (chain: ChainedCommands) => chain.toggleTaskList() },
    { label: 'Código', run: code('javascript', '// Seu código') },
    { label: 'LaTeX', run: code('latex', 'E = mc^2') },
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
  const slashText =
    editor.state.selection.empty && editor.state.selection.$from.parent.type.name === 'paragraph'
      ? editor.state.selection.$from.parent.textBetween(
          0,
          editor.state.selection.$from.parentOffset
        )
      : ''
  const slash = !slashHidden && /^\/[^\s/]*$/.test(slashText)
  const matches = slash
    ? commands.filter((command) =>
        command.label.toLocaleLowerCase().startsWith(slashText.slice(1).toLocaleLowerCase())
      )
    : []
  const runSlash = (index: number) => {
    const command = matches[index]
    if (!command) return
    command
      .run(
        editor
          .chain()
          .focus()
          .deleteRange({ from: from - slashText.length, to: from })
      )
      .run()
    setSlashHidden(true)
  }
  slashKeys.current = (key) => {
    if (!slash || !matches.length) return false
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
    <div className="editor-wrap">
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
          {item('Link', Link2, addLink, editor.isActive('link'))}
          {item('Linha divisória', Minus, () => editor.chain().focus().setHorizontalRule().run())}
          {item(
            'Adicionar imagem',
            ImagePlus,
            () => uploadRef.current?.click(),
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
                const document = documents.find((item) => item.id === event.target.value)
                if (document)
                  editor
                    .chain()
                    .focus()
                    .insertContent({
                      type: 'text',
                      text: document.title,
                      marks: [{ type: 'link', attrs: { href: `#document=${document.id}` } }]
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
                onClick={() => editor.chain().focus().addColumnAfter().run()}
              >
                Adicionar coluna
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
      {slash && !!matches.length && (
        <div className="slash-menu" role="menu" aria-label="Comandos do editor">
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
          onClick={addLink}
        >
          Link
        </button>
      </BubbleMenu>
      {ai.info?.settings.mode === 'LOCAL_SERVER' &&
        ai.info.settings.consent &&
        selectedText.trim() && (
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
                onClick={() => offer(action)}
              >
                {label}
              </button>
            ))}
            <span>Somente a seleção, com prévia antes de aplicar.</span>
          </div>
        )}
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
      <div className="editor-hint" id={hintId}>
        Ctrl/⌘+B negrito · Ctrl/⌘+I itálico · Ctrl/⌘+Z desfazer · Imagens até 5 MB
        <span className="editor-mobile-guide">
          Deslize a barra de formatação para ver mais opções.
        </span>
      </div>
    </div>
  )
}

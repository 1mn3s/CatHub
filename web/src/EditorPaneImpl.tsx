import { useId, useRef, useState } from 'react'
import { useEditor, useEditorState, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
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
import { uploadImage } from './api'
import type { NoteDoc } from './api'
import { useAI } from './features/ai/AIContext'
import type { Action } from './features/ai/AIContext'

type Props = {
  content: NoteDoc
  onChange: (content: NoteDoc) => void
  onError: (message: string) => void
}
const allowedLink = (url: string) => /^https?:\/\//i.test(url) || /^mailto:/i.test(url)
export function EditorPane({ content, onChange, onError }: Props) {
  const ai = useAI()
  const hintId = useId()
  const uploadRef = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: {
          openOnClick: false,
          HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer nofollow' }
        }
      }),
      Image.configure({ allowBase64: false, HTMLAttributes: { loading: 'lazy' } }),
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
          ].join(',') + `:${current.state.selection.from}:${current.state.selection.to}`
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
      </div>
      <div className="editor-ai-actions" role="group" aria-label="Ações de IA para seleção">
        {ai.info?.settings.mode === 'LOCAL_SERVER' ? (
          <>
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
          </>
        ) : (
          <button
            type="button"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => ai.setOpen(true)}
          >
            Configurar CatStudy AI (opcional)
          </button>
        )}
      </div>
      <EditorContent editor={editor} />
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

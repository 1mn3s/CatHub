import { useRef, useState } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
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

type Props = {
  content: NoteDoc
  onChange: (content: NoteDoc) => void
  onError: (message: string) => void
}
const allowedLink = (url: string) => /^https?:\/\//i.test(url) || /^mailto:/i.test(url)
export function EditorPane({ content, onChange, onError }: Props) {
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
        placeholder:
          'Comece a escrever…  Digite / para ideias, cole textos ou adicione imagens pela barra.'
      })
    ],
    content,
    editorProps: {
      attributes: { class: 'tiptap-body', spellcheck: 'true' },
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
  const item = (
    label: string,
    Icon: typeof Bold,
    execute: () => void,
    active = false,
    disabled = false
  ) => (
    <button
      type="button"
      className={`edit-tool ${active ? 'active' : ''}`}
      title={label}
      aria-label={label}
      onClick={execute}
      disabled={disabled}
    >
      <Icon size={17} />
    </button>
  )
  return (
    <div className="editor-wrap">
      <div className="editor-toolbar">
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
          {item('Adicionar imagem', ImagePlus, () => uploadRef.current?.click(), false, uploading)}
        </div>
        <div className="toolbar-group secondary-tools">
          {item(
            'Desfazer',
            Undo2,
            () => editor.chain().focus().undo().run(),
            false,
            !editor.can().undo()
          )}
          {item(
            'Refazer',
            Redo2,
            () => editor.chain().focus().redo().run(),
            false,
            !editor.can().redo()
          )}
        </div>
        {uploading && (
          <span className="upload-busy">
            <CloudUpload size={14} /> Enviando
          </span>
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
      <div className="editor-hint">
        Ctrl+B negrito · Ctrl+I itálico · Ctrl+Z desfazer · Imagens até 5 MB
      </div>
    </div>
  )
}

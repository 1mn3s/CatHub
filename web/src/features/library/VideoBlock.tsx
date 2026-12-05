import { useState } from 'react'
import { mergeAttributes, Node } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import type { NodeViewProps } from '@tiptap/react'
import { Download, ExternalLink, Film, Trash2 } from 'lucide-react'

export type VideoBlockAttrs = {
  src: string
  title?: string
  sourceUrl?: string | null
  caption?: string
  mimeType?: string
  width?: number
}

function safeVideoSrc(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  const s = raw.trim()
  if (/^\/api\/workspace\/assets\/[a-z0-9_-]{1,100}(\?inline=1)?$/i.test(s)) {
    return s.includes('?') ? s : `${s}?inline=1`
  }
  return ''
}

function downloadHrefFromSrc(src: string): string {
  return src.replace(/\?inline=1$/i, '')
}

function safeExternalUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const s = raw.trim()
  if (/^https?:\/\//i.test(s)) return s
  return null
}

function VideoNodeView({ node, updateAttributes, deleteNode, selected }: NodeViewProps) {
  const src = safeVideoSrc(node.attrs.src)
  const title = typeof node.attrs.title === 'string' && node.attrs.title.trim() ? node.attrs.title : 'Vídeo'
  const sourceUrl = safeExternalUrl(node.attrs.sourceUrl)
  const caption = typeof node.attrs.caption === 'string' ? node.attrs.caption : ''
  const width =
    typeof node.attrs.width === 'number' && node.attrs.width >= 25 && node.attrs.width <= 100
      ? node.attrs.width
      : 100

  const [editingCaption, setEditingCaption] = useState(false)
  const [captionDraft, setCaptionDraft] = useState(caption)

  if (!src) {
    return (
      <NodeViewWrapper className="cathub-video-block cathub-video-block-invalid" contentEditable={false}>
        <div className="cathub-video-head">
          <span className="cathub-video-title">
            <Film size={15} aria-hidden="true" />
            <span>Vídeo indisponível</span>
          </span>
          <button type="button" className="cathub-video-btn danger" onClick={deleteNode} title="Remover bloco">
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </div>
      </NodeViewWrapper>
    )
  }

  const commitCaption = () => {
    setEditingCaption(false)
    const trimmed = captionDraft.trim().slice(0, 500)
    if (trimmed !== caption) {
      updateAttributes({ caption: trimmed })
    }
  }

  return (
    <NodeViewWrapper
      className={`cathub-video-block${selected ? ' is-selected' : ''}`}
      data-cathub-video=""
      contentEditable={false}
      style={{ maxWidth: `${width}%` }}
    >
      <div className="cathub-video-head">
        <div className="cathub-video-title" title={title}>
          <Film size={15} aria-hidden="true" />
          <span>{title}</span>
        </div>
        <div className="cathub-video-actions">
          <div className="cathub-video-widths" role="group" aria-label="Largura do vídeo">
            {([65, 85, 100] as const).map((pct) => (
              <button
                key={pct}
                type="button"
                className={`cathub-video-btn${width === pct ? ' active' : ''}`}
                onClick={() => updateAttributes({ width: pct })}
                title={`Largura ${pct}%`}
              >
                {pct}%
              </button>
            ))}
          </div>
          {sourceUrl && (
            <a
              className="cathub-video-btn"
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              title={`Abrir fonte original: ${sourceUrl}`}
            >
              <ExternalLink size={14} aria-hidden="true" />
              <span>Fonte</span>
            </a>
          )}
          <a
            className="cathub-video-btn"
            href={downloadHrefFromSrc(src)}
            download
            title="Baixar arquivo do vídeo"
          >
            <Download size={14} aria-hidden="true" />
          </a>
          <button
            type="button"
            className="cathub-video-btn danger"
            onClick={deleteNode}
            title="Remover vídeo da nota"
            aria-label="Remover vídeo da nota"
          >
            <Trash2 size={14} aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="cathub-video-stage">
        <video
          className="cathub-video-player"
          controls
          preload="metadata"
          playsInline
          src={src}
        />
      </div>
      <div className="cathub-video-foot">
        {editingCaption ? (
          <input
            type="text"
            className="cathub-video-caption-input"
            value={captionDraft}
            onChange={(e) => setCaptionDraft(e.target.value)}
            onBlur={commitCaption}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitCaption()
              } else if (e.key === 'Escape') {
                setCaptionDraft(caption)
                setEditingCaption(false)
              }
            }}
            placeholder="Adicionar legenda ou anotação de pesquisa…"
            maxLength={500}
            autoFocus
          />
        ) : (
          <button
            type="button"
            className={`cathub-video-caption-btn${caption ? ' has-text' : ''}`}
            onClick={() => {
              setCaptionDraft(caption)
              setEditingCaption(true)
            }}
          >
            {caption || 'Adicionar legenda ou nota sobre este vídeo…'}
          </button>
        )}
      </div>
    </NodeViewWrapper>
  )
}

export const VideoBlock = Node.create({
  name: 'video',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addAttributes() {
    return {
      src: { default: '' },
      title: { default: 'Vídeo' },
      sourceUrl: { default: null },
      caption: { default: '' },
      mimeType: { default: 'video/mp4' },
      width: { default: 100 }
    }
  },

  parseHTML() {
    return [{ tag: 'figure[data-cathub-video]' }, { tag: 'video[data-cathub-video]' }]
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'figure',
      mergeAttributes(HTMLAttributes, { 'data-cathub-video': '' }),
      ['video', { src: HTMLAttributes.src, controls: 'true', preload: 'metadata' }]
    ]
  },

  addNodeView() {
    return ReactNodeViewRenderer(VideoNodeView)
  }
})

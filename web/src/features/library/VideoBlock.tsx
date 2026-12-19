import { useEffect, useState } from 'react'
import { mergeAttributes, Node } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import type { NodeViewProps } from '@tiptap/react'
import { Download, ExternalLink, Film, Trash2 } from 'lucide-react'
import {
  GitHubUnavailableMedia,
  invalidateLocalAssetProbe,
  probeLocalAssetAvailability
} from '../github-sync/GitHubUnavailableMedia'

export type VideoBlockAttrs = {
  src: string
  title?: string
  sourceUrl?: string | null
  caption?: string
  mimeType?: string
  width?: number
  size?: number | null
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
  const rawSrc = typeof node.attrs.src === 'string' ? node.attrs.src : ''
  const src = safeVideoSrc(rawSrc)
  const title = typeof node.attrs.title === 'string' && node.attrs.title.trim() ? node.attrs.title : 'Vídeo'
  const sourceUrl = safeExternalUrl(node.attrs.sourceUrl)
  const caption = typeof node.attrs.caption === 'string' ? node.attrs.caption : ''
  const attrSize =
    typeof node.attrs.size === 'number' && Number.isFinite(node.attrs.size) && node.attrs.size > 0
      ? node.attrs.size
      : null
  const width =
    typeof node.attrs.width === 'number' && node.attrs.width >= 25 && node.attrs.width <= 100
      ? node.attrs.width
      : 100

  const [editingCaption, setEditingCaption] = useState(false)
  const [captionDraft, setCaptionDraft] = useState(caption)
  const [availability, setAvailability] = useState<'checking' | 'available' | 'unavailable'>('checking')
  const [probedSize, setProbedSize] = useState<number | null>(null)
  const [probeTick, setProbeTick] = useState(0)

  useEffect(() => {
    if (!src) {
      setAvailability('unavailable')
      return
    }
    let alive = true
    setAvailability('checking')
    void probeLocalAssetAvailability(src).then((res) => {
      if (!alive) return
      setProbedSize(res.sizeBytes)
      setAvailability(res.available ? 'available' : 'unavailable')
    })
    return () => {
      alive = false
    }
  }, [src, probeTick])

  if (!src || availability === 'unavailable') {
    return (
      <NodeViewWrapper
        className={`cathub-video-block${selected ? ' is-selected' : ''}`}
        data-cathub-video=""
        contentEditable={false}
        style={{ maxWidth: `${width}%` }}
      >
        <GitHubUnavailableMedia
          kind="video"
          filename={title}
          sizeBytes={attrSize ?? probedSize}
          originalSrc={rawSrc || src}
          onRetry={
            src
              ? () => {
                  invalidateLocalAssetProbe(src)
                  setProbeTick((n) => n + 1)
                }
              : undefined
          }
        />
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
        {availability === 'checking' ? (
          <div className="ghs-media-unavailable" role="status">
            <div className="ghs-media-unavailable-icon" aria-hidden="true">
              <Film size={16} />
            </div>
            <div className="ghs-media-unavailable-body">
              <div className="ghs-media-unavailable-title">{title}</div>
              <div className="ghs-media-unavailable-sub">Verificando disponibilidade local…</div>
            </div>
          </div>
        ) : (
          <video
            className="cathub-video-player"
            controls
            preload="none"
            playsInline
            src={src}
            onError={() => {
              invalidateLocalAssetProbe(src)
              setAvailability('unavailable')
            }}
          />
        )}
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
      width: { default: 100 },
      size: { default: null }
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

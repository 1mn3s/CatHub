import { useEffect, useRef, useState } from 'react'
import { Extension } from '@tiptap/core'
import Image from '@tiptap/extension-image'
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import type { NodeViewProps } from '@tiptap/react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Columns2,
  Frame,
  LockOpen,
  MessageSquareText,
  PanelLeft,
  PanelRight,
  Sparkles,
  Trash2
} from 'lucide-react'
import { readAutoImageLayout, setAutoImageLayoutPref } from './editorPreferences'
import { ContextMenu } from '../../components/ContextMenu'
import { extractAttachmentIdFromSrc, isLocalOnlyMediaUrl } from '../github-sync/api'
import { GitHubAttachmentPolicy } from '../github-sync/GitHubAttachmentPolicy'
import { GitHubUnavailableMedia } from '../github-sync/GitHubUnavailableMedia'

export type ImageAlign = 'left' | 'center' | 'right' | 'float-left' | 'float-right' | 'inline'
export type ImageFrame = 'none' | 'subtle' | 'shadow' | 'polaroid'

const ALIGN_OPTIONS: Array<{ value: ImageAlign; label: string; icon: typeof AlignLeft }> = [
  { value: 'inline', label: 'Lado a lado (imagens juntas)', icon: Columns2 },
  { value: 'float-left', label: 'Contornar texto à esquerda', icon: PanelLeft },
  { value: 'float-right', label: 'Contornar texto à direita', icon: PanelRight },
  { value: 'left', label: 'Bloco à esquerda', icon: AlignLeft },
  { value: 'center', label: 'Centralizar imagem', icon: AlignCenter },
  { value: 'right', label: 'Bloco à direita', icon: AlignRight }
]

const FRAME_CYCLE: Array<{ value: ImageFrame; label: string }> = [
  { value: 'subtle', label: 'Borda sutil' },
  { value: 'shadow', label: 'Sombra' },
  { value: 'polaroid', label: 'Moldura' },
  { value: 'none', label: 'Sem borda' }
]

const WIDTH_PRESETS = [25, 40, 50, 75, 100] as const

function RichImageNodeView({ node, updateAttributes, deleteNode, selected, editor, getPos }: NodeViewProps) {
  const src = typeof node.attrs.src === 'string' ? node.attrs.src : ''
  const alt = typeof node.attrs.alt === 'string' ? node.attrs.alt : ''
  const title = typeof node.attrs.title === 'string' ? node.attrs.title : undefined
  const align: ImageAlign =
    ['left', 'center', 'right', 'float-left', 'float-right', 'inline'].includes(node.attrs.align)
      ? node.attrs.align
      : 'left'
  const frame: ImageFrame =
    ['none', 'subtle', 'shadow', 'polaroid'].includes(node.attrs.frame)
      ? node.attrs.frame
      : 'subtle'
  const caption = typeof node.attrs.caption === 'string' ? node.attrs.caption : ''
  const widthPx =
    typeof node.attrs.width === 'number' && node.attrs.width >= 50 && node.attrs.width <= 4096
      ? node.attrs.width
      : null
  const widthPct =
    typeof node.attrs.widthPct === 'number' && node.attrs.widthPct >= 15 && node.attrs.widthPct <= 100
      ? node.attrs.widthPct
      : null

  const [autoLayout, setAutoLayout] = useState(readAutoImageLayout)
  const [draggingWidth, setDraggingWidth] = useState<number | null>(null)
  const [editingCaption, setEditingCaption] = useState(false)
  const [captionDraft, setCaptionDraft] = useState(caption)
  const [imageUnavailable, setImageUnavailable] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null)
  const figureRef = useRef<HTMLElement | null>(null)
  const resizeCleanup = useRef<(() => void) | null>(null)
  const captionFinished = useRef(false)
  const editable = editor.isEditable
  const attachmentId = extractAttachmentIdFromSrc(src)
  const isLocalMedia = isLocalOnlyMediaUrl(src)

  useEffect(() => {
    setImageUnavailable(false)
  }, [src])

  useEffect(() => () => resizeCleanup.current?.(), [])

  useEffect(() => {
    const onPrefs = (event: Event) => {
      const detail = (event as CustomEvent<{ autoImageLayout?: boolean }>).detail
      setAutoLayout(
        detail?.autoImageLayout !== undefined ? detail.autoImageLayout !== false : readAutoImageLayout()
      )
    }
    window.addEventListener('cathub:editor-prefs-changed', onPrefs)
    return () => window.removeEventListener('cathub:editor-prefs-changed', onPrefs)
  }, [])

  const startResize = (direction: -1 | 1) => (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!editable || autoLayout) return
    event.preventDefault()
    event.stopPropagation()
    const el = figureRef.current
    if (!el) return
    resizeCleanup.current?.()
    const startX = event.clientX
    const startW = el.getBoundingClientRect().width
    const maxW = el.parentElement?.getBoundingClientRect().width || 1200

    let latest = Math.round(startW)
    setDraggingWidth(latest)

    const onMove = (moveEvent: PointerEvent) => {
      const delta = (moveEvent.clientX - startX) * direction
      const next = Math.max(80, Math.min(Math.round(maxW), Math.round(startW + delta)))
      latest = next
      setDraggingWidth(next)
    }
    const cleanup = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onCancel)
      resizeCleanup.current = null
    }
    const onUp = () => {
      cleanup()
      setDraggingWidth(null)
      if (!editor.isDestroyed && editor.isEditable) updateAttributes({ width: latest, widthPct: null, height: null })
    }
    const onCancel = () => {
      cleanup()
      setDraggingWidth(null)
    }
    resizeCleanup.current = cleanup
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onCancel)
  }

  const commitCaption = () => {
    if (captionFinished.current) return
    captionFinished.current = true
    setEditingCaption(false)
    const next = captionDraft.trim().slice(0, 500)
    if (next !== caption) updateAttributes({ caption: next || null })
  }

  const cycleFrame = () => {
    const idx = FRAME_CYCLE.findIndex((f) => f.value === frame)
    const next = FRAME_CYCLE[(idx + 1) % FRAME_CYCLE.length]
    updateAttributes({ frame: next.value })
  }

  const currentFrameLabel = FRAME_CYCLE.find((f) => f.value === frame)?.label || 'Borda sutil'

  const effectiveAlign: ImageAlign = autoLayout ? 'inline' : align
  const figureStyle: React.CSSProperties = autoLayout
    ? {}
    : draggingWidth
      ? { width: `${draggingWidth}px` }
      : widthPct
        ? { width: `${widthPct}%` }
        : widthPx
          ? { width: `${widthPx}px` }
          : {}

  return (
    <NodeViewWrapper
      as="figure"
      ref={figureRef}
      className={`cathub-rich-image align-${effectiveAlign} frame-${frame}${autoLayout ? ' is-auto-layout' : ''}${selected ? ' is-selected' : ''}${draggingWidth ? ' is-resizing' : ''}`}
      data-align={effectiveAlign}
      data-frame={frame}
      data-width-pct={!autoLayout && widthPct ? String(widthPct) : undefined}
      style={figureStyle}
      contentEditable={false}
      onContextMenu={(event: React.MouseEvent) => {
        if (!attachmentId) return
        event.preventDefault()
        event.stopPropagation()
        setContextMenu({ x: event.clientX, y: event.clientY })
      }}
    >
      {selected && editable && (
        <div
          className="cathub-image-toolbar"
          role="toolbar"
          aria-label="Opções de imagem"
          onMouseDown={(e) => e.preventDefault()}
        >
          {autoLayout ? (
            <div className="cathub-image-toolbar-group">
              <button
                type="button"
                className="active"
                title="Desativar organização automática para redimensionar e posicionar livremente"
                onClick={() => setAutoImageLayoutPref(false)}
              >
                <Sparkles size={13} />
                <span>Auto (lado a lado) · Liberar</span>
                <LockOpen size={12} />
              </button>
            </div>
          ) : (
            <>
              <div className="cathub-image-toolbar-group">
                {ALIGN_OPTIONS.map((opt) => {
                  const Icon = opt.icon
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      className={align === opt.value ? 'active' : ''}
                      title={opt.label}
                      aria-label={opt.label}
                      onClick={() => {
                        const nextAttrs: Record<string, unknown> = { align: opt.value }
                        if (
                          (opt.value === 'float-left' || opt.value === 'float-right') &&
                          !widthPx &&
                          !widthPct
                        ) {
                          nextAttrs.widthPct = 40
                        } else if (opt.value === 'inline' && !widthPx && !widthPct) {
                          nextAttrs.widthPct = 48
                        }
                        updateAttributes(nextAttrs)
                      }}
                    >
                      <Icon size={14} />
                    </button>
                  )
                })}
              </div>
              <span className="cathub-image-toolbar-sep" aria-hidden="true" />
              <div className="cathub-image-toolbar-group">
                {WIDTH_PRESETS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    className={widthPct === pct && !widthPx ? 'active' : ''}
                    title={`Largura ${pct}%`}
                    onClick={() => updateAttributes({ widthPct: pct, width: null, height: null })}
                  >
                    {pct}%
                  </button>
                ))}
              </div>
            </>
          )}
          <span className="cathub-image-toolbar-sep" aria-hidden="true" />
          <div className="cathub-image-toolbar-group">
            <button
              type="button"
              title={`Contorno: ${currentFrameLabel} (clique para alternar)`}
              aria-label={`Alternar contorno (${currentFrameLabel})`}
              onClick={cycleFrame}
            >
              <Frame size={14} />
              <span className="cathub-image-toolbar-text">{currentFrameLabel}</span>
            </button>
            <button
              type="button"
              className={caption || editingCaption ? 'active' : ''}
              title="Adicionar ou editar legenda"
              aria-label="Legenda da imagem"
              onClick={() => {
                captionFinished.current = false
                setCaptionDraft(caption)
                setEditingCaption(true)
              }}
            >
              <MessageSquareText size={14} />
            </button>
            <button
              type="button"
              className="danger"
              title="Remover imagem"
              aria-label="Remover imagem"
              onClick={deleteNode}
            >
              <Trash2 size={14} />
            </button>
          </div>
        </div>
      )}

      <div className="cathub-image-stage">
        {imageUnavailable && isLocalMedia ? (
          <GitHubUnavailableMedia
            kind="image"
            filename={alt || title}
            originalSrc={src}
            onRetry={() => {
              setImageUnavailable(false)
              setRetryNonce((n) => n + 1)
            }}
          />
        ) : (
          <img
            key={`${src}:${retryNonce}`}
            src={src}
            alt={alt}
            title={title}
            loading="lazy"
            draggable={false}
            onError={() => {
              if (isLocalMedia) setImageUnavailable(true)
            }}
            onMouseDown={(event) => {
              if (!editor.isEditable) return
              const position = getPos()
              if (typeof position !== 'number') return
              event.preventDefault()
              event.stopPropagation()
              editor.commands.setNodeSelection(position)
              editor.view.focus()
            }}
          />
        )}
        {editable && !autoLayout && !imageUnavailable && (
          <>
            <button
              type="button"
              className="cathub-image-handle handle-left"
              aria-label="Redimensionar imagem pela esquerda"
              title="Arraste para redimensionar"
              onPointerDown={startResize(-1)}
            />
            <button
              type="button"
              className="cathub-image-handle handle-right"
              aria-label="Redimensionar imagem pela direita"
              title="Arraste para redimensionar"
              onPointerDown={startResize(1)}
            />
          </>
        )}
      </div>

      {editingCaption ? (
        <figcaption className="cathub-image-caption">
          <input
            type="text"
            aria-label="Legenda da imagem"
            value={captionDraft}
            onChange={(e) => setCaptionDraft(e.target.value)}
            onBlur={commitCaption}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                commitCaption()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                captionFinished.current = true
                setCaptionDraft(caption)
                setEditingCaption(false)
              }
            }}
            placeholder="Escreva uma legenda para a imagem…"
            maxLength={500}
            autoFocus
          />
        </figcaption>
      ) : caption ? (
        <figcaption
          className="cathub-image-caption"
          onClick={() => {
            if (!editable) return
            captionFinished.current = false
            setCaptionDraft(caption)
            setEditingCaption(true)
          }}
        >
          {caption}
        </figcaption>
      ) : null}

      {contextMenu && attachmentId && (
        <ContextMenu
          x={contextMenu.x}
          y={contextMenu.y}
          label="Opções da imagem"
          onClose={() => setContextMenu(null)}
        >
          <GitHubAttachmentPolicy attachmentId={attachmentId} />
        </ContextMenu>
      )}
    </NodeViewWrapper>
  )
}

export const RichImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      align: {
        default: 'left',
        parseHTML: (el) => el.getAttribute('data-align') || 'left',
        renderHTML: (attrs) => (attrs.align && attrs.align !== 'left' ? { 'data-align': attrs.align } : {})
      },
      frame: {
        default: 'subtle',
        parseHTML: (el) => el.getAttribute('data-frame') || 'subtle',
        renderHTML: (attrs) => (attrs.frame && attrs.frame !== 'subtle' ? { 'data-frame': attrs.frame } : {})
      },
      widthPct: {
        default: null,
        parseHTML: (el) => {
          const raw = Number(el.getAttribute('data-width-pct'))
          return Number.isInteger(raw) && raw >= 15 && raw <= 100 ? raw : null
        },
        renderHTML: (attrs) =>
          typeof attrs.widthPct === 'number' ? { 'data-width-pct': String(attrs.widthPct) } : {}
      },
      caption: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-caption') || null,
        renderHTML: (attrs) => (attrs.caption ? { 'data-caption': attrs.caption } : {})
      }
    }
  },
  addNodeView() {
    return ReactNodeViewRenderer(RichImageNodeView)
  }
})

export const ParagraphIndent = Extension.create({
  name: 'paragraphIndent',
  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          indent: {
            default: 0,
            parseHTML: (el) => {
              const raw = Number(el.getAttribute('data-indent'))
              return Number.isInteger(raw) && raw >= 0 && raw <= 6 ? raw : 0
            },
            renderHTML: (attrs) =>
              typeof attrs.indent === 'number' && attrs.indent > 0
                ? { 'data-indent': String(attrs.indent) }
                : {}
          }
        }
      }
    ]
  },
  addKeyboardShortcuts() {
    const adjust = (delta: 1 | -1) => () => {
      const { state } = this.editor
      const { $from } = state.selection
      // Let lists, task lists, tables, and code blocks handle Tab natively
      for (let d = $from.depth; d > 0; d--) {
        const name = $from.node(d).type.name
        if (['listItem', 'taskItem', 'table', 'codeBlock'].includes(name)) return false
      }
      const node = $from.parent
      if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return false
      const current = typeof node.attrs.indent === 'number' ? node.attrs.indent : 0
      const next = Math.max(0, Math.min(6, current + delta))
      if (next === current) return delta < 0 ? false : true
      return this.editor.commands.updateAttributes(node.type.name, { indent: next })
    }
    return {
      Tab: adjust(1),
      'Shift-Tab': adjust(-1)
    }
  }
})

import { Fragment, lazy, memo, Suspense, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { NoteDoc } from '../types'
import { isStudioLanguage } from '../features/library/studio/types'
import { ContextMenu } from './ContextMenu'
import { extractAttachmentIdFromSrc, isLocalOnlyMediaUrl } from '../features/github-sync/api'
import { GitHubAttachmentPolicy } from '../features/github-sync/GitHubAttachmentPolicy'
import {
  GitHubUnavailableMedia,
  invalidateLocalAssetProbe,
  probeLocalAssetAvailability
} from '../features/github-sync/GitHubUnavailableMedia'

const StudioBlockRenderer = lazy(() => import('../features/library/studio/StudioBlockRenderer'))

let staticKatexCssLoaded = false

const CALLOUT_META: Record<string, { badge: string; label: string }> = {
  note: { badge: 'i', label: 'Nota' },
  tip: { badge: '✦', label: 'Dica' },
  warning: { badge: '!', label: 'Atenção' },
  important: { badge: '★', label: 'Importante' },
  definition: { badge: '§', label: 'Definição' }
}

function StaticLocalImage({ src, alt }: { src: string; alt: string }) {
  const [unavailable, setUnavailable] = useState(false)
  const [retryNonce, setRetryNonce] = useState(0)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const isLocal = isLocalOnlyMediaUrl(src)
  const attachmentId = extractAttachmentIdFromSrc(src)

  useEffect(() => {
    setUnavailable(false)
  }, [src])

  if (unavailable && isLocal) {
    return (
      <GitHubUnavailableMedia
        kind="image"
        filename={alt}
        originalSrc={src}
        onRetry={() => {
          setUnavailable(false)
          setRetryNonce((n) => n + 1)
        }}
      />
    )
  }

  return (
    <>
      <img
        key={`${src}:${retryNonce}`}
        src={src}
        alt={alt}
        loading="lazy"
        onError={() => {
          if (isLocal) setUnavailable(true)
        }}
        onContextMenu={(event) => {
          if (!attachmentId) return
          event.preventDefault()
          event.stopPropagation()
          setMenu({ x: event.clientX, y: event.clientY })
        }}
      />
      {menu && attachmentId && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          label="Opções da imagem"
          onClose={() => setMenu(null)}
        >
          <GitHubAttachmentPolicy attachmentId={attachmentId} />
        </ContextMenu>
      )}
    </>
  )
}

function StaticLocalVideo({
  rawSrc,
  src,
  title,
  caption,
  sourceUrl,
  width,
  sizeBytes
}: {
  rawSrc: string
  src: string
  title: string
  caption: string
  sourceUrl: string | null
  width: number
  sizeBytes: number | null
}) {
  const [availability, setAvailability] = useState<'checking' | 'available' | 'unavailable'>('checking')
  const [probedSize, setProbedSize] = useState<number | null>(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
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
  }, [src, tick])

  if (availability === 'unavailable') {
    return (
      <figure className="cathub-video-block" style={{ maxWidth: `${width}%` }}>
        <GitHubUnavailableMedia
          kind="video"
          filename={title}
          sizeBytes={sizeBytes ?? probedSize}
          originalSrc={rawSrc}
          onRetry={() => {
            invalidateLocalAssetProbe(src)
            setTick((n) => n + 1)
          }}
        />
        {caption && <figcaption className="cathub-video-caption-static">{caption}</figcaption>}
      </figure>
    )
  }

  return (
    <figure className="cathub-video-block" style={{ maxWidth: `${width}%` }}>
      <div className="cathub-video-head">
        <span className="cathub-video-title">{title}</span>
        {sourceUrl && (
          <a className="cathub-video-btn" href={sourceUrl} target="_blank" rel="noopener noreferrer">
            Fonte
          </a>
        )}
      </div>
      <div className="cathub-video-stage">
        {availability === 'checking' ? (
          <div className="ghs-media-unavailable" role="status">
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
      {caption && <figcaption className="cathub-video-caption-static">{caption}</figcaption>}
    </figure>
  )
}

function StaticInlineMath({ formula }: { formula: string }) {
  const [html, setHtml] = useState('')
  useEffect(() => {
    let cancelled = false
    if (!formula.trim()) return
    void (async () => {
      const [{ default: katex }] = await Promise.all([
        import('katex'),
        staticKatexCssLoaded
          ? Promise.resolve()
          : import('katex/dist/katex.min.css').then(() => {
              staticKatexCssLoaded = true
            })
      ])
      const rendered = katex.renderToString(formula, {
        displayMode: false,
        throwOnError: false,
        trust: false,
        strict: 'ignore',
        maxExpand: 200
      })
      if (!cancelled) setHtml(rendered)
    })().catch(() => {})
    return () => {
      cancelled = true
    }
  }, [formula])

  return html ? (
    <span className="cathub-inline-math-static" dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <code className="cathub-inline-math-static">${formula}$</code>
  )
}

type RichNode = {
  type?: string
  text?: string
  attrs?: Record<string, unknown>
  marks?: Array<{ type: string; attrs?: Record<string, unknown> }>
  content?: RichNode[]
}

function safeHref(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const href = raw.trim()
  if (href.startsWith('#document=')) return href
  try {
    const url = new URL(href, 'https://localhost')
    if (['http:', 'https:', 'mailto:'].includes(url.protocol)) return href
  } catch {}
  return null
}

function safeSrc(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const src = raw.trim()
  if (src.startsWith('/api/uploads/')) return src
  if (/^\/api\/workspace\/assets\/[a-z0-9_-]{1,100}(\?inline=1)?$/i.test(src)) return src
  try {
    const url = new URL(src)
    if (['http:', 'https:'].includes(url.protocol)) return src
  } catch {}
  return null
}

function renderMarks(text: string, marks: RichNode['marks'], key: string): ReactNode {
  if (!marks || !marks.length) return text
  return marks.reduce<ReactNode>((acc, mark, i) => {
    const mk = `${key}-m${i}`
    switch (mark.type) {
      case 'bold':
        return <strong key={mk}>{acc}</strong>
      case 'italic':
        return <em key={mk}>{acc}</em>
      case 'underline':
        return <u key={mk}>{acc}</u>
      case 'strike':
        return <s key={mk}>{acc}</s>
      case 'code':
        return <code key={mk}>{acc}</code>
      case 'highlight': {
        const color =
          typeof mark.attrs?.color === 'string' &&
          ['yellow', 'green', 'blue', 'pink', 'purple'].includes(mark.attrs.color)
            ? mark.attrs.color
            : 'yellow'
        return (
          <mark key={mk} className="cathub-highlight" data-color={color}>
            {acc}
          </mark>
        )
      }
      case 'link': {
        const href = safeHref(mark.attrs?.href)
        if (!href) return <Fragment key={mk}>{acc}</Fragment>
        const internal = href.startsWith('#document=')
        return (
          <a
            key={mk}
            href={href}
            {...(internal ? {} : { target: '_blank', rel: 'noopener noreferrer' })}
          >
            {acc}
          </a>
        )
      }
      default:
        return <Fragment key={mk}>{acc}</Fragment>
    }
  }, text)
}

function renderNode(node: RichNode, key: string): ReactNode {
  if (!node || typeof node !== 'object') return null
  const children = node.content?.map((child, idx) => renderNode(child, `${key}-${idx}`))
  switch (node.type) {
    case 'doc':
      return <Fragment key={key}>{children}</Fragment>
    case 'text':
      return <Fragment key={key}>{renderMarks(node.text || '', node.marks, key)}</Fragment>
    case 'hardBreak':
      return <br key={key} />
    case 'horizontalRule':
      return <hr key={key} />
    case 'paragraph':
      return <p key={key}>{children && children.length ? children : <br />}</p>
    case 'heading': {
      const level = Number(node.attrs?.level)
      if (level === 1) return <h1 key={key}>{children}</h1>
      if (level === 2) return <h2 key={key}>{children}</h2>
      if (level === 3) return <h3 key={key}>{children}</h3>
      if (level === 4) return <h4 key={key}>{children}</h4>
      if (level === 5) return <h5 key={key}>{children}</h5>
      return <h6 key={key}>{children}</h6>
    }
    case 'bulletList':
      return <ul key={key}>{children}</ul>
    case 'orderedList':
      return (
        <ol key={key} start={typeof node.attrs?.start === 'number' ? node.attrs.start : undefined}>
          {children}
        </ol>
      )
    case 'listItem':
      return <li key={key}>{children}</li>
    case 'taskList':
      return (
        <ul key={key} data-type="taskList">
          {children}
        </ul>
      )
    case 'taskItem':
      return (
        <li key={key} data-type="taskItem" data-checked={String(Boolean(node.attrs?.checked))}>
          <input type="checkbox" checked={Boolean(node.attrs?.checked)} readOnly disabled />
          <div>{children}</div>
        </li>
      )
    case 'blockquote':
      return <blockquote key={key}>{children}</blockquote>
    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' ? node.attrs.language : ''
      const text = node.content?.map((c) => c.text || '').join('') || ''
      if (isStudioLanguage(lang)) {
        return (
          <Suspense key={key} fallback={<p role="status">Carregando bloco…</p>}>
            <StudioBlockRenderer language={lang} source={text} readOnly />
          </Suspense>
        )
      }
      return (
        <pre key={key}>
          <code className={lang ? `language-${lang}` : undefined}>{text}</code>
        </pre>
      )
    }
    case 'image': {
      const src = safeSrc(node.attrs?.src)
      if (!src) return null
      return (
        <StaticLocalImage
          key={key}
          src={src}
          alt={typeof node.attrs?.alt === 'string' ? node.attrs.alt : ''}
        />
      )
    }
    case 'video': {
      const rawSrc = safeSrc(node.attrs?.src)
      if (!rawSrc || !rawSrc.startsWith('/api/workspace/assets/')) return null
      const src = rawSrc.includes('?') ? rawSrc : `${rawSrc}?inline=1`
      const title = typeof node.attrs?.title === 'string' && node.attrs.title.trim() ? node.attrs.title : 'Vídeo'
      const caption = typeof node.attrs?.caption === 'string' ? node.attrs.caption.trim() : ''
      const sourceUrl = safeHref(node.attrs?.sourceUrl)
      const sizeBytes =
        typeof node.attrs?.size === 'number' && Number.isFinite(node.attrs.size) && node.attrs.size > 0
          ? node.attrs.size
          : null
      const width =
        typeof node.attrs?.width === 'number' && node.attrs.width >= 25 && node.attrs.width <= 100
          ? node.attrs.width
          : 100
      return (
        <StaticLocalVideo
          key={key}
          rawSrc={rawSrc}
          src={src}
          title={title}
          caption={caption}
          sourceUrl={sourceUrl}
          width={width}
          sizeBytes={sizeBytes}
        />
      )
    }
    case 'table':
      return (
        <table key={key}>
          <tbody>{children}</tbody>
        </table>
      )
    case 'tableRow':
      return <tr key={key}>{children}</tr>
    case 'tableHeader':
      return (
        <th
          key={key}
          colSpan={typeof node.attrs?.colspan === 'number' ? node.attrs.colspan : undefined}
          rowSpan={typeof node.attrs?.rowspan === 'number' ? node.attrs.rowspan : undefined}
        >
          {children}
        </th>
      )
    case 'tableCell':
      return (
        <td
          key={key}
          colSpan={typeof node.attrs?.colspan === 'number' ? node.attrs.colspan : undefined}
          rowSpan={typeof node.attrs?.rowspan === 'number' ? node.attrs.rowspan : undefined}
        >
          {children}
        </td>
      )
    case 'details':
      return (
        <details key={key} open={Boolean(node.attrs?.open)}>
          {children}
        </details>
      )
    case 'detailsSummary':
      return <summary key={key}>{children}</summary>
    case 'detailsContent':
      return <div key={key}>{children}</div>
    case 'columns':
      return (
        <div key={key} className="document-columns" data-cathub-columns="">
          {children}
        </div>
      )
    case 'column':
      return (
        <div key={key} data-cathub-column="">
          {children}
        </div>
      )
    case 'callout': {
      const variant =
        typeof node.attrs?.variant === 'string' &&
        ['note', 'tip', 'warning', 'important', 'definition'].includes(node.attrs.variant)
          ? node.attrs.variant
          : 'note'
      const meta = CALLOUT_META[variant] || CALLOUT_META.note
      return (
        <div key={key} className={`cathub-callout variant-${variant}`} data-callout-variant={variant}>
          <div className="cathub-callout-static-head">
            <span className="cathub-callout-badge" aria-hidden="true">
              {meta.badge}
            </span>
            <span>{meta.label}</span>
          </div>
          <div className="cathub-callout-body">{children}</div>
        </div>
      )
    }
    case 'inlineMath': {
      const formula = typeof node.attrs?.formula === 'string' ? node.attrs.formula : ''
      return <StaticInlineMath key={key} formula={formula} />
    }
    default:
      return children ? <div key={key}>{children}</div> : null
  }
}

export const NoteDocView = memo(function NoteDocView({ doc }: { doc: NoteDoc | null | undefined }) {
  if (!doc) return null
  return <div className="ProseMirror notedoc-view">{renderNode(doc as RichNode, 'n')}</div>
})

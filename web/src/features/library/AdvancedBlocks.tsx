import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { InputRule, Mark, mergeAttributes, Node } from '@tiptap/core'
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import type { NodeViewProps } from '@tiptap/react'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { createLowlight } from 'lowlight'
import javascript from 'highlight.js/lib/languages/javascript'
import typescript from 'highlight.js/lib/languages/typescript'
import python from 'highlight.js/lib/languages/python'
import json from 'highlight.js/lib/languages/json'
import css from 'highlight.js/lib/languages/css'
import xml from 'highlight.js/lib/languages/xml'
import bash from 'highlight.js/lib/languages/bash'
import sql from 'highlight.js/lib/languages/sql'
import c from 'highlight.js/lib/languages/c'
import cpp from 'highlight.js/lib/languages/cpp'
import java from 'highlight.js/lib/languages/java'
import csharp from 'highlight.js/lib/languages/csharp'
import go from 'highlight.js/lib/languages/go'
import rust from 'highlight.js/lib/languages/rust'
import yaml from 'highlight.js/lib/languages/yaml'
import dockerfile from 'highlight.js/lib/languages/dockerfile'
import powershell from 'highlight.js/lib/languages/powershell'
import markdown from 'highlight.js/lib/languages/markdown'
import { InteractivePreview } from './InteractivePreview'
import {
  isStudioLanguage,
  MERMAID_TEMPLATES,
  STUDIO_LABELS,
  STUDIO_LANGUAGES
} from './studio/types'

const Preview = lazy(() => import('./BlockPreview'))
const StudioBlockRenderer = lazy(() => import('./studio/VisualToolEditor'))
const lowlight = createLowlight({
  javascript,
  typescript,
  python,
  json,
  css,
  xml,
  bash,
  sql,
  c,
  cpp,
  java,
  csharp,
  go,
  rust,
  yaml,
  dockerfile,
  powershell,
  markdown
})

const languages = [
  '',
  'javascript',
  'typescript',
  'python',
  'sql',
  'c',
  'cpp',
  'java',
  'csharp',
  'go',
  'rust',
  'bash',
  'powershell',
  'json',
  'yaml',
  'dockerfile',
  'css',
  'xml',
  'markdown',
  'latex',
  'mermaid',
  'chart',
  'calculator',
  ...STUDIO_LANGUAGES
]

function defaultAutoPreview() {
  try {
    return localStorage.getItem('cathub.editor.autopreview.v1') === 'true'
  } catch {
    return false
  }
}

function CodeView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const [preview, setPreview] = useState(defaultAutoPreview),
    [showJson, setShowJson] = useState(false),
    [copied, setCopied] = useState(false)
  const copyTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(copyTimer.current), [])
  const language = String(node.attrs.language || '')
  const isStudio = isStudioLanguage(language)
  const visual = ['latex', 'mermaid', 'chart', 'calculator'].includes(language)
  const replaceSource = (source: string) => {
    const position = getPos()
    if (position === undefined || editor.isDestroyed) return
    editor.commands.insertContentAt(
      { from: position + 1, to: position + node.nodeSize - 1 },
      source ? { type: 'text', text: source } : [],
      { updateSelection: false }
    )
  }
  return (
    <NodeViewWrapper
      className={`code-block-shell${isStudio && !showJson ? ' studio-visual-only' : ''}`}
    >
      <div className="code-block-controls" contentEditable={false}>
        <select
          aria-label="Linguagem do bloco"
          value={language}
          onChange={(event) => updateAttributes({ language: event.target.value })}
        >
          {!languages.includes(language) && <option value={language}>{language}</option>}
          {languages.map((value) => (
            <option key={value} value={value}>
              {isStudioLanguage(value) ? STUDIO_LABELS[value] : value || 'Texto simples'}
            </option>
          ))}
        </select>
        {language === 'mermaid' && (
          <select
            aria-label="Modelo Mermaid"
            value=""
            onChange={(event) => {
              const tpl = MERMAID_TEMPLATES.find((t) => t.id === event.target.value)
              if (tpl) {
                replaceSource(tpl.code)
                setPreview(true)
              }
            }}
          >
            <option value="">Modelo Mermaid…</option>
            {MERMAID_TEMPLATES.map((tpl) => (
              <option key={tpl.id} value={tpl.id}>
                {tpl.label}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(node.textContent).then(
              () => {
                if (editor.isDestroyed) return
                setCopied(true)
                window.clearTimeout(copyTimer.current)
                copyTimer.current = window.setTimeout(() => setCopied(false), 2000)
              },
              () => setCopied(false)
            )
          }}
        >
          {copied ? 'Copiado' : 'Copiar código'}
        </button>
        {isStudio && (
          <button
            type="button"
            aria-expanded={showJson}
            onClick={() => setShowJson((value) => !value)}
          >
            {showJson ? 'Ocultar JSON' : 'Ver JSON'}
          </button>
        )}
        {visual && (
          <button
            type="button"
            aria-expanded={preview}
            onClick={() => setPreview((value) => !value)}
          >
            {preview ? 'Ocultar prévia' : 'Mostrar prévia'}
          </button>
        )}
      </div>
      <pre>
        <NodeViewContent<'code'> as="code" style={{ whiteSpace: 'pre' }} />
      </pre>
      {isStudio && (
        <div contentEditable={false}>
          <Suspense fallback={<p role="status">Carregando bloco interativo…</p>}>
            <StudioBlockRenderer
              language={language}
              source={node.textContent}
              onChange={replaceSource}
            />
          </Suspense>
        </div>
      )}
      {visual && preview && (
        <div contentEditable={false}>
          {language === 'chart' || language === 'calculator' ? (
            <InteractivePreview
              language={language}
              source={node.textContent}
              onChange={replaceSource}
            />
          ) : (
            <Suspense fallback={<p role="status">Carregando prévia…</p>}>
              <Preview language={language} source={node.textContent} />
            </Suspense>
          )}
        </div>
      )}
    </NodeViewWrapper>
  )
}

export const HighlightedCode = CodeBlockLowlight.extend({
  addNodeView() {
    return ReactNodeViewRenderer(CodeView)
  }
}).configure({ lowlight })

export const Columns = Node.create({
  name: 'columns',
  group: 'block',
  content: 'column{2}',
  defining: true,
  parseHTML: () => [{ tag: 'div[data-cathub-columns]' }],
  renderHTML: () => ['div', { 'data-cathub-columns': '', class: 'document-columns' }, 0]
})

export const Column = Node.create({
  name: 'column',
  content: 'block+',
  defining: true,
  parseHTML: () => [{ tag: 'div[data-cathub-column]' }],
  renderHTML: () => ['div', { 'data-cathub-column': '' }, 0]
})

const CALLOUT_LABELS: Record<string, { label: string; badge: string }> = {
  note: { label: 'Nota', badge: 'i' },
  tip: { label: 'Dica', badge: '✦' },
  warning: { label: 'Atenção', badge: '!' },
  important: { label: 'Importante', badge: '★' },
  definition: { label: 'Definição', badge: '§' }
}

function CalloutView({ node, updateAttributes }: NodeViewProps) {
  const variant =
    typeof node.attrs.variant === 'string' && node.attrs.variant in CALLOUT_LABELS
      ? node.attrs.variant
      : 'note'
  const meta = CALLOUT_LABELS[variant]
  return (
    <NodeViewWrapper className={`cathub-callout variant-${variant}`} data-callout-variant={variant}>
      <div className="cathub-callout-head" contentEditable={false}>
        <span className="cathub-callout-badge" aria-hidden="true">
          {meta.badge}
        </span>
        <select
          aria-label="Tipo de bloco de destaque"
          value={variant}
          onChange={(e) => updateAttributes({ variant: e.target.value })}
        >
          {Object.entries(CALLOUT_LABELS).map(([key, info]) => (
            <option key={key} value={key}>
              {info.label}
            </option>
          ))}
        </select>
      </div>
      <NodeViewContent className="cathub-callout-body" />
    </NodeViewWrapper>
  )
}

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return {
      variant: {
        default: 'note',
        parseHTML: (el) => el.getAttribute('data-callout-variant') || 'note',
        renderHTML: (attrs) => ({ 'data-callout-variant': attrs.variant || 'note' })
      }
    }
  },
  parseHTML: () => [{ tag: 'div[data-cathub-callout]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'div',
    mergeAttributes(HTMLAttributes, { 'data-cathub-callout': '', class: 'cathub-callout' }),
    0
  ],
  addNodeView() {
    return ReactNodeViewRenderer(CalloutView)
  }
})

export const TextHighlight = Mark.create({
  name: 'highlight',
  addAttributes() {
    return {
      color: {
        default: 'yellow',
        parseHTML: (el) => el.getAttribute('data-color') || 'yellow',
        renderHTML: (attrs) => ({ 'data-color': attrs.color || 'yellow' })
      }
    }
  },
  parseHTML: () => [{ tag: 'mark[data-cathub-highlight]' }, { tag: 'mark' }],
  renderHTML: ({ HTMLAttributes }) => [
    'mark',
    mergeAttributes(HTMLAttributes, { 'data-cathub-highlight': '', class: 'cathub-highlight' }),
    0
  ]
})

let inlineKatexCssLoaded = false

function InlineMathView({ node, updateAttributes, selected, editor, getPos }: NodeViewProps) {
  const formula = String(node.attrs.formula || '')
  const [editing, setEditing] = useState(!formula)
  const [draft, setDraft] = useState(formula)
  const [html, setHtml] = useState('')
  const [err, setErr] = useState('')
  const mountedRef = useRef(true)
  const focusRafRef = useRef<number | null>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (focusRafRef.current !== null) {
        window.cancelAnimationFrame(focusRafRef.current)
        focusRafRef.current = null
      }
    }
  }, [])

  const restoreEditorFocus = () => {
    if (focusRafRef.current !== null) window.cancelAnimationFrame(focusRafRef.current)
    focusRafRef.current = window.requestAnimationFrame(() => {
      focusRafRef.current = null
      if (!mountedRef.current || editor.isDestroyed) return
      const pos = typeof getPos === 'function' ? getPos() : undefined
      if (typeof pos === 'number') {
        const target = Math.min(pos + node.nodeSize, editor.state.doc.content.size)
        editor.chain().focus().setTextSelection(target).run()
      } else {
        editor.commands.focus()
      }
    })
  }

  useEffect(() => {
    setDraft(formula)
  }, [formula])

  useEffect(() => {
    let cancelled = false
    if (!formula.trim()) {
      setHtml('')
      return
    }
    void (async () => {
      const [{ default: katex }] = await Promise.all([
        import('katex'),
        inlineKatexCssLoaded
          ? Promise.resolve()
          : import('katex/dist/katex.min.css').then(() => {
              inlineKatexCssLoaded = true
            })
      ])
      const rendered = katex.renderToString(formula, {
        displayMode: false,
        throwOnError: false,
        trust: false,
        strict: 'ignore',
        maxExpand: 200
      })
      if (!cancelled) {
        setHtml(rendered)
        setErr('')
      }
    })().catch(() => {
      if (!cancelled) setErr('LaTeX inválido')
    })
    return () => {
      cancelled = true
    }
  }, [formula])

  const commit = (refocus = false) => {
    updateAttributes({ formula: draft.trim() || 'x^2' })
    setEditing(false)
    if (refocus) restoreEditorFocus()
  }

  return (
    <NodeViewWrapper
      as="span"
      className={`cathub-inline-math ${selected ? 'is-selected' : ''}`}
      contentEditable={false}
    >
      {editing ? (
        <input
          type="text"
          className="cathub-inline-math-input"
          aria-label="Fórmula LaTeX inline"
          value={draft}
          autoFocus
          placeholder="E = mc^2"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commit(false)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Tab') {
              e.preventDefault()
              commit(true)
            } else if (e.key === 'Escape') {
              e.preventDefault()
              setDraft(formula)
              setEditing(false)
              restoreEditorFocus()
            }
          }}
        />
      ) : (
        <button
          type="button"
          className="cathub-inline-math-render"
          title="Clique para editar fórmula LaTeX"
          onClick={() => setEditing(true)}
        >
          {err ? (
            <code className="math-err">{formula}</code>
          ) : html ? (
            <span dangerouslySetInnerHTML={{ __html: html }} />
          ) : (
            <code>{formula || '$...$'}</code>
          )}
        </button>
      )}
    </NodeViewWrapper>
  )
}

export const InlineMath = Node.create({
  name: 'inlineMath',
  group: 'inline',
  inline: true,
  atom: true,
  addAttributes() {
    return {
      formula: {
        default: 'E = mc^2',
        parseHTML: (el) => el.getAttribute('data-formula') || 'E = mc^2',
        renderHTML: (attrs) => ({ 'data-formula': attrs.formula || '' })
      }
    }
  },
  parseHTML: () => [{ tag: 'span[data-cathub-inline-math]' }],
  renderHTML: ({ HTMLAttributes }) => [
    'span',
    mergeAttributes(HTMLAttributes, { 'data-cathub-inline-math': '' }),
    `$${HTMLAttributes['data-formula'] || ''}$`
  ],
  addNodeView() {
    return ReactNodeViewRenderer(InlineMathView)
  },
  addInputRules() {
    return [
      new InputRule({
        find: /(?<!\$)\$([^$\n]{1,200})\$$/,
        handler: ({ state, range, match }) => {
          const formula = match[1]?.trim()
          if (!formula) return null
          const node = this.type.create({ formula })
          state.tr.replaceWith(range.from, range.to, node)
        }
      })
    ]
  }
})

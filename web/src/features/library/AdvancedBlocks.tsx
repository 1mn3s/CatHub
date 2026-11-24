import { lazy, Suspense, useState } from 'react'
import { Node } from '@tiptap/core'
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
import { InteractivePreview } from './InteractivePreview'

const Preview = lazy(() => import('./BlockPreview'))
const lowlight = createLowlight({ javascript, typescript, python, json, css, xml, bash })
const languages = [
  '',
  'javascript',
  'typescript',
  'python',
  'json',
  'css',
  'xml',
  'bash',
  'latex',
  'mermaid',
  'chart',
  'calculator'
]
function CodeView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const [preview, setPreview] = useState(false),
    [copied, setCopied] = useState(false)
  const language = String(node.attrs.language || '')
  const visual = ['latex', 'mermaid', 'chart', 'calculator'].includes(language)
  return (
    <NodeViewWrapper className="code-block-shell">
      <div className="code-block-controls" contentEditable={false}>
        <select
          aria-label="Linguagem do bloco"
          value={language}
          onChange={(event) => updateAttributes({ language: event.target.value })}
        >
          {!languages.includes(language) && <option value={language}>{language}</option>}
          {languages.map((value) => (
            <option key={value} value={value}>
              {value || 'Texto simples'}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard.writeText(node.textContent).then(
              () => setCopied(true),
              () => setCopied(false)
            )
          }}
        >
          {copied ? 'Copiado' : 'Copiar código'}
        </button>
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
      {visual && preview && (
        <div contentEditable={false}>
          {language === 'chart' || language === 'calculator' ? (
            <InteractivePreview
              language={language}
              source={node.textContent}
              onChange={(source) => {
                const position = getPos()
                if (position === undefined || editor.isDestroyed) return
                editor.commands.insertContentAt(
                  { from: position + 1, to: position + node.nodeSize - 1 },
                  { type: 'text', text: source },
                  { updateSelection: false }
                )
              }}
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

import { memo, useState } from 'react'
import type { ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'
import { parseBlocks } from './markdownBlocks'

const INLINE_PATTERN = /(`[^`\n]+`|\[[^\]\n]+\]\((?:https?:\/\/(?:[^\s()]|\([^\s()]*\))*|\/api\/notebooks\/[a-f0-9-]{36}\/sources\/[a-f0-9-]{36}\/chunks\/[a-f0-9-]{36}\?revision=\d+&start=\d+&end=\d+)\)|<https?:\/\/[^\s<>]+>|https?:\/\/[^\s<>]+|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*)/gi

function renderLink(href: string, label: ReactNode, key: number): ReactNode {
  return <a key={key} href={href} target="_blank" rel="noopener noreferrer">{label}</a>
}

function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = []
  let lastIndex = 0
  let key = 0

  for (const match of text.matchAll(INLINE_PATTERN)) {
    const idx = match.index ?? 0
    if (idx > lastIndex) {
      parts.push(text.slice(lastIndex, idx))
    }
    const token = match[0]
    if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code key={key++} className="ai-md-inline-code">
          {token.slice(1, -1)}
        </code>
      )
    } else if (token.startsWith('[')) {
      const separator = token.indexOf('](')
      parts.push(renderLink(token.slice(separator + 2, -1), renderInline(token.slice(1, separator)), key++))
    } else if (/^<https?:\/\//i.test(token)) {
      parts.push(renderLink(token.slice(1, -1), token.slice(1, -1), key++))
    } else if (/^https?:\/\//i.test(token)) {
      // Sentence punctuation and unmatched closing parentheses are not part of the URL.
      let href = token.replace(/[.,;:!?]+$/, '')
      while (href.endsWith(')') && (href.match(/\)/g)?.length ?? 0) > (href.match(/\(/g)?.length ?? 0)) {
        href = href.slice(0, -1)
      }
      parts.push(renderLink(href, href, key++), token.slice(href.length))
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      parts.push(<strong key={key++}>{renderInline(token.slice(2, -2))}</strong>)
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(<em key={key++}>{renderInline(token.slice(1, -1))}</em>)
    } else {
      parts.push(token)
    }
    lastIndex = idx + token.length
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex))
  }
  return parts
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    })
  }

  return (
    <div className="ai-md-code">
      <div className="ai-md-code-head">
        <span>{language || 'código'}</span>
        <button
          type="button"
          className="ai-md-copy-btn"
          aria-label="Copiar bloco de código"
          onClick={handleCopy}
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}
          {copied ? 'Copiado' : 'Copiar'}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  )
}

export const MarkdownMessage = memo(function MarkdownMessage({ content }: { content: string }) {
  const blocks = parseBlocks(content)

  if (!blocks.length) {
    return <p className="ai-md-p">{content}</p>
  }

  return (
    <div className="ai-md">
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'code':
            return <CodeBlock key={index} language={block.language} code={block.code} />
          case 'table':
            return <div key={index} className="ai-md-table-wrap" role="region" aria-label="Quadro comparativo" tabIndex={0}>
              <table className="ai-md-table"><thead><tr>{block.headers.map((header, i) => <th key={i} scope="col">{renderInline(header)}</th>)}</tr></thead>
                <tbody>{block.rows.map((row, i) => <tr key={i}>{block.headers.map((_header, j) => <td key={j}>{renderInline(row[j] || '')}</td>)}</tr>)}</tbody></table>
            </div>
          case 'heading': {
            if (block.level === 1) return <h4 key={index} className="ai-md-h1">{renderInline(block.text)}</h4>
            if (block.level === 2) return <h4 key={index} className="ai-md-h2">{renderInline(block.text)}</h4>
            return <h5 key={index} className="ai-md-h3">{renderInline(block.text)}</h5>
          }
          case 'hr':
            return <hr key={index} className="ai-md-hr" />
          case 'quote':
            return (
              <blockquote key={index} className="ai-md-quote">
                {block.lines.map((line, i) => (
                  <p key={i}>{renderInline(line)}</p>
                ))}
              </blockquote>
            )
          case 'ul':
            return (
              <ul key={index} className="ai-md-list">
                {block.items.map((item, i) => (
                  <li key={i}>{renderInline(item)}</li>
                ))}
              </ul>
            )
          case 'ol':
            return (
              <ol key={index} className="ai-md-list">
                {block.items.map((item, i) => (
                  <li key={i}>{renderInline(item)}</li>
                ))}
              </ol>
            )
          case 'paragraph':
            return (
              <p key={index} className="ai-md-p">
                {block.lines.map((line, i) => (
                  <span key={i}>
                    {renderInline(line)}
                    {i < block.lines.length - 1 && <br />}
                  </span>
                ))}
              </p>
            )
        }
      })}
    </div>
  )
})

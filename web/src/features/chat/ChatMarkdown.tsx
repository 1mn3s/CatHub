import { useState } from 'react'
import type { ReactNode } from 'react'
import { Check, Copy } from 'lucide-react'

export type MarkdownBlock =
  | { type: 'code'; language: string; code: string }
  | { type: 'math'; expression: string }
  | { type: 'heading'; level: 1 | 2 | 3 | 4; text: string }
  | { type: 'blockquote'; lines: string[] }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] }
  | { type: 'hr' }
  | { type: 'paragraph'; text: string }

export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'math'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'italic'; value: string }
  | { type: 'strike'; value: string }
  | { type: 'link'; label: string; href: string }

const LATEX_SYMBOLS: Record<string, string> = {
  '\\alpha': 'α',
  '\\beta': 'β',
  '\\gamma': 'γ',
  '\\delta': 'δ',
  '\\epsilon': 'ε',
  '\\zeta': 'ζ',
  '\\eta': 'η',
  '\\theta': 'θ',
  '\\lambda': 'λ',
  '\\mu': 'μ',
  '\\pi': 'π',
  '\\rho': 'ρ',
  '\\sigma': 'σ',
  '\\tau': 'τ',
  '\\phi': 'φ',
  '\\omega': 'ω',
  '\\Delta': 'Δ',
  '\\Gamma': 'Γ',
  '\\Lambda': 'Λ',
  '\\Omega': 'Ω',
  '\\Phi': 'Φ',
  '\\Pi': 'Π',
  '\\Sigma': 'Σ',
  '\\Theta': 'Θ',
  '\\infty': '∞',
  '\\sum': '∑',
  '\\prod': '∏',
  '\\int': '∫',
  '\\partial': '∂',
  '\\nabla': '∇',
  '\\pm': '±',
  '\\mp': '∓',
  '\\times': '×',
  '\\div': '÷',
  '\\cdot': '·',
  '\\leq': '≤',
  '\\le': '≤',
  '\\geq': '≥',
  '\\ge': '≥',
  '\\neq': '≠',
  '\\ne': '≠',
  '\\approx': '≈',
  '\\equiv': '≡',
  '\\propto': '∝',
  '\\in': '∈',
  '\\notin': '∉',
  '\\subset': '⊂',
  '\\subseteq': '⊆',
  '\\cup': '∪',
  '\\cap': '∩',
  '\\forall': '∀',
  '\\exists': '∃',
  '\\rightarrow': '→',
  '\\to': '→',
  '\\leftarrow': '←',
  '\\Rightarrow': '⇒',
  '\\Leftarrow': '⇐',
  '\\leftrightarrow': '↔',
  '\\Leftrightarrow': '⇔'
}

export function isSafeHref(raw: string): boolean {
  const trimmed = raw.trim()
  return /^https?:\/\/[^\s]+$/i.test(trimmed) || /^mailto:[^\s]+$/i.test(trimmed)
}

export function formatMathExpression(raw: string): string {
  let out = raw.trim()
  out = out.replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)')
  out = out.replace(/\\sqrt\{([^{}]+)\}/g, '√($1)')
  for (const [cmd, symbol] of Object.entries(LATEX_SYMBOLS)) {
    out = out.split(cmd).join(symbol)
  }
  return out
}

export function parseInlineTokens(text: string): InlineToken[] {
  const tokens: InlineToken[] = []
  let remaining = text

  const pattern =
    /(`[^`\n]+`)|(\\\([^\n]+?\\\))|(\$(?!\s)[^$\n]+?(?<!\s)\$)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(~{2}[^~\n]+~{2})|(\[([^\]]+)\]\(([^)\s]+)\))/

  while (remaining.length > 0) {
    const match = pattern.exec(remaining)
    if (!match || match.index === undefined) {
      tokens.push({ type: 'text', value: remaining })
      break
    }
    if (match.index > 0) {
      tokens.push({ type: 'text', value: remaining.slice(0, match.index) })
    }
    const full = match[0]
    if (match[1]) {
      tokens.push({ type: 'code', value: full.slice(1, -1) })
    } else if (match[2]) {
      tokens.push({ type: 'math', value: full.slice(2, -2).trim() })
    } else if (match[3]) {
      tokens.push({ type: 'math', value: full.slice(1, -1).trim() })
    } else if (match[4]) {
      tokens.push({ type: 'bold', value: full.slice(2, -2) })
    } else if (match[5]) {
      tokens.push({ type: 'italic', value: full.slice(1, -1) })
    } else if (match[6]) {
      tokens.push({ type: 'strike', value: full.slice(2, -2) })
    } else if (match[7]) {
      const label = match[8] || ''
      const href = match[9] || ''
      if (isSafeHref(href)) {
        tokens.push({ type: 'link', label, href: href.trim() })
      } else {
        tokens.push({ type: 'text', value: full })
      }
    }
    remaining = remaining.slice(match.index + full.length)
  }
  return tokens
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes('|')) return false
  const cells = trimmed
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())
  return cells.length >= 2 && cells.every((c) => /^:?-{3,}:?$/.test(c))
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim())
}

export function parseMarkdownBlocks(input: string): MarkdownBlock[] {
  const normalized = input.replace(/\r\n/g, '\n')
  const lines = normalized.split('\n')
  const blocks: MarkdownBlock[] = []
  let i = 0

  while (i < lines.length) {
    const line = lines[i]
    const trimmed = line.trim()

    if (!trimmed) {
      i++
      continue
    }

    // Fenced code block ```lang
    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim() || 'texto'
      const codeLines: string[] = []
      i++
      while (i < lines.length && !lines[i].trim().startsWith('```')) {
        codeLines.push(lines[i])
        i++
      }
      if (i < lines.length) i++
      blocks.push({ type: 'code', language, code: codeLines.join('\n') })
      continue
    }

    // Display math block $$...$$ or \[...\]
    if (trimmed.startsWith('$$') || trimmed.startsWith('\\[')) {
      const openMarker = trimmed.startsWith('$$') ? '$$' : '\\['
      const closeMarker = openMarker === '$$' ? '$$' : '\\]'
      const afterOpen = trimmed.slice(2).trim()
      if (afterOpen.endsWith(closeMarker) && afterOpen.length >= closeMarker.length) {
        const singleExpr = afterOpen.slice(0, -closeMarker.length).trim()
        blocks.push({ type: 'math', expression: singleExpr })
        i++
        continue
      }
      const mathLines: string[] = []
      if (afterOpen) mathLines.push(afterOpen)
      i++
      while (i < lines.length) {
        const current = lines[i]
        const currentTrimmed = current.trim()
        if (currentTrimmed.endsWith(closeMarker)) {
          const beforeClose = currentTrimmed.slice(0, -closeMarker.length).trim()
          if (beforeClose) mathLines.push(beforeClose)
          i++
          break
        }
        mathLines.push(current)
        i++
      }
      blocks.push({ type: 'math', expression: mathLines.join('\n').trim() })
      continue
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' })
      i++
      continue
    }

    // Headings # to ####
    const headingMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed)
    if (headingMatch) {
      const level = Math.min(4, headingMatch[1].length) as 1 | 2 | 3 | 4
      blocks.push({ type: 'heading', level, text: headingMatch[2].trim() })
      i++
      continue
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableCells(line)
      i += 2
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(splitTableCells(lines[i]))
        i++
      }
      blocks.push({ type: 'table', headers, rows })
      continue
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''))
        i++
      }
      blocks.push({ type: 'blockquote', lines: quoteLines })
      continue
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''))
        i++
      }
      blocks.push({ type: 'ul', items })
      continue
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''))
        i++
      }
      blocks.push({ type: 'ol', items })
      continue
    }

    // Paragraph
    const paraLines: string[] = [line]
    i++
    while (i < lines.length) {
      const next = lines[i]
      const nextTrimmed = next.trim()
      if (
        !nextTrimmed ||
        nextTrimmed.startsWith('```') ||
        nextTrimmed.startsWith('$$') ||
        nextTrimmed.startsWith('\\[') ||
        /^(#{1,4})\s+/.test(nextTrimmed) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(nextTrimmed) ||
        nextTrimmed.startsWith('>') ||
        /^[-*+]\s+/.test(nextTrimmed) ||
        /^\d+\.\s+/.test(nextTrimmed) ||
        (next.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        break
      }
      paraLines.push(next)
      i++
    }
    blocks.push({ type: 'paragraph', text: paraLines.join('\n') })
  }

  return blocks
}

function renderMathNodes(expression: string): ReactNode {
  const formatted = formatMathExpression(expression)
  const parts: ReactNode[] = []
  let idx = 0
  const regex = /(\^\{([^{}]+)\}|\^([a-zA-Z0-9+-])|_\{([^{}]+)\}|_([a-zA-Z0-9+-]))/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = regex.exec(formatted)) !== null) {
    if (match.index > lastIndex) {
      parts.push(formatted.slice(lastIndex, match.index))
    }
    const supContent = match[2] ?? match[3]
    const subContent = match[4] ?? match[5]
    if (supContent !== undefined) {
      parts.push(<sup key={`sup-${idx++}`}>{supContent}</sup>)
    } else if (subContent !== undefined) {
      parts.push(<sub key={`sub-${idx++}`}>{subContent}</sub>)
    }
    lastIndex = match.index + match[0].length
  }
  if (lastIndex < formatted.length) {
    parts.push(formatted.slice(lastIndex))
  }
  return parts
}

function renderInline(text: string): ReactNode[] {
  const tokens = parseInlineTokens(text)
  return tokens.map((token, idx) => {
    switch (token.type) {
      case 'code':
        return (
          <code key={idx} className="chat-inline-code">
            {token.value}
          </code>
        )
      case 'math':
        return (
          <span
            key={idx}
            className="chat-math-inline"
            role="math"
            aria-label={`Fórmula: ${token.value}`}
            data-raw-math={token.value}
          >
            {renderMathNodes(token.value)}
          </span>
        )
      case 'bold':
        return <strong key={idx}>{token.value}</strong>
      case 'italic':
        return <em key={idx}>{token.value}</em>
      case 'strike':
        return <del key={idx}>{token.value}</del>
      case 'link':
        return (
          <a key={idx} href={token.href} target="_blank" rel="noopener noreferrer nofollow">
            {token.label}
          </a>
        )
      default:
        return <span key={idx}>{token.value}</span>
    }
  })
}

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false)

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {}
  }

  return (
    <div className="chat-code-block">
      <div className="chat-code-header">
        <span className="chat-code-lang">{language}</span>
        <button
          type="button"
          className="chat-code-copy"
          onClick={() => void handleCopy()}
          aria-label="Copiar código"
        >
          {copied ? <Check size={13} aria-hidden="true" focusable="false" /> : <Copy size={13} aria-hidden="true" focusable="false" />}
          <span>{copied ? 'Copiado' : 'Copiar'}</span>
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  )
}

export function ChatMarkdown({ content }: { content: string }) {
  const blocks = parseMarkdownBlocks(content)

  return (
    <div className="chat-markdown">
      {blocks.map((block, index) => {
        switch (block.type) {
          case 'code':
            return <CodeBlock key={index} language={block.language} code={block.code} />
          case 'math':
            return (
              <div
                key={index}
                className="chat-math-block"
                role="math"
                aria-label={`Expressão matemática: ${block.expression}`}
                data-raw-math={block.expression}
              >
                {renderMathNodes(block.expression)}
              </div>
            )
          case 'heading': {
            const Tag = `h${block.level}` as 'h1' | 'h2' | 'h3' | 'h4'
            return <Tag key={index}>{renderInline(block.text)}</Tag>
          }
          case 'blockquote':
            return (
              <blockquote key={index}>
                {block.lines.map((line, i) => (
                  <p key={i}>{renderInline(line)}</p>
                ))}
              </blockquote>
            )
          case 'ul':
            return (
              <ul key={index}>
                {block.items.map((item, i) => (
                  <li key={i}>{renderInline(item)}</li>
                ))}
              </ul>
            )
          case 'ol':
            return (
              <ol key={index}>
                {block.items.map((item, i) => (
                  <li key={i}>{renderInline(item)}</li>
                ))}
              </ol>
            )
          case 'table':
            return (
              <div key={index} className="chat-table-wrap">
                <table>
                  <thead>
                    <tr>
                      {block.headers.map((header, i) => (
                        <th key={i}>{renderInline(header)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rIdx) => (
                      <tr key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <td key={cIdx}>{renderInline(cell)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          case 'hr':
            return <hr key={index} />
          case 'paragraph':
            return <p key={index}>{renderInline(block.text)}</p>
        }
      })}
    </div>
  )
}

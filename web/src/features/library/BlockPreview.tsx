import { useEffect, useId, useState } from 'react'
import 'katex/dist/katex.min.css'

export default function BlockPreview({ language, source }: { language: string; source: string }) {
  const [html, setHtml] = useState(''),
    [error, setError] = useState('')
  const id = useId().replace(/[^a-z0-9]/gi, '')
  useEffect(() => {
    let cancelled = false
    setHtml('')
    setError('')
    void (async () => {
      if (source.length > 16000) throw Error('Prévia limitada a 16 mil caracteres.')
      if (language === 'mermaid') {
        // Document directives may not override security or trigger external assets.
        if (
          /%%\{|^\s*---|https?:|data:|javascript:|click\s|<|>/im.test(
            source.replace(/-->|==>|->>|-->>/g, '')
          )
        )
          throw Error('Use diagramas sem diretivas, HTML, links ou recursos externos.')
        const { default: mermaid } = await import('mermaid')
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          htmlLabels: false,
          maxTextSize: 16000,
          maxEdges: 300,
          theme: 'neutral',
          flowchart: { htmlLabels: false }
        })
        const { svg } = await mermaid.render(`cathub${id}`, source)
        const { default: purify } = await import('dompurify')
        const safe = purify.sanitize(svg, {
          USE_PROFILES: { svg: true, svgFilters: true },
          FORBID_TAGS: ['foreignObject', 'a', 'image', 'script'],
          FORBID_ATTR: ['href', 'xlink:href']
        })
        if (!cancelled) setHtml(safe)
      } else if (language === 'latex') {
        const { default: katex } = await import('katex')
        const result = katex.renderToString(source, {
          displayMode: true,
          throwOnError: true,
          trust: false,
          strict: 'error',
          maxExpand: 500,
          maxSize: 20
        })
        if (!cancelled) setHtml(result)
      }
    })().catch((e) => {
      if (!cancelled) setError(e instanceof Error ? e.message : 'Prévia inválida')
    })
    return () => {
      cancelled = true
    }
  }, [language, source, id])
  return error ? (
    <p role="alert">{error}</p>
  ) : html ? (
    <div
      className="block-preview"
      aria-label={`Prévia ${language}`}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  ) : (
    <p role="status">Preparando prévia…</p>
  )
}

import { useEffect, useId, useRef, useState } from 'react'

let mermaidReady = false
let katexCssLoaded = false

export default function BlockPreview({ language, source }: { language: string; source: string }) {
  const [html, setHtml] = useState(''),
    [error, setError] = useState('')
  const [debounced, setDebounced] = useState(source)
  const firstRender = useRef(true)
  const id = useId().replace(/[^a-z0-9]/gi, '')

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false
      setDebounced(source)
      return
    }
    const timer = window.setTimeout(() => setDebounced(source), 250)
    return () => window.clearTimeout(timer)
  }, [source])

  useEffect(() => {
    let cancelled = false
    setError('')
    void (async () => {
      if (debounced.length > 16000) throw Error('Prévia limitada a 16 mil caracteres.')
      if (language === 'mermaid') {
        // Document directives may not override security or trigger external assets.
        if (
          /%%\{|^\s*---|https?:|data:|javascript:|click\s|<\/?[a-z][^>]*>/im.test(
            debounced.replace(/-->|==>|->>|-->>/g, '')
          )
        )
          throw Error('Use diagramas sem diretivas, HTML, links ou recursos externos.')
        const [{ default: mermaid }, { default: purify }] = await Promise.all([
          import('mermaid'),
          import('dompurify')
        ])
        if (!mermaidReady) {
          mermaid.initialize({
            startOnLoad: false,
            suppressErrorRendering: true,
            securityLevel: 'strict',
            htmlLabels: false,
            maxTextSize: 16000,
            maxEdges: 300,
            theme: 'neutral',
            flowchart: { htmlLabels: false }
          })
          mermaidReady = true
        }
        const { svg } = await mermaid.render(`cathub${id}`, debounced)
        const safe = purify.sanitize(svg, {
          USE_PROFILES: { svg: true, svgFilters: true },
          FORBID_TAGS: ['foreignObject', 'a', 'image', 'script'],
          FORBID_ATTR: ['href', 'xlink:href']
        })
        if (!cancelled) setHtml(safe)
      } else if (language === 'latex') {
        const [{ default: katex }] = await Promise.all([
          import('katex'),
          katexCssLoaded
            ? Promise.resolve()
            : import('katex/dist/katex.min.css').then(() => {
                katexCssLoaded = true
              })
        ])
        const result = katex.renderToString(debounced, {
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
  }, [language, debounced, id])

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

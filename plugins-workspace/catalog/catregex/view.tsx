import { useMemo, useState } from 'react'
import { FilePlus2, Regex } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { evaluateRegex, explainRegexTokens } from './service'

export default function CatRegexView({ config, host }: PluginViewProps) {
  const [pattern, setPattern] = useState('(?<user>[a-zA-Z0-9._%+-]+)@(?<domain>[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,})')
  const [flags, setFlags] = useState(String(config.defaultFlags || 'gm'))
  const [sample, setSample] = useState('Contato: equipe@cathub.local\nSuporte: dev.ops@exemplo.org\nInválido: sem-arroba')
  const [replacement, setReplacement] = useState('$<user> [at] $<domain>')

  const evalRes = useMemo(() => evaluateRegex(pattern, flags, sample, replacement), [pattern, flags, sample, replacement])
  const explanations = useMemo(() => explainRegexTokens(pattern), [pattern])

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><Regex size={16} /> Expressão Regular</h3>
          <button
            type="button"
            className="hub-btn sm"
            onClick={() =>
              void host.createNote(
                'Regex Salva (CatRegex)',
                `# Expressão Regular\n\n- **Padrão:** \`/${pattern}/${flags}\`\n- **Correspondências:** ${evalRes.matches.length}\n\n## Explicação\n${explanations.map((e) => `- \`${e.token}\`: ${e.meaning}`).join('\n')}`
              )
            }
          >
            <FilePlus2 size={14} /> Nota
          </button>
        </div>
        <div className="fin-filters">
          <input type="text" className="fin-input eco-mono" style={{ flex: '1 1 320px' }} value={pattern} onChange={(e) => setPattern(e.target.value)} />
          <input type="text" className="fin-input eco-mono" style={{ width: 90 }} value={flags} onChange={(e) => setFlags(e.target.value)} placeholder="gm" />
          <span className="hub-badge ok">{evalRes.matches.length} matches</span>
        </div>
        {evalRes.error && <div className="hub-alert">{evalRes.error}</div>}
        <div className="eco-split">
          <label className="hub-field">
            <span>Texto de teste</span>
            <textarea rows={6} className="eco-mono" value={sample} onChange={(e) => setSample(e.target.value)} />
          </label>
          <div className="eco-stack">
            <label className="hub-field">
              <span>Substituição (Replace)</span>
              <input type="text" className="eco-mono" value={replacement} onChange={(e) => setReplacement(e.target.value)} />
            </label>
            <pre className="eco-pre">{evalRes.replaced}</pre>
          </div>
        </div>
      </section>

      <div className="eco-split">
        <section className="hub-card eco-stack">
          <h3>Correspondências e Grupos</h3>
          <div className="eco-table-wrap">
            <table className="eco-table">
              <thead><tr><th>#</th><th>Índice</th><th>Match</th><th>Grupos</th></tr></thead>
              <tbody>
                {evalRes.matches.map((m, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td>{m.index}</td>
                    <td className="eco-mono">{m.match}</td>
                    <td className="eco-mono">{Object.keys(m.namedGroups).length ? JSON.stringify(m.namedGroups) : m.groups.join(', ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="hub-card eco-stack">
          <h3>Explicador de Tokens</h3>
          {explanations.map((e) => (
            <div key={e.token} style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
              <span className="hub-badge accent eco-mono">{e.token}</span>
              <span style={{ fontSize: '0.86rem' }}>{e.meaning}</span>
            </div>
          ))}
        </section>
      </div>
    </div>
  )
}

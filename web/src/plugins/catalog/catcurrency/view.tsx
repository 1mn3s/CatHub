import { useState } from 'react'
import { Coins, FilePlus2, RefreshCw } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { COMMON_CURRENCIES, convertCurrency, parseFrankfurterLatest } from './service'
import type { CurrencyRatesSnapshot } from './service'

const CACHE_KEY = 'cathub.plugin.catcurrency.v1'

export default function CatCurrencyView({ config, host }: PluginViewProps) {
  const [base, setBase] = useState(String(config.baseCurrency || 'BRL'))
  const [target, setTarget] = useState(base === 'USD' ? 'BRL' : 'USD')
  const [amount, setAmount] = useState(100)
  const [snapshot, setSnapshot] = useState<CurrencyRatesSnapshot | null>(() => {
    try {
      const raw = localStorage.getItem(CACHE_KEY)
      return raw ? (JSON.parse(raw) as CurrencyRatesSnapshot) : null
    } catch {
      return null
    }
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const fetchRates = async (nextBase = base) => {
    setLoading(true)
    setError('')
    try {
      const res = await host.proxyFetch({
        url: `https://api.frankfurter.dev/v1/latest?base=${encodeURIComponent(nextBase)}`
      })
      if (!res.ok) throw new Error(`Frankfurter HTTP ${res.status}`)
      const parsed = parseFrankfurterLatest(res.body)
      setSnapshot(parsed)
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(parsed))
      } catch {}
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao atualizar cotações Frankfurter.')
    } finally {
      setLoading(false)
    }
  }

  let converted: number | null = null
  if (snapshot) {
    try {
      converted = convertCurrency(amount, base, target, snapshot)
    } catch {}
  }

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><Coins size={16} /> Câmbio Internacional (Frankfurter · BCE)</h3>
          <div className="hub-actions">
            {snapshot && <span className="hub-badge">Ref.: {snapshot.date}</span>}
            <button type="button" className="hub-btn primary sm" disabled={loading} onClick={() => void fetchRates()}>
              <RefreshCw size={14} /> {loading ? 'Atualizando…' : 'Atualizar Taxas'}
            </button>
          </div>
        </div>
        <div className="fin-filters">
          <input type="number" className="fin-input" style={{ width: 140 }} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
          <select className="fin-select" value={base} onChange={(e) => setBase(e.target.value)}>
            {COMMON_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <span>→</span>
          <select className="fin-select" value={target} onChange={(e) => setTarget(e.target.value)}>
            {COMMON_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        {error && <div className="hub-alert">{error}</div>}
        {converted !== null && (
          <div className="hub-kpi" style={{ background: 'var(--surface2)' }}>
            <div className="hub-kpi-label">Conversão ({snapshot?.date})</div>
            <div className="hub-kpi-value">
              {amount.toLocaleString('pt-BR')} {base} = {converted.toLocaleString('pt-BR', { maximumFractionDigits: 4 })} {target}
            </div>
          </div>
        )}
      </section>

      {snapshot && (
        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3>Tabela de Taxas (Base {snapshot.base})</h3>
            <button
              type="button"
              className="hub-btn sm"
              onClick={() =>
                void host.createNote(
                  `Câmbio ${snapshot.base} (${snapshot.date})`,
                  `# Taxas de Câmbio — Base ${snapshot.base} (${snapshot.date})\n\n| Moeda | Taxa |\n|---|---|\n${Object.entries(snapshot.rates).map(([k, v]) => `| ${k} | ${v} |`).join('\n')}`
                )
              }
            >
              <FilePlus2 size={14} /> Nota
            </button>
          </div>
          <div className="eco-table-wrap">
            <table className="eco-table">
              <thead><tr><th>Moeda</th><th>1 {snapshot.base} =</th><th>{amount} {snapshot.base} =</th></tr></thead>
              <tbody>
                {Object.entries(snapshot.rates).map(([cur, rate]) => (
                  <tr key={cur}>
                    <td><strong>{cur}</strong></td>
                    <td className="eco-mono">{rate}</td>
                    <td className="eco-mono">{(amount * rate).toFixed(4)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  )
}

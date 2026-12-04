import { useState } from 'react'
import { ArrowLeftRight, FilePlus2 } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { UNIT_DOMAINS, convertUnitValue } from './service'

export default function CatConverterView({ config, host }: PluginViewProps) {
  const [domainKey, setDomainKey] = useState('length')
  const domain = UNIT_DOMAINS[domainKey]
  const [fromUnit, setFromUnit] = useState('km')
  const [toUnit, setToUnit] = useState('mi')
  const [amount, setAmount] = useState(10)

  const decimals = Math.max(0, Math.min(10, Number(config.decimals ?? 6)))
  const safeFrom = domain.units.some((u) => u.id === fromUnit) ? fromUnit : domain.units[0].id
  const safeTo = domain.units.some((u) => u.id === toUnit) ? toUnit : (domain.units[1]?.id ?? domain.units[0].id)
  const result = convertUnitValue(domainKey, safeFrom, safeTo, amount)

  const fmt = (n: number) => Number(n.toFixed(decimals)).toString()

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="fin-filters">
          <select
            className="fin-select"
            value={domainKey}
            onChange={(e) => {
              const next = e.target.value
              setDomainKey(next)
              setFromUnit(UNIT_DOMAINS[next].units[0].id)
              setToUnit(UNIT_DOMAINS[next].units[1]?.id ?? UNIT_DOMAINS[next].units[0].id)
            }}
          >
            {Object.entries(UNIT_DOMAINS).map(([k, d]) => (
              <option key={k} value={k}>{d.label}</option>
            ))}
          </select>
          <input type="number" className="fin-input" style={{ width: 140 }} value={amount} onChange={(e) => setAmount(Number(e.target.value))} />
          <select className="fin-select" value={safeFrom} onChange={(e) => setFromUnit(e.target.value)}>
            {domain.units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
          </select>
          <button type="button" className="hub-btn sm" onClick={() => { setFromUnit(safeTo); setToUnit(safeFrom) }}>
            <ArrowLeftRight size={14} />
          </button>
          <select className="fin-select" value={safeTo} onChange={(e) => setToUnit(e.target.value)}>
            {domain.units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
          </select>
        </div>

        <div className="hub-kpi" style={{ background: 'var(--surface2)' }}>
          <div className="hub-kpi-label">Resultado ({domain.label})</div>
          <div className="hub-kpi-value">
            {amount} {safeFrom} = {fmt(result)} {safeTo}
          </div>
        </div>

        <div className="hub-card-head">
          <h3>Tabela Completa em {domain.label}</h3>
          <button
            type="button"
            className="hub-btn sm"
            onClick={() =>
              void host.createNote(
                `Conversão: ${amount} ${safeFrom}`,
                `# Conversão de ${domain.label} (${amount} ${safeFrom})\n\n| Unidade | Valor |\n|---|---|\n${domain.units.map((u) => `| ${u.label} | ${fmt(convertUnitValue(domainKey, safeFrom, u.id, amount))} |`).join('\n')}`
              )
            }
          >
            <FilePlus2 size={14} /> Exportar Tabela para Nota
          </button>
        </div>
        <div className="eco-table-wrap">
          <table className="eco-table">
            <thead><tr><th>Unidade</th><th>Valor Convertido</th></tr></thead>
            <tbody>
              {domain.units.map((u) => (
                <tr key={u.id}>
                  <td>{u.label}</td>
                  <td className="eco-mono">{fmt(convertUnitValue(domainKey, safeFrom, u.id, amount))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

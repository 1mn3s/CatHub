import { useMemo, useState } from 'react'
import { FilePlus2, FlaskConical, Layers } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { ELEMENTS_118, calculateMolarMass } from './service'
import type { ChemicalElement } from './service'

export default function CatChemistryView({ host }: PluginViewProps) {
  const [selected, setSelected] = useState<ChemicalElement>(ELEMENTS_118[5]) // Carbon
  const [search, setSearch] = useState('')
  const [formula, setFormula] = useState('C6H12O6')

  const molar = useMemo(() => {
    try {
      return { data: calculateMolarMass(formula), error: '' }
    } catch (err) {
      return { data: null, error: err instanceof Error ? err.message : 'Fórmula inválida' }
    }
  }, [formula])

  const q = search.trim().toLowerCase()

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><FlaskConical size={16} /> Tabela Periódica Interativa (118 Elementos · IUPAC)</h3>
          <input
            type="search"
            className="fin-input"
            placeholder="Filtrar símbolo, nome ou categoria…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="eco-periodic-grid">
          {ELEMENTS_118.map((el) => {
            const match =
              !q ||
              el.symbol.toLowerCase().includes(q) ||
              el.name.toLowerCase().includes(q) ||
              el.category.toLowerCase().includes(q) ||
              String(el.z) === q
            return (
              <button
                key={el.z}
                type="button"
                className={`eco-el-cell ${selected.z === el.z ? 'active' : ''}`}
                style={{
                  gridColumn: el.group,
                  gridRow: el.period,
                  opacity: match ? 1 : 0.22
                }}
                onClick={() => setSelected(el)}
              >
                <span style={{ fontSize: 9, color: 'var(--muted)' }}>{el.z}</span>
                <strong style={{ fontSize: 13 }}>{el.symbol}</strong>
                <span style={{ fontSize: 8.5, color: 'var(--muted)' }}>{el.mass.toFixed(1)}</span>
              </button>
            )
          })}
        </div>
      </section>

      <div className="eco-split">
        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3>
              {selected.z} · {selected.name} ({selected.symbol})
            </h3>
            <div className="hub-actions">
              <button
                type="button"
                className="hub-btn sm"
                onClick={() =>
                  void host.createFlashcard(
                    `Elemento químico: ${selected.symbol} (Z=${selected.z})`,
                    `${selected.name} · Massa atômica: ${selected.mass} u · ${selected.category}`,
                    'Química'
                  )
                }
              >
                <Layers size={13} /> Flashcard
              </button>
              <button
                type="button"
                className="hub-btn sm"
                onClick={() =>
                  void host.createNote(
                    `Elemento: ${selected.name} (${selected.symbol})`,
                    `# ${selected.name} (${selected.symbol})\n\n- **Número atômico (Z):** ${selected.z}\n- **Massa atômica:** ${selected.mass} u\n- **Categoria:** ${selected.category}\n- **Grupo / Período:** ${selected.group} / ${selected.period <= 7 ? selected.period : selected.period === 9 ? '6 (Lantanídeo)' : '7 (Actinídeo)'}\n`
                  )
                }
              >
                <FilePlus2 size={13} /> Nota
              </button>
            </div>
          </div>
          <div className="hub-actions">
            <span className="hub-badge accent">{selected.category}</span>
            <span className="hub-badge">Massa: {selected.mass} u</span>
            <span className="hub-badge">Grupo {selected.group}</span>
          </div>
        </section>

        <section className="hub-card eco-stack">
          <h3>Calculadora de Massa Molar</h3>
          <input
            type="text"
            className="fin-input eco-mono"
            value={formula}
            onChange={(e) => setFormula(e.target.value)}
            placeholder="Ex.: H2SO4, Ca(OH)2, C6H12O6"
          />
          {molar.error && <div className="hub-alert">{molar.error}</div>}
          {molar.data && (
            <>
              <div className="hub-badge ok" style={{ alignSelf: 'flex-start', fontSize: '0.95rem' }}>
                M({molar.data.formula}) = {molar.data.totalMass.toFixed(4)} g/mol
              </div>
              <div className="eco-table-wrap">
                <table className="eco-table">
                  <thead><tr><th>Elemento</th><th>Átomos</th><th>Subtotal (g/mol)</th><th>% Massa</th></tr></thead>
                  <tbody>
                    {molar.data.composition.map((c) => (
                      <tr key={c.symbol}>
                        <td>{c.name} ({c.symbol})</td>
                        <td>{c.count}</td>
                        <td>{c.subtotal.toFixed(3)}</td>
                        <td>{c.percent.toFixed(2)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}

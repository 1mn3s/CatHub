import { useEffect, useState } from 'react'
import { FilePlus2, Plus, Shield, Trash2 } from 'lucide-react'
import type { PluginViewProps } from '../../sdk/types'
import { CYBER_OPERATIONS, runCyberRecipe } from './service'
import type { CyberOpId } from './service'

export default function CatCyberView({ host }: PluginViewProps) {
  const [input, setInput] = useState('CatHub Security & Cryptography Lab')
  const [recipe, setRecipe] = useState<CyberOpId[]>(['to_base64'])
  const [nextOp, setNextOp] = useState<CyberOpId>('sha256')
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void runCyberRecipe(input, recipe)
      .then((res) => {
        if (!active) return
        setOutput(res)
        setError('')
      })
      .catch((err) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Erro na receita.')
      })
    return () => {
      active = false
    }
  }, [input, recipe])

  return (
    <div className="eco-stack">
      <section className="hub-card eco-stack">
        <div className="hub-card-head">
          <h3><Shield size={16} /> Receita (Pipeline CyberChef Offline)</h3>
          <div className="hub-actions">
            <select className="fin-select" value={nextOp} onChange={(e) => setNextOp(e.target.value as CyberOpId)}>
              {CYBER_OPERATIONS.map((op) => (
                <option key={op.id} value={op.id}>{op.label}</option>
              ))}
            </select>
            <button type="button" className="hub-btn primary sm" onClick={() => setRecipe((r) => [...r, nextOp])}>
              <Plus size={14} /> Adicionar Etapa
            </button>
            <button type="button" className="hub-btn sm danger-ghost" onClick={() => setRecipe([])}>
              <Trash2 size={14} /> Limpar
            </button>
          </div>
        </div>
        <div className="hub-actions">
          {recipe.length === 0 ? (
            <span className="plugin-desc">Nenhuma operação na receita (saída = entrada).</span>
          ) : (
            recipe.map((op, i) => (
              <span key={`${op}-${i}`} className="hub-badge accent">
                {i + 1}. {CYBER_OPERATIONS.find((x) => x.id === op)?.label ?? op}
                <button
                  type="button"
                  style={{ border: 0, background: 'transparent', color: 'inherit', cursor: 'pointer', padding: 0, marginLeft: 4 }}
                  onClick={() => setRecipe((r) => r.filter((_, idx) => idx !== i))}
                >
                  ×
                </button>
              </span>
            ))
          )}
        </div>
        {error && <div className="hub-alert">{error}</div>}
      </section>

      <div className="eco-split">
        <section className="hub-card">
          <label className="hub-field">
            <span>Entrada (Input)</span>
            <textarea rows={9} className="eco-mono" value={input} onChange={(e) => setInput(e.target.value)} />
          </label>
        </section>
        <section className="hub-card eco-stack">
          <div className="hub-card-head">
            <h3>Saída (Output)</h3>
            <button
              type="button"
              className="hub-btn sm"
              onClick={() =>
                void host.createNote(
                  'Receita CatCyber',
                  `# Receita CatCyber\n\nEtapas: ${recipe.join(' → ')}\n\n\`\`\`\n${output}\n\`\`\``
                )
              }
            >
              <FilePlus2 size={14} /> Nota
            </button>
          </div>
          <pre className="eco-pre" style={{ minHeight: 190 }}>{output}</pre>
        </section>
      </div>
    </div>
  )
}

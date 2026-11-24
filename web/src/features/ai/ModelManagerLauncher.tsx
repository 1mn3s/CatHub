import { useState } from 'react'
import { useAI } from './AIContext'
import { AsyncFeature } from '../../components/AsyncFeature'

const load = () => import('./ModelManager').then((module) => ({ default: module.ModelManager }))
export function ModelManagerLauncher() {
  const [open, setOpen] = useState(false)
  const ai = useAI()
  return (
    <>
      <button type="button" className="btn secondary" onClick={() => setOpen(true)}>
        IA · Modelos
      </button>
      <button type="button" className="btn secondary" onClick={() => ai.setOpen(true)}>
        Abrir assistente opcional
      </button>
      {open && (
        <AsyncFeature
          loader={load}
          label="Gerenciador de modelos"
          exitLabel="Fechar gerenciador"
          onExit={() => setOpen(false)}
        >
          {(Manager) => <Manager onClose={() => setOpen(false)} />}
        </AsyncFeature>
      )}
    </>
  )
}

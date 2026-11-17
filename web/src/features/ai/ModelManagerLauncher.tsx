import { useState } from 'react'
import { AsyncFeature } from '../../components/AsyncFeature'

const load = () => import('./ModelManager').then((module) => ({ default: module.ModelManager }))
export function ModelManagerLauncher() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="btn secondary" onClick={() => setOpen(true)}>
        IA · Modelos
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

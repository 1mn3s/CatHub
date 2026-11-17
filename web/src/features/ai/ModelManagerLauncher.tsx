import { useState } from 'react'
import { AsyncFeature } from '../../components/AsyncFeature'

const load = () => import('./ModelManager').then((module) => ({ default: module.ModelManager }))
export function ModelManagerLauncher({ scope = 'study', onChanged }: { scope?: 'study' | 'chat'; onChanged?: () => Promise<unknown> }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="btn secondary" onClick={() => setOpen(true)}>
        {scope === 'chat' ? 'Cat Chat · Modelos' : 'IA · Modelos'}
      </button>
      {open && (
        <AsyncFeature
          loader={load}
          label="Gerenciador de modelos"
          exitLabel="Fechar gerenciador"
          onExit={() => setOpen(false)}
        >
          {(Manager) => <Manager scope={scope} onChanged={onChanged} onClose={() => setOpen(false)} />}
        </AsyncFeature>
      )}
    </>
  )
}

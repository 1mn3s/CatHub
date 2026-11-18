import { useState } from 'react'
import { AsyncFeature } from '../../components/AsyncFeature'
import type { ModelManagerProps } from './ModelManager'

const load = () => import('./ModelManager').then((module) => ({ default: module.ModelManager }))
export function ModelManagerLauncher({ scope = 'study', onChanged, runtimeController, settingsController }: Omit<ModelManagerProps, 'onClose'>) {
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
          {(Manager) => <Manager scope={scope} onChanged={onChanged} runtimeController={runtimeController}
            settingsController={settingsController} onClose={() => setOpen(false)} />}
        </AsyncFeature>
      )}
    </>
  )
}

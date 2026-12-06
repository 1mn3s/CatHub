import type { ReactNode } from 'react'
import { usePlugins } from './PluginsContext'

export function OptionalStudies({ children }: { children: ReactNode }) {
  const { loading, isEnabled, openPluginsSettings } = usePlugins()
  if (loading) return <p role="status">Verificando módulo de Estudos…</p>
  if (!isEnabled('studies')) return <main className="gallery-main">
    <h1>Estudos é um módulo opcional incluído</h1>
    <p>Estudos já acompanha o aplicativo. Ative o módulo na central de plugins para acessar o painel, o planejamento e os flashcards — não é preciso baixar nada e seus dados continuam guardados.</p>
    <button type="button" className="btn primary" onClick={openPluginsSettings}>Abrir central de plugins</button>
    <p><a href="#/gallery">Voltar para a Galeria</a></p>
  </main>
  return children
}

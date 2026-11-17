import { Component, lazy, Suspense, useMemo, useState } from 'react'
import type { ComponentType, LazyExoticComponent, ReactNode } from 'react'
import { LoadingState } from './LoadingState'

type BoundaryProps = {
  children: ReactNode
  label: string
  retry: () => void
  onExit?: () => void
  exitLabel: string
}
class FeatureBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (!this.state.failed) return this.props.children
    return (
      <section className="feature-error" role="alert">
        <h2>Não foi possível abrir {this.props.label}</h2>
        <p>
          Confira a conexão e tente novamente. Nenhum dado foi apagado. Se o aplicativo foi
          atualizado, pode ser necessário recarregar a página depois de salvar suas alterações.
        </p>
        <div>
          <button type="button" className="btn secondary" onClick={this.props.retry}>
            Tentar abrir novamente
          </button>
          {this.props.onExit && (
            <button type="button" className="btn secondary" onClick={this.props.onExit}>
              {this.props.exitLabel}
            </button>
          )}
        </div>
      </section>
    )
  }
}

/** Recreate React.lazy after a failure instead of reusing its rejected promise. */
export function AsyncFeature<P extends object>({
  loader,
  label,
  children,
  onExit,
  exitLabel = 'Voltar à Biblioteca'
}: {
  loader: () => Promise<{ default: ComponentType<P> }>
  label: string
  children: (component: LazyExoticComponent<ComponentType<P>>) => ReactNode
  onExit?: () => void
  exitLabel?: string
}) {
  const [attempt, setAttempt] = useState(0)
  const Loaded = useMemo(() => lazy(loader), [loader, attempt])
  return (
    <FeatureBoundary
      key={attempt}
      label={label}
      retry={() => setAttempt((value) => value + 1)}
      onExit={onExit}
      exitLabel={exitLabel}
    >
      <Suspense fallback={<LoadingState label={`Abrindo ${label}…`} />}>
        {children(Loaded)}
      </Suspense>
    </FeatureBoundary>
  )
}

import { lazy, Suspense, useCallback } from 'react'
import { usePlugins } from '../plugins/PluginsContext'

const BackgroundChessDock = lazy(() =>
  import('./BackgroundChessDock').then((m) => ({ default: m.BackgroundChessDock }))
)

export function BackgroundChessHost() {
  const { plugins, activePluginId, openPlugin, updatePluginConfig } = usePlugins()
  const catchess = plugins.find((p) => p.id === 'catchess')
  const catchessActive = Boolean(catchess)

  const handleSave = useCallback(
    (patch: Record<string, unknown>) => {
      if (!catchessActive) return
      void updatePluginConfig('catchess', patch).catch(() => {})
    },
    [catchessActive, updatePluginConfig]
  )

  const handleCloseDock = useCallback(() => {
    if (!catchessActive) return
    void updatePluginConfig('catchess', { backgroundDock: false }).catch(() => {})
  }, [catchessActive, updatePluginConfig])

  if (!catchess || !catchess.installed || !catchess.enabled) return null
  if (catchess.config?.backgroundDock !== true) return null
  if (activePluginId === 'catchess') return null

  return (
    <Suspense fallback={null}>
      <BackgroundChessDock
        pluginConfig={catchess.config}
        onSavePluginConfig={handleSave}
        onOpenFull={() => openPlugin('catchess')}
        onCloseDock={handleCloseDock}
      />
    </Suspense>
  )
}

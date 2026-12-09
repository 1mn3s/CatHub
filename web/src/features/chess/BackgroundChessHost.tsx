import { lazy, Suspense, useCallback } from 'react'
import { usePlugins } from '../plugins/PluginsContext'

const BackgroundChessDock = lazy(() =>
  import('./BackgroundChessDock').then((m) => ({ default: m.BackgroundChessDock }))
)

export function BackgroundChessHost() {
  const { plugins, activePluginId, openPlugin, updatePluginConfig } = usePlugins()
  const catchess = plugins.find((p) => p.id === 'catchess')

  const handleSave = useCallback(
    (patch: Record<string, unknown>) => {
      if (!catchess) return
      void updatePluginConfig('catchess', patch).catch(() => {})
    },
    [catchess, updatePluginConfig]
  )

  const handleCloseDock = useCallback(() => {
    if (!catchess) return
    void updatePluginConfig('catchess', { backgroundDock: false }).catch(() => {})
  }, [catchess, updatePluginConfig])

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

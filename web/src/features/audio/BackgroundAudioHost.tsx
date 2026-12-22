import { lazy, Suspense, useEffect, useState } from 'react'
import { usePlugins } from '../plugins/PluginsContext'
import { audioSessionManager } from './audioSessionManager'
import type { RecordingSnapshot } from './audioSessionManager'

const BackgroundAudioBar = lazy(() =>
  import('./BackgroundAudioBar').then((m) => ({ default: m.BackgroundAudioBar }))
)

export function BackgroundAudioHost() {
  const { activePluginId, openPlugin } = usePlugins()
  const [snapshot, setSnapshot] = useState<RecordingSnapshot>(() =>
    audioSessionManager.getRecordingSnapshot()
  )

  useEffect(() => audioSessionManager.subscribeRecording(setSnapshot), [])

  if (!snapshot.active) return null

  return (
    <Suspense fallback={null}>
      <BackgroundAudioBar
        snapshot={snapshot}
        isOnCatAudio={activePluginId === 'cataudio'}
        onOpenCatAudio={() => openPlugin('cataudio')}
      />
    </Suspense>
  )
}

import { useCallback, useEffect, useState } from 'react'
import { Film } from 'lucide-react'
import { ALLOWED_SYNC_INTERVALS, MAX_IMAGE_MB_CAP } from './types'
import type { GitHubSyncConfig } from './types'

export type SyncFolderOption = {
  id: string
  title: string
}

type Props = {
  config: GitHubSyncConfig
  folders: SyncFolderOption[]
  disabled?: boolean
  onSavePatch: (patch: Partial<GitHubSyncConfig>) => Promise<boolean>
}

export function GitHubSyncPreferences({ config, folders, disabled = false, onSavePatch }: Props) {
  const [maxImageDraft, setMaxImageDraft] = useState(String(config.maxImageMb))

  useEffect(() => {
    setMaxImageDraft(String(config.maxImageMb))
  }, [config.maxImageMb])

  const handleToggleFolder = useCallback(
    (folderId: string) => {
      const exists = config.excludedFolderIds.includes(folderId)
      const next = exists
        ? config.excludedFolderIds.filter((id) => id !== folderId)
        : [...config.excludedFolderIds, folderId]
      void onSavePatch({ excludedFolderIds: next })
    },
    [config.excludedFolderIds, onSavePatch]
  )

  const commitMaxImage = useCallback(() => {
    const parsed = Math.round(Number(maxImageDraft))
    const clamped = Number.isFinite(parsed)
      ? Math.max(1, Math.min(MAX_IMAGE_MB_CAP, parsed))
      : config.maxImageMb
    setMaxImageDraft(String(clamped))
    if (clamped !== config.maxImageMb) {
      void onSavePatch({ maxImageMb: clamped })
    }
  }, [maxImageDraft, config.maxImageMb, onSavePatch])

  return (
    <div className="ghs-prefs">
      <div className="ghs-pref-row">
        <label htmlFor="ghs-auto-sync" className="ghs-pref-label">
          <span>Sincronização automática</span>
          <small>Mantém suas notas atualizadas em segundo plano.</small>
        </label>
        <input
          id="ghs-auto-sync"
          type="checkbox"
          checked={config.autoSync}
          disabled={disabled}
          onChange={(e) => void onSavePatch({ autoSync: e.target.checked })}
        />
      </div>

      <div className="ghs-pref-row">
        <label htmlFor="ghs-interval" className="ghs-pref-label">
          <span>Intervalo de sincronização</span>
          <small>Frequência de verificação quando automática.</small>
        </label>
        <select
          id="ghs-interval"
          className="input"
          style={{ width: 'auto', minWidth: 130 }}
          value={config.intervalMinutes}
          disabled={disabled || !config.autoSync}
          onChange={(e) => void onSavePatch({ intervalMinutes: Number(e.target.value) })}
        >
          {ALLOWED_SYNC_INTERVALS.map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes === 1 ? '1 minuto' : `${minutes} minutos`}
            </option>
          ))}
        </select>
      </div>

      <div className="ghs-pref-row">
        <label htmlFor="ghs-startup" className="ghs-pref-label">
          <span>Sincronizar ao iniciar</span>
          <small>Verifica alterações automaticamente ao abrir o aplicativo.</small>
        </label>
        <input
          id="ghs-startup"
          type="checkbox"
          checked={config.syncOnStartup}
          disabled={disabled}
          onChange={(e) => void onSavePatch({ syncOnStartup: e.target.checked })}
        />
      </div>

      <hr className="ghs-divider" />

      <div className="ghs-pref-row">
        <label htmlFor="ghs-sync-images" className="ghs-pref-label">
          <span>Sincronizar imagens</span>
          <small>Envia imagens de notas dentro do limite definido abaixo.</small>
        </label>
        <input
          id="ghs-sync-images"
          type="checkbox"
          checked={config.syncImages}
          disabled={disabled}
          onChange={(e) => void onSavePatch({ syncImages: e.target.checked })}
        />
      </div>

      <div className="ghs-pref-row">
        <label htmlFor="ghs-max-image" className="ghs-pref-label">
          <span>Limite de tamanho das imagens (MB)</span>
          <small>Padrão 10 MB · máximo permitido de {MAX_IMAGE_MB_CAP} MB.</small>
        </label>
        <input
          id="ghs-max-image"
          type="number"
          className="input"
          style={{ width: 92 }}
          min={1}
          max={MAX_IMAGE_MB_CAP}
          value={maxImageDraft}
          disabled={disabled || !config.syncImages}
          onChange={(e) => setMaxImageDraft(e.target.value)}
          onBlur={commitMaxImage}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commitMaxImage()
          }}
        />
      </div>

      <p className="ghs-note" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <Film size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
        <span>Vídeos permanecem somente neste dispositivo.</span>
      </p>

      <div className="ghs-field">
        <span>Pastas excluídas da sincronização</span>
        {folders.length === 0 ? (
          <small style={{ color: 'var(--muted)' }}>Nenhuma pasta criada na biblioteca.</small>
        ) : (
          <div className="ghs-folder-list" role="group" aria-label="Pastas excluídas">
            {folders.map((folder) => (
              <label key={folder.id} className="ghs-folder-check">
                <input
                  type="checkbox"
                  checked={config.excludedFolderIds.includes(folder.id)}
                  disabled={disabled}
                  onChange={() => handleToggleFolder(folder.id)}
                />
                <span>{folder.title}</span>
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

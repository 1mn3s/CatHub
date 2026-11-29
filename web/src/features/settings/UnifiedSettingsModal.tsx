import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  Bot,
  Cloud,
  Download,
  FileText,
  HardDrive,
  LogOut,
  Moon,
  Palette,
  Pipette,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Timer,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import { Dialog } from '../../components/Dialog'
import { LoadingState } from '../../components/LoadingState'
import { ModelManagerLauncher } from '../ai/ModelManagerLauncher'
import { useAI } from '../ai/AIContext'
import type { PromptMode } from '../ai/AIContext'
import { useLearning } from '../learning/LearningContext'
import { useAppearance } from '../appearance/AppearanceContext'
import { THEME_PRESETS } from '../appearance/appearance'
import { formatBytes } from '../library/docMetrics'
import type { Preferences } from '../../../../server/src/modules/local-workspace/model'
import './settings.css'

const SettingsAppearancePanels = lazy(() =>
  import('./SettingsAppearancePanels').then((m) => ({ default: m.SettingsAppearancePanels }))
)
const SyncSettingsPanel = lazy(() =>
  import('./SyncSettingsPanel').then((m) => ({ default: m.SyncSettingsPanel }))
)
const UpdatesSettingsPanel = lazy(() =>
  import('./UpdatesSettingsPanel').then((m) => ({ default: m.UpdatesSettingsPanel }))
)
const FolderMirrorPanel = lazy(() =>
  import('./FolderMirrorPanel').then((m) => ({ default: m.FolderMirrorPanel }))
)

export type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'colors'
  | 'brand'
  | 'editor'
  | 'study'
  | 'ai'
  | 'sync'
  | 'updates'
  | 'data'

type OrphanReport = {
  count: number
  totalBytes: number
  imagesCount: number
  imagesBytes: number
  assetsCount: number
  assetsBytes: number
}

export type UnifiedSettingsModalProps = {
  initialSection?: SettingsSectionId
  autoCheckUpdates?: boolean
  username: string
  authMode?: string
  alert: string
  backupBusy: boolean
  restoreBusy: boolean
  orphanBusy: boolean
  orphanReport: OrphanReport | null
  autoPreviewBlocks: boolean
  onToggleAutoPreview: (next: boolean) => void
  onBackup: () => void
  onImportBackup: (file: File) => void
  onCheckOrphans: () => void
  onCleanOrphans: () => void
  onOpenTrash: () => void
  onOpenTemplates?: () => void
  onOpenAIAdmin: () => void
  onSynced?: (summary: string) => void
  onLogout: () => void
  onClose: () => void
}

const NAV_ITEMS: Array<{
  id: SettingsSectionId
  label: string
  Icon: typeof Settings2
}> = [
  { id: 'general', label: 'Geral', Icon: SlidersHorizontal },
  { id: 'appearance', label: 'Aparência & Temas', Icon: Palette },
  { id: 'colors', label: 'Cores & Textos', Icon: Pipette },
  { id: 'brand', label: 'Marca & Ícones', Icon: Sparkles },
  { id: 'editor', label: 'Editor & Biblioteca', Icon: FileText },
  { id: 'study', label: 'Estudo & Timer', Icon: Timer },
  { id: 'ai', label: 'Inteligência Artificial', Icon: Bot },
  { id: 'sync', label: 'Sincronização', Icon: Cloud },
  { id: 'updates', label: 'Atualizações', Icon: RefreshCw },
  { id: 'data', label: 'Dados & Backup', Icon: HardDrive }
]

function readEditorPrefs(): { mode: 'full' | 'reading' | 'focus'; fontSize: number } {
  try {
    const raw = JSON.parse(localStorage.getItem('cathub.editor.v1') || 'null')
    return {
      mode: ['full', 'reading', 'focus'].includes(raw?.mode) ? raw.mode : 'full',
      fontSize: Number.isInteger(raw?.fontSize)
        ? Math.max(14, Math.min(28, raw.fontSize))
        : 18
    }
  } catch {
    return { mode: 'full', fontSize: 18 }
  }
}

export function UnifiedSettingsModal({
  initialSection = 'general',
  autoCheckUpdates = false,
  username,
  authMode,
  alert,
  backupBusy,
  restoreBusy,
  orphanBusy,
  orphanReport,
  autoPreviewBlocks,
  onToggleAutoPreview,
  onBackup,
  onImportBackup,
  onCheckOrphans,
  onCleanOrphans,
  onOpenTrash,
  onOpenTemplates,
  onOpenAIAdmin,
  onSynced,
  onLogout,
  onClose
}: UnifiedSettingsModalProps) {
  const [section, setSection] = useState<SettingsSectionId>(initialSection)
  const appearance = useAppearance()
  const learning = useLearning()
  const ai = useAI()

  const importBackupRef = useRef<HTMLInputElement>(null)
  const [editorPrefs, setEditorPrefs] = useState(readEditorPrefs)
  const [studyDraft, setStudyDraft] = useState<Preferences | null>(
    () => learning.data?.preferences || null
  )
  const [studySaved, setStudySaved] = useState('')

  useEffect(() => {
    setSection(initialSection)
  }, [initialSection])

  useEffect(() => {
    if (learning.data?.preferences && !studyDraft) {
      setStudyDraft(learning.data.preferences)
    }
  }, [learning.data?.preferences, studyDraft])

  const updateEditorPrefs = (next: { mode: 'full' | 'reading' | 'focus'; fontSize: number }) => {
    setEditorPrefs(next)
    try {
      localStorage.setItem('cathub.editor.v1', JSON.stringify(next))
      window.dispatchEvent(new CustomEvent('cathub:editor-prefs-changed', { detail: next }))
    } catch {
      /* ignore */
    }
  }

  const quickPresets = THEME_PRESETS.filter((p) =>
    ['classic-light', 'paper-ink', 'lavender-study', 'forest-dark', 'tokyo-night', 'oled-pure'].includes(
      p.id
    )
  )

  return (
    <Dialog
      className="settings-modal usm-dialog"
      labelledBy="settings-title"
      busy={restoreBusy}
      onClose={onClose}
    >
      <div className="usm-shell">
        <aside className="usm-aside" aria-label="Categorias de configurações">
          <div className="usm-aside-head">
            <span className="modal-icon">
              <Settings2 size={19} />
            </span>
            <div>
              <h2 id="settings-title">Configurações e dados</h2>
              <small>Central única do sistema</small>
            </div>
          </div>

          <nav className="usm-nav" aria-label="Seções de configuração">
            {NAV_ITEMS.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                className={`usm-nav-item ${section === id ? 'active' : ''}`}
                aria-current={section === id ? 'page' : undefined}
                onClick={() => setSection(id)}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </nav>

          <div className="usm-aside-footer">
            <div className="usm-account">
              <span>
                {authMode?.startsWith('PERSONAL_') ? 'Biblioteca local · ' : 'Conectado como '}
                <strong>{username}</strong>
              </span>
            </div>
            {authMode !== 'PERSONAL_LOCAL' && (
              <button type="button" className="btn quiet usm-logout-btn" onClick={onLogout}>
                <LogOut size={15} />{' '}
                {authMode === 'PERSONAL_PASSWORD' ? 'Bloquear biblioteca' : 'Sair'}
              </button>
            )}
          </div>
        </aside>

        <div className="usm-main">
          <header className="usm-main-head">
            <h3>{NAV_ITEMS.find((n) => n.id === section)?.label}</h3>
            <button
              type="button"
              className="icon-btn"
              aria-label="Fechar configurações"
              disabled={restoreBusy}
              onClick={onClose}
            >
              <X size={19} />
            </button>
          </header>

          <div className="usm-body">
            {alert && (
              <p role="status" className="settings-feedback">
                {alert}
              </p>
            )}

            {section === 'general' && (
              <div className="usm-stack">
                <section className="usm-card">
                  <h4>
                    <Sun size={16} /> Aparência rápida
                  </h4>
                  <div className="theme-choices">
                    <button
                      type="button"
                      className={`btn ${appearance.theme === 'dark' ? 'primary' : 'secondary'}`}
                      aria-pressed={appearance.theme === 'dark'}
                      onClick={() => appearance.setLightDark('dark')}
                    >
                      <Moon size={16} /> Escuro
                    </button>
                    <button
                      type="button"
                      className={`btn ${appearance.theme === 'light' ? 'primary' : 'secondary'}`}
                      aria-pressed={appearance.theme === 'light'}
                      onClick={() => appearance.setLightDark('light')}
                    >
                      <Sun size={16} /> Claro
                    </button>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => setSection('appearance')}
                    >
                      <Palette size={15} /> Todos os temas e cores
                    </button>
                  </div>
                  <div className="usm-quick-presets">
                    {quickPresets.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className={`usm-preset-chip ${
                          appearance.settings.presetId === preset.id ? 'active' : ''
                        }`}
                        onClick={() => appearance.selectPreset(preset.id)}
                      >
                        <span
                          className="usm-preset-dot"
                          style={{
                            background: preset.palette.bg,
                            borderColor: preset.palette.accent
                          }}
                        >
                          <span style={{ background: preset.palette.accent }} />
                        </span>
                        <span>{preset.name}</span>
                      </button>
                    ))}
                  </div>
                </section>

                <section className="usm-card">
                  <h4>
                    <Bot size={16} /> Inteligência artificial
                  </h4>
                  <ModelManagerLauncher onAssistantOpen={onClose} />
                </section>

                <section className="usm-card">
                  <div className="usm-row-between">
                    <h4>Atalhos rápidos das seções</h4>
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={backupBusy}
                      onClick={onBackup}
                    >
                      <Download size={15} /> {backupBusy ? 'Preparando backup…' : 'Exportar backup'}
                    </button>
                  </div>
                  <div className="usm-shortcut-grid">
                    <button
                      type="button"
                      className="usm-shortcut-tile"
                      onClick={() => setSection('colors')}
                    >
                      <Pipette size={16} />
                      <div>
                        <strong>Cores & Textos</strong>
                        <small>Ajuste fino de destaque, fundo e contraste</small>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="usm-shortcut-tile"
                      onClick={() => setSection('brand')}
                    >
                      <Sparkles size={16} />
                      <div>
                        <strong>Marca & Ícones</strong>
                        <small>Mascote, nome do sistema e estilo de ícones</small>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="usm-shortcut-tile"
                      onClick={() => setSection('study')}
                    >
                      <Timer size={16} />
                      <div>
                        <strong>Estudo & Timer</strong>
                        <small>Pomodoro, fuso horário e mapa de calor</small>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="usm-shortcut-tile"
                      onClick={() => setSection('sync')}
                    >
                      <Cloud size={16} />
                      <div>
                        <strong>Sincronização &amp; Tailscale</strong>
                        <small>IP Tailscale, acesso no celular e sync de notas</small>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="usm-shortcut-tile"
                      onClick={() => setSection('data')}
                    >
                      <HardDrive size={16} />
                      <div>
                        <strong>Dados & Backup</strong>
                        <small>Exportar, importar e limpar anexos órfãos</small>
                      </div>
                    </button>
                  </div>
                </section>
              </div>
            )}

            {(section === 'appearance' || section === 'colors' || section === 'brand') && (
              <Suspense fallback={<LoadingState label="Carregando personalização…" />}>
                <SettingsAppearancePanels section={section} />
              </Suspense>
            )}

            {section === 'editor' && (
              <div className="usm-stack">
                <section className="usm-card">
                  <h4>Comportamento do Editor</h4>
                  <div className="usm-field-row">
                    <span className="usm-field-label">Modo padrão de visualização</span>
                    <div className="usm-segmented">
                      {(
                        [
                          ['full', 'Completo'],
                          ['reading', 'Leitura'],
                          ['focus', 'Foco']
                        ] as const
                      ).map(([m, label]) => (
                        <button
                          key={m}
                          type="button"
                          className={editorPrefs.mode === m ? 'active' : ''}
                          onClick={() => updateEditorPrefs({ ...editorPrefs, mode: m })}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="usm-field-row">
                    <span className="usm-field-label">
                      Tamanho da fonte do editor: <strong>{editorPrefs.fontSize}px</strong>
                    </span>
                    <input
                      type="range"
                      min={14}
                      max={28}
                      step={1}
                      value={editorPrefs.fontSize}
                      onChange={(e) =>
                        updateEditorPrefs({ ...editorPrefs, fontSize: Number(e.target.value) })
                      }
                    />
                  </div>
                  <label className="usm-check">
                    <input
                      type="checkbox"
                      checked={autoPreviewBlocks}
                      onChange={(e) => onToggleAutoPreview(e.target.checked)}
                    />
                    <span>Abrir prévia automática de blocos LaTeX / Mermaid / Gráficos</span>
                  </label>
                </section>

                <section className="usm-card">
                  <h4>Ferramentas da Biblioteca</h4>
                  <div className="theme-choices">
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => {
                        onClose()
                        onOpenTrash()
                      }}
                    >
                      <Trash2 size={15} /> Abrir Lixeira
                    </button>
                    {onOpenTemplates && (
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => {
                          onClose()
                          onOpenTemplates()
                        }}
                      >
                        <FileText size={15} /> Novo a partir de Template
                      </button>
                    )}
                  </div>
                </section>
              </div>
            )}

            {section === 'study' && (
              <div className="usm-stack">
                <section className="usm-card">
                  <h4>Preferências de aprendizagem & Pomodoro</h4>
                  {!studyDraft ? (
                    <p className="empty-mini">Carregando preferências locais de estudo…</p>
                  ) : (
                    <form
                      className="hybrid-form"
                      onSubmit={(event) => {
                        event.preventDefault()
                        setStudySaved('')
                        void (async () => {
                          const ok = await learning.run(
                            '/workspace/learning/preferences',
                            studyDraft,
                            'PUT'
                          )
                          if (ok) setStudySaved('Preferências de estudo salvas com sucesso.')
                        })()
                      }}
                    >
                      <div className="usm-form-grid">
                        <label>
                          Fuso horário
                          <input
                            required
                            value={studyDraft.timezone}
                            onChange={(e) =>
                              setStudyDraft((v) => v && { ...v, timezone: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          Inatividade antes de pausar (min)
                          <input
                            type="number"
                            min={1}
                            max={120}
                            value={studyDraft.idleMinutes}
                            onChange={(e) =>
                              setStudyDraft(
                                (v) => v && { ...v, idleMinutes: Number(e.target.value) }
                              )
                            }
                          />
                        </label>
                      </div>

                      <div className="usm-form-grid usm-form-grid-3">
                        {(
                          [
                            ['focusMinutes', 'Foco Pomodoro (min)', 240],
                            ['shortBreak', 'Pausa curta (min)', 60],
                            ['longBreak', 'Pausa longa (min)', 120]
                          ] as const
                        ).map(([key, label, max]) => (
                          <label key={key}>
                            {label}
                            <input
                              type="number"
                              min={1}
                              max={max}
                              value={studyDraft[key]}
                              onChange={(e) =>
                                setStudyDraft((v) => v && { ...v, [key]: Number(e.target.value) })
                              }
                            />
                          </label>
                        ))}
                      </div>

                      <fieldset className="usm-fieldset">
                        <legend>Faixas do mapa de calor (minutos)</legend>
                        <div className="usm-form-grid usm-form-grid-4">
                          {studyDraft.thresholds.map((val, idx) => (
                            <label key={idx}>
                              Nível {idx + 2}
                              <input
                                type="number"
                                min={1}
                                max={1440}
                                value={val}
                                onChange={(e) =>
                                  setStudyDraft(
                                    (prev) =>
                                      prev && {
                                        ...prev,
                                        thresholds: prev.thresholds.map((item, i) =>
                                          i === idx ? Number(e.target.value) : item
                                        ) as Preferences['thresholds']
                                      }
                                  )
                                }
                              />
                            </label>
                          ))}
                        </div>
                      </fieldset>

                      <label className="usm-check">
                        <input
                          type="checkbox"
                          checked={studyDraft.trackEditing}
                          onChange={(e) =>
                            setStudyDraft((v) => v && { ...v, trackEditing: e.target.checked })
                          }
                        />
                        <span>Registrar edição ativa (opcional; começa somente ao editar)</span>
                      </label>

                      <label className="usm-check">
                        <input
                          type="checkbox"
                          checked={studyDraft.notifications}
                          onChange={(e) => {
                            const enabled = e.target.checked
                            if (!enabled)
                              setStudyDraft((v) => v && { ...v, notifications: false })
                            else if (typeof Notification !== 'undefined')
                              void Notification.requestPermission().then((permission) =>
                                setStudyDraft(
                                  (v) => v && { ...v, notifications: permission === 'granted' }
                                )
                              )
                          }}
                        />
                        <span>Notificações locais ao concluir pausas/ciclos</span>
                      </label>

                      {learning.error && <p role="alert">{learning.error}</p>}
                      {studySaved && (
                        <p role="status" className="settings-feedback">
                          {studySaved}
                        </p>
                      )}
                      <div>
                        <button className="btn primary" disabled={learning.busy}>
                          Salvar preferências de estudo
                        </button>
                      </div>
                    </form>
                  )}
                </section>
              </div>
            )}

            {section === 'ai' && (
              <div className="usm-stack">
                <section className="usm-card">
                  <h4>Modo padrão do Chat</h4>
                  <div className="usm-segmented">
                    {(
                      [
                        ['unrestricted', 'Livre'],
                        ['standard', 'Padrão'],
                        ['coding', 'Código'],
                        ['tutor', 'Tutor']
                      ] as Array<[PromptMode, string]>
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={ai.chatMode === mode ? 'active' : ''}
                        onClick={() => ai.setChatMode(mode)}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </section>

                <section className="usm-card">
                  <h4>Runtime local, modelos e privacidade</h4>
                  <ModelManagerLauncher onAssistantOpen={onClose} />
                  <div style={{ marginTop: 12 }}>
                    <button
                      type="button"
                      className="btn secondary"
                      onClick={() => {
                        onClose()
                        onOpenAIAdmin()
                      }}
                    >
                      <Bot size={15} /> Abrir Central Avançada de IA (Perfis, VRAM e HuggingFace)
                    </button>
                  </div>
                </section>
              </div>
            )}

            {section === 'sync' && (
              <Suspense fallback={<LoadingState label="Carregando sincronização…" />}>
                <SyncSettingsPanel onSynced={onSynced} />
              </Suspense>
            )}

            {section === 'updates' && (
              <Suspense fallback={<LoadingState label="Carregando atualizações…" />}>
                <UpdatesSettingsPanel autoCheck={autoCheckUpdates} />
              </Suspense>
            )}

            {section === 'data' && (
              <div className="usm-stack">
                <Suspense fallback={<LoadingState label="Carregando pasta de backup…" />}>
                  <FolderMirrorPanel />
                </Suspense>

                <section className="usm-card">
                  <h4>
                    <Download size={16} /> Backup completo
                  </h4>
                  <p className="usm-hint">
                    Exporta biblioteca, currículo, flashcards SM-2, exercícios e imagens (limite de
                    40 MB de imagens por arquivo).
                  </p>
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={backupBusy}
                    onClick={onBackup}
                  >
                    <Download size={16} /> {backupBusy ? 'Preparando backup…' : 'Exportar backup'}
                  </button>
                </section>

                <section className="usm-card">
                  <h4>
                    <Upload size={16} /> Importar backup
                  </h4>
                  <p className="usm-hint">
                    A importação mantém os dados atuais e pode gerar duplicatas.
                  </p>
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={restoreBusy}
                    onClick={() => importBackupRef.current?.click()}
                  >
                    <Upload size={16} />{' '}
                    {restoreBusy ? 'Importando…' : 'Selecionar backup JSON'}
                  </button>
                  <input
                    ref={importBackupRef}
                    hidden
                    type="file"
                    accept="application/json,.json"
                    onChange={(e) => {
                      const file = e.target.files?.[0]
                      if (file) onImportBackup(file)
                      e.target.value = ''
                    }}
                  />
                </section>

                <section className="usm-card">
                  <h4>
                    <HardDrive size={16} /> Manutenção de anexos locais
                  </h4>
                  <p className="usm-hint">
                    Identifique e remova imagens (<code>data/uploads/</code>) e anexos (
                    <code>data/.cathub/</code>) que não são mais usados por nenhuma nota, lixeira,
                    snapshot ou aula.
                  </p>
                  <div className="theme-choices">
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={orphanBusy}
                      onClick={onCheckOrphans}
                    >
                      {orphanBusy ? 'Verificando…' : 'Verificar arquivos órfãos'}
                    </button>
                    {orphanReport && orphanReport.count > 0 && (
                      <button
                        type="button"
                        className="btn danger"
                        disabled={orphanBusy}
                        onClick={onCleanOrphans}
                      >
                        Remover {orphanReport.count} ({formatBytes(orphanReport.totalBytes)})
                      </button>
                    )}
                  </div>
                  {orphanReport && orphanReport.count > 0 && (
                    <p className="empty-mini">
                      {orphanReport.imagesCount} imagem(ns) (
                      {formatBytes(orphanReport.imagesBytes)}) · {orphanReport.assetsCount}{' '}
                      anexo(s) ({formatBytes(orphanReport.assetsBytes)})
                    </p>
                  )}
                  {orphanReport && orphanReport.count === 0 && (
                    <p className="empty-mini">Nenhum arquivo órfão encontrado.</p>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  )
}

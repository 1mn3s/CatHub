import { OfflineVaultPanel } from './OfflineVaultPanel'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import {
  Blocks,
  Bot,
  ChevronLeft,
  ChevronRight,
  Cloud,
  Download,
  FileText,
  HardDrive,
  LockKeyhole,
  LogOut,
  Moon,
  Palette,
  Pipette,
  RefreshCw,
  Settings2,
  SlidersHorizontal,
  Sun,
  Timer,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import { Dialog } from '../../components/Dialog'
import { LoadingState } from '../../components/LoadingState'
import { describeActiveProvider, useAI } from '../ai/AIContext'
import { useLearning } from '../learning/LearningContext'
import { useAppearance } from '../appearance/AppearanceContext'
import { usePlugins } from '../plugins/PluginsContext'
import { THEME_PRESETS } from '../appearance/appearance'
import { formatBytes } from '../library/docMetrics'
import { clearPersonalDictionary, readPersonalDictionary } from '../library/spelling'
import type { Preferences } from '../../../../server/src/modules/local-workspace/model'
import './settings.css'

const SettingsAppearancePanels = lazy(() =>
  import('./SettingsAppearancePanels').then((m) => ({ default: m.SettingsAppearancePanels }))
)
const CloudAISettingsPanel = lazy(() =>
  import('./CloudAISettingsPanel').then((m) => ({ default: m.CloudAISettingsPanel }))
)
const SyncSettingsPanel = lazy(() =>
  import('./SyncSettingsPanel').then((m) => ({ default: m.SyncSettingsPanel }))
)
const FolderSyncPanel = lazy(() =>
  import('./FolderSyncPanel').then((m) => ({ default: m.FolderSyncPanel }))
)
const UpdatesSettingsPanel = lazy(() =>
  import('./UpdatesSettingsPanel').then((m) => ({ default: m.UpdatesSettingsPanel }))
)
const FolderMirrorPanel = lazy(() =>
  import('./FolderMirrorPanel').then((m) => ({ default: m.FolderMirrorPanel }))
)
const LocalLockPanel = lazy(() =>
  import('./LocalLockPanel').then((m) => ({ default: m.LocalLockPanel }))
)
const PluginsCatalogView = lazy(() =>
  import('../plugins/PluginsCatalogView').then((m) => ({ default: m.PluginsCatalogView }))
)

export type SettingsSectionId =
  | 'general'
  | 'plugins'
  | 'security'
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
  onPrepareVault?: () => Promise<boolean>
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

type NavItem = {
  id: SettingsSectionId
  label: string
  subtitle: string
  Icon: typeof Settings2
}

const NAV_GROUPS: Array<{ title: string; items: NavItem[] }> = [
  {
    title: 'Espaço de trabalho',
    items: [
      {
        id: 'general',
        label: 'Geral',
        subtitle: 'Resumo rápido do seu CatHub, tema, IA e atalhos essenciais.',
        Icon: SlidersHorizontal
      },
      {
        id: 'editor',
        label: 'Editor & Notas',
        subtitle: 'Modo de visualização, tamanho de fonte, prévias LaTeX/Mermaid e lixeira.',
        Icon: FileText
      },
      {
        id: 'study',
        label: 'Estudo & Timer',
        subtitle: 'Ciclos Pomodoro, mapa de calor, fuso horário e registro de tempo.',
        Icon: Timer
      },
      {
        id: 'plugins',
        label: 'Plugins',
        subtitle:
          'Baixe novas suítes, gerencie os plugins instalados na barra superior e recursos offline.',
        Icon: Blocks
      }
    ]
  },
  {
    title: 'Personalização',
    items: [
      {
        id: 'appearance',
        label: 'Aparência & Temas',
        subtitle: 'Escolha temas prontos, densidade visual e estilo da interface.',
        Icon: Palette
      },
      {
        id: 'colors',
        label: 'Cores & Textos',
        subtitle: 'Ajuste cores de destaque, superfícies, tipografia e contraste.',
        Icon: Pipette
      },
      {
        id: 'brand',
        label: 'Marca & Ícones',
        subtitle: 'Personalize o nome e o ícone exibidos na sua biblioteca.',
        Icon: Palette
      }
    ]
  },
  {
    title: 'Inteligência Artificial',
    items: [
      {
        id: 'ai',
        label: 'IA & Nuvem',
        subtitle: 'Conecte Google Gemini, OpenAI, Groq, OpenRouter, DeepSeek ou Ollama local.',
        Icon: Bot
      }
    ]
  },
  {
    title: 'Sistema & Dados',
    items: [
      {
        id: 'sync',
        label: 'Sincronização',
        subtitle:
          'Sincronize por pasta (Drive, OneDrive ou Syncthing) ou por rede. Cópias de segurança ficam em Dados & Backup.',
        Icon: Cloud
      },
      {
        id: 'security',
        label: 'Segurança & Senha',
        subtitle: 'Proteja o acesso local à sua biblioteca com senha opcional.',
        Icon: LockKeyhole
      },
      {
        id: 'data',
        label: 'Dados & Backup',
        subtitle: 'Espelho de pasta, backup de notas em JSON e limpeza de arquivos órfãos.',
        Icon: HardDrive
      },
      {
        id: 'updates',
        label: 'Atualizações',
        subtitle: 'Verifique novas versões, canal de atualização e instalação direta.',
        Icon: RefreshCw
      }
    ]
  }
]

const ALL_NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((g) => g.items)

function readEditorPrefs(): { mode: 'full' | 'reading' | 'focus'; fontSize: number; spellcheck: boolean; autoImageLayout: boolean } {
  try {
    const raw = JSON.parse(localStorage.getItem('cathub.editor.v1') || 'null')
    return {
      mode: ['full', 'reading', 'focus'].includes(raw?.mode) ? raw.mode : 'reading',
      fontSize: Number.isInteger(raw?.fontSize) ? Math.max(14, Math.min(28, raw.fontSize)) : 18,
      spellcheck: raw?.spellcheck !== false,
      autoImageLayout: raw?.autoImageLayout !== false
    }
  } catch {
    return { mode: 'reading', fontSize: 18, spellcheck: true, autoImageLayout: true }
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
  onPrepareVault,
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
  const { plugins, openPlugin } = usePlugins()
  const installedPluginsCount = plugins.filter(
    (p) => p.installed && p.installKind === 'installed'
  ).length
  const downloadablePluginsCount = plugins.filter((p) => !p.installed).length

  const importBackupRef = useRef<HTMLInputElement>(null)
  const [editorPrefs, setEditorPrefs] = useState(readEditorPrefs)
  const [personalWordCount, setPersonalWordCount] = useState(() => readPersonalDictionary().length)
  const [studyDraft, setStudyDraft] = useState<Preferences | null>(
    () => learning.data?.preferences || null
  )
  const [studySaved, setStudySaved] = useState('')

  useEffect(() => {
    setSection(initialSection)
  }, [initialSection])

  useEffect(() => {
    if (!ai.info) {
      void ai.refresh().catch(() => {})
    }
  }, [ai])

  useEffect(() => {
    if (learning.data?.preferences && !studyDraft) {
      setStudyDraft(learning.data.preferences)
    }
  }, [learning.data?.preferences, studyDraft])

  const updateEditorPrefs = (next: { mode: 'full' | 'reading' | 'focus'; fontSize: number; spellcheck: boolean; autoImageLayout: boolean }) => {
    setEditorPrefs(next)
    try {
      localStorage.setItem('cathub.editor.v1', JSON.stringify(next))
      window.dispatchEvent(new CustomEvent('cathub:editor-prefs-changed', { detail: next }))
    } catch {
      /* ignore */
    }
  }

  const quickPresets = THEME_PRESETS.filter((p) =>
    [
      'classic-light',
      'paper-ink',
      'lavender-study',
      'forest-dark',
      'tokyo-night',
      'oled-pure'
    ].includes(p.id)
  )

  const currentNav = ALL_NAV_ITEMS.find((n) => n.id === section) || ALL_NAV_ITEMS[0]
  const activeAI = describeActiveProvider(ai.info)
  const activePreset = THEME_PRESETS.find((p) => p.id === appearance.settings.presetId)

  const navRef = useRef<HTMLElement>(null)
  const [navOverflow, setNavOverflow] = useState({ left: false, right: false })

  const updateNavOverflow = () => {
    const el = navRef.current
    if (!el) return
    const left = el.scrollLeft > 6
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 6
    setNavOverflow((prev) =>
      prev.left === left && prev.right === right ? prev : { left, right }
    )
  }

  const ensureActiveNavVisible = (behavior: 'smooth' | 'instant' = 'instant') => {
    const el = navRef.current
    if (!el) return
    if (el.scrollWidth <= el.clientWidth + 2) {
      updateNavOverflow()
      return
    }
    const activeBtn = el.querySelector<HTMLElement>('.usm-nav-item.active')
    if (activeBtn) {
      const navRect = el.getBoundingClientRect()
      const btnRect = activeBtn.getBoundingClientRect()
      const outOfView = btnRect.left < navRect.left + 8 || btnRect.right > navRect.right - 8
      if (outOfView) {
        const delta = btnRect.left - navRect.left - (navRect.width - btnRect.width) / 2
        const target = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, el.scrollLeft + delta))
        if (typeof el.scrollTo === 'function') {
          el.scrollTo({ left: target, behavior })
        } else {
          el.scrollLeft = target
        }
      }
    }
    updateNavOverflow()
  }

  useEffect(() => {
    const el = navRef.current
    if (!el) return
    const frame = requestAnimationFrame(() => ensureActiveNavVisible('smooth'))
    const onResize = () => {
      ensureActiveNavVisible('instant')
    }
    window.addEventListener('resize', onResize)
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null
    observer?.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', onResize)
      observer?.disconnect()
    }
  }, [section])

  const scrollNavBy = (delta: number) => {
    navRef.current?.scrollBy({ left: delta, behavior: 'smooth' })
  }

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
              <Settings2 size={18} />
            </span>
            <div>
              <h2 id="settings-title">Configurações</h2>
              <small>Espaço de estudos</small>
            </div>
          </div>

          <div
            className={`usm-nav-wrap ${navOverflow.left ? 'can-scroll-left' : ''} ${navOverflow.right ? 'can-scroll-right' : ''}`}
          >
            {navOverflow.left && (
              <button
                type="button"
                className="usm-nav-scroll-btn is-left"
                aria-label="Ver categorias anteriores"
                onClick={() => scrollNavBy(-160)}
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
            )}
            <nav
              ref={navRef}
              className="usm-nav"
              aria-label="Seções de configuração"
              onScroll={updateNavOverflow}
            >
              {NAV_GROUPS.map((group) => (
                <div key={group.title} className="usm-nav-group">
                  <span className="usm-nav-group-label">{group.title}</span>
                  {group.items.map(({ id, label, Icon }) => (
                    <button
                      key={id}
                      type="button"
                      className={`usm-nav-item ${section === id ? 'active' : ''}`}
                      aria-current={section === id ? 'page' : undefined}
                      onClick={() => setSection(id)}
                    >
                      <Icon size={15} aria-hidden="true" />
                      <span className="usm-nav-item-label">{label}</span>
                      {id === 'ai' && (
                        <span
                          className={`usm-nav-dot ${activeAI.active ? 'is-live' : ''}`}
                          title={activeAI.active ? `${activeAI.label} ativo` : 'IA desligada'}
                          aria-hidden="true"
                        />
                      )}
                      {id === 'plugins' &&
                        (installedPluginsCount > 0 || downloadablePluginsCount > 0) && (
                          <span className="usm-nav-badge" aria-hidden="true">
                            {installedPluginsCount > 0
                              ? installedPluginsCount
                              : downloadablePluginsCount}
                          </span>
                        )}
                    </button>
                  ))}
                </div>
              ))}
            </nav>
            {navOverflow.right && (
              <button
                type="button"
                className="usm-nav-scroll-btn is-right"
                aria-label="Ver mais categorias"
                onClick={() => scrollNavBy(160)}
              >
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            )}
          </div>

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
            <div className="usm-main-head-text">
              <h3>{currentNav.label}</h3>
              <p>{currentNav.subtitle}</p>
            </div>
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
                <div className="usm-overview-grid">
                  <button
                    type="button"
                    className={`usm-overview-card ${activeAI.active ? 'is-highlight' : ''}`}
                    onClick={() => setSection('ai')}
                  >
                    <div className="usm-overview-top">
                      <span className="usm-overview-icon">
                        <Bot size={16} />
                      </span>
                      <span className={`usm-pill ${activeAI.active ? 'is-live' : ''}`}>
                        {activeAI.active ? 'Ativa' : 'Desligada'}
                      </span>
                    </div>
                    <strong>IA &amp; Nuvem</strong>
                    <small>
                      {activeAI.active
                        ? `${activeAI.label} · ${activeAI.model || 'pronto'}`
                        : 'Configure Google Gemini, OpenAI, Groq ou Ollama'}
                    </small>
                    <span className="usm-overview-link">
                      Gerenciar <ChevronRight size={13} />
                    </span>
                  </button>

                  <button
                    type="button"
                    className="usm-overview-card"
                    onClick={() => setSection('appearance')}
                  >
                    <div className="usm-overview-top">
                      <span className="usm-overview-icon">
                        <Palette size={16} />
                      </span>
                      <span className="usm-pill">
                        {appearance.theme === 'dark' ? 'Escuro' : 'Claro'}
                      </span>
                    </div>
                    <strong>Aparência</strong>
                    <small>{activePreset?.name || 'Tema personalizado'}</small>
                    <span className="usm-overview-link">
                      Personalizar <ChevronRight size={13} />
                    </span>
                  </button>

                  <button
                    type="button"
                    className="usm-overview-card"
                    onClick={() => setSection('security')}
                  >
                    <div className="usm-overview-top">
                      <span className="usm-overview-icon">
                        <LockKeyhole size={16} />
                      </span>
                      <span className="usm-pill">
                        {authMode === 'PERSONAL_PASSWORD' ? 'Protegida' : 'Local'}
                      </span>
                    </div>
                    <strong>Segurança</strong>
                    <small>
                      {authMode === 'PERSONAL_PASSWORD'
                        ? 'Biblioteca protegida por senha local'
                        : 'Acesso direto sem bloqueio local'}
                    </small>
                    <span className="usm-overview-link">
                      Configurar <ChevronRight size={13} />
                    </span>
                  </button>

                  <button
                    type="button"
                    className="usm-overview-card is-wide"
                    onClick={() => setSection('plugins')}
                  >
                    <div className="usm-overview-top">
                      <span className="usm-overview-icon">
                        <Blocks size={16} />
                      </span>
                      <span className={`usm-pill ${installedPluginsCount > 0 ? 'is-live' : ''}`}>
                        {installedPluginsCount} instalados
                      </span>
                    </div>
                    <strong>Plugins do Hub</strong>
                    <small>
                      {downloadablePluginsCount > 0
                        ? `${downloadablePluginsCount} plugins disponíveis para baixar · Os instalados aparecem com ícone no header`
                        : 'Gerencie, configure e importe novos plugins do hub'}
                    </small>
                    <span className="usm-overview-link">
                      Explorar e gerenciar <ChevronRight size={13} />
                    </span>
                  </button>

                  <button
                    type="button"
                    className="usm-overview-card"
                    onClick={() => setSection('updates')}
                  >
                    <div className="usm-overview-top">
                      <span className="usm-overview-icon">
                        <RefreshCw size={16} />
                      </span>
                      <span className="usm-pill">CatHub</span>
                    </div>
                    <strong>Atualizações</strong>
                    <small>Verificação automática e instalação direta</small>
                    <span className="usm-overview-link">
                      Verificar <ChevronRight size={13} />
                    </span>
                  </button>
                </div>

                <section className="usm-card">
                  <div className="usm-row-between">
                    <h4>
                      <Sun size={16} /> Aparência rápida
                    </h4>
                    <button
                      type="button"
                      className="btn quiet"
                      onClick={() => setSection('appearance')}
                    >
                      <Palette size={14} /> Todos os temas
                    </button>
                  </div>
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
                  <div className="usm-row-between">
                    <h4>Atalhos e backup</h4>
                    <button
                      type="button"
                      className="btn secondary"
                      disabled={backupBusy}
                      onClick={onBackup}
                    >
                      <Download size={15} />{' '}
                      {backupBusy ? 'Preparando backup…' : 'Exportar notas e links'}
                    </button>
                  </div>
                  <div className="usm-shortcut-grid">
                    <button
                      type="button"
                      className="usm-shortcut-tile"
                      onClick={() => setSection('editor')}
                    >
                      <FileText size={16} />
                      <div>
                        <strong>Editor &amp; Notas</strong>
                        <small>Fonte, modo foco e prévias</small>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="usm-shortcut-tile"
                      onClick={() => setSection('study')}
                    >
                      <Timer size={16} />
                      <div>
                        <strong>Estudo &amp; Timer</strong>
                        <small>Pomodoro e mapa de calor</small>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="usm-shortcut-tile"
                      onClick={() => setSection('sync')}
                    >
                      <Cloud size={16} />
                      <div>
                        <strong>Sincronização</strong>
                        <small>Histórico e nuvem</small>
                      </div>
                    </button>
                    <button
                      type="button"
                      className="usm-shortcut-tile"
                      onClick={() => setSection('data')}
                    >
                      <HardDrive size={16} />
                      <div>
                        <strong>Dados &amp; Backup</strong>
                        <small>Importar, espelhar e limpar</small>
                      </div>
                    </button>
                  </div>
                </section>
              </div>
            )}

            {section === 'plugins' && (
              <Suspense fallback={<LoadingState label="Carregando plugins…" />}>
                <PluginsCatalogView
                  embedded
                  onLaunchPlugin={(plugin, subTab) => {
                    onClose()
                    openPlugin(plugin.id, undefined, subTab)
                  }}
                />
              </Suspense>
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
                    <span>Prévia automática de LaTeX e Mermaid</span>
                  </label>
                  <label className="usm-check">
                    <input
                      type="checkbox"
                      checked={editorPrefs.spellcheck}
                      onChange={(e) =>
                        updateEditorPrefs({ ...editorPrefs, spellcheck: e.target.checked })
                      }
                    />
                    <span>Corretor ortográfico offline (Português e Inglês)</span>
                  </label>
                  {personalWordCount > 0 && (
                    <div className="usm-field-row">
                      <span className="usm-field-label">
                        Dicionário pessoal: <strong>{personalWordCount}</strong>{' '}
                        {personalWordCount === 1 ? 'palavra' : 'palavras'}
                      </span>
                      <button
                        type="button"
                        className="btn secondary"
                        onClick={() => {
                          clearPersonalDictionary()
                          setPersonalWordCount(0)
                        }}
                      >
                        Limpar dicionário pessoal
                      </button>
                    </div>
                  )}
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
                  <h4>Preferências de aprendizagem &amp; Pomodoro</h4>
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
                        <span>Registrar tempo ao editar</span>
                      </label>

                      <label className="usm-check">
                        <input
                          type="checkbox"
                          checked={studyDraft.notifications}
                          onChange={(e) => {
                            const enabled = e.target.checked
                            if (!enabled) setStudyDraft((v) => v && { ...v, notifications: false })
                            else if (typeof Notification !== 'undefined')
                              void Notification.requestPermission().then((permission) =>
                                setStudyDraft(
                                  (v) => v && { ...v, notifications: permission === 'granted' }
                                )
                              )
                          }}
                        />
                        <span>Notificações do timer</span>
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
              <Suspense fallback={<LoadingState label="Carregando configurações de IA…" />}>
                <CloudAISettingsPanel onOpenAIAdmin={onOpenAIAdmin} onClose={onClose} />
              </Suspense>
            )}

            {section === 'sync' && (
              <Suspense fallback={<LoadingState label="Carregando sincronização…" />}>
                <div className="usm-stack">
                  <FolderSyncPanel onSynced={onSynced} onPrepare={onPrepareVault} />
                  <details className="usm-card">
                    <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                      Sincronização direta por rede local, Tailscale ou celular (Android)
                    </summary>
                    <div style={{ marginTop: 14 }}>
                      <SyncSettingsPanel onSynced={onSynced} />
                    </div>
                  </details>
                </div>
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
                  <FolderMirrorPanel onRestored={onSynced} />
                </Suspense>

                <section className="usm-card">
                  <h4>
                    <Download size={16} /> Backup de notas
                  </h4>
                  <p>
                    Preserva o conteúdo das notas, textos e links. Imagens, vídeos e outros arquivos
                    da galeria não são incluídos. Baixe a galeria separadamente para guardar esses
                    arquivos.
                  </p>
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={backupBusy}
                    onClick={onBackup}
                  >
                    <Download size={16} />{' '}
                    {backupBusy ? 'Preparando backup…' : 'Exportar notas e links'}
                  </button>
                </section>

                <section className="usm-card">
                  <h4>
                    <Upload size={16} /> Importar backup
                  </h4>
                  <button
                    type="button"
                    className="btn secondary"
                    disabled={restoreBusy}
                    onClick={() => importBackupRef.current?.click()}
                  >
                    <Upload size={16} /> {restoreBusy ? 'Importando…' : 'Selecionar backup JSON'}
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
                    <HardDrive size={16} /> Arquivos órfãos
                  </h4>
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
                      {orphanReport.imagesCount} imagem(ns) ({formatBytes(orphanReport.imagesBytes)}
                      ) · {orphanReport.assetsCount} anexo(s) (
                      {formatBytes(orphanReport.assetsBytes)})
                    </p>
                  )}
                  {orphanReport && orphanReport.count === 0 && (
                    <p className="empty-mini">Nenhum arquivo órfão encontrado.</p>
                  )}
                </section>
              </div>
            )}

            {section === 'security' && (
              <Suspense fallback={<LoadingState label="Carregando segurança local…" />}>
                <div className="usm-stack">
                  <OfflineVaultPanel onPrepare={onPrepareVault ?? (async () => true)} />
                  <LocalLockPanel onLockNow={onLogout} />
                </div>
              </Suspense>
            )}
          </div>
        </div>
      </div>
    </Dialog>
  )
}

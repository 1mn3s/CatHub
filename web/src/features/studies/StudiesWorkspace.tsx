import { useEffect, useState } from 'react'
import { Gauge, GraduationCap, WalletCards } from 'lucide-react'
import { AsyncFeature } from '../../components/AsyncFeature'
import { prefetchStudiesTab } from '../../navigation/prefetch'
import type { PageMeta } from '../../types'
import type { PlanView } from '../../navigation/router'

const loadDashboard = () =>
  import('../dashboard/Dashboard').then((module) => ({ default: module.Dashboard }))

const loadCurriculum = () =>
  import('../curriculum/CurriculumWorkspace').then((module) => ({
    default: module.CurriculumWorkspace
  }))

const loadFlashcards = () =>
  import('../flashcards/FlashcardsWorkspace').then((module) => ({
    default: module.FlashcardsWorkspace
  }))

export type StudiesTab = 'dashboard' | 'plan' | 'flashcards'

type Props = {
  initialTab?: StudiesTab
  initialItemId?: string
  initialView?: PlanView
  onViewChange?: (view: PlanView) => void
  username: string
  theme: 'dark' | 'light'
  pages: PageMeta[]
  onTheme: () => void
  onSettings: () => void
  onLibrary: () => void
  onChat: () => void
  onGraph: () => void
  onOpenNote: (id: string) => void
  onTabChange?: (tab: StudiesTab) => void
}

export function StudiesWorkspace({
  initialTab = 'dashboard',
  initialItemId,
  initialView,
  onViewChange,
  username,
  theme,
  pages,
  onTheme,
  onSettings,
  onLibrary,
  onChat,
  onGraph,
  onOpenNote,
  onTabChange
}: Props) {
  const firstTab: StudiesTab = initialItemId ? 'plan' : initialTab
  const [tab, setTab] = useState<StudiesTab>(firstTab)
  const [mountedTabs, setMountedTabs] = useState<Set<StudiesTab>>(() => new Set([firstTab]))
  const [curriculumItemId, setCurriculumItemId] = useState<string | undefined>(initialItemId)

  const activateTab = (next: StudiesTab) => {
    setTab(next)
    setMountedTabs((prev) => {
      if (prev.has(next)) return prev
      const copy = new Set(prev)
      copy.add(next)
      return copy
    })
  }

  useEffect(() => {
    if (initialItemId) {
      setCurriculumItemId(initialItemId)
      activateTab('plan')
    } else if (initialTab) {
      activateTab(initialTab)
    }
  }, [initialTab, initialItemId])

  const switchTab = (next: StudiesTab, itemId?: string) => {
    setCurriculumItemId(itemId)
    activateTab(next)
    onTabChange?.(next)
  }

  const subbar = (
    <div className="studies-subbar" role="region" aria-label="Modo de Estudos">
      <div className="studies-subbar-inner">
        <div className="studies-subbar-title">
          <GraduationCap size={16} aria-hidden="true" />
          <strong>Estudos</strong>
          <span className="studies-subbar-badge">Plugin</span>
        </div>
        <div className="hub-tabs" role="tablist" aria-label="Abas de Estudos">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'dashboard'}
            className={`hub-tab ${tab === 'dashboard' ? 'active' : ''}`}
            onMouseEnter={() => prefetchStudiesTab('dashboard')}
            onFocus={() => prefetchStudiesTab('dashboard')}
            onClick={() => switchTab('dashboard')}
          >
            <Gauge size={15} aria-hidden="true" /> Painel &amp; Metas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'plan'}
            className={`hub-tab ${tab === 'plan' ? 'active' : ''}`}
            onMouseEnter={() => prefetchStudiesTab('plan')}
            onFocus={() => prefetchStudiesTab('plan')}
            onClick={() => switchTab('plan')}
          >
            <GraduationCap size={15} aria-hidden="true" /> Planejamento &amp; Trilhas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'flashcards'}
            className={`hub-tab ${tab === 'flashcards' ? 'active' : ''}`}
            onMouseEnter={() => prefetchStudiesTab('flashcards')}
            onFocus={() => prefetchStudiesTab('flashcards')}
            onClick={() => switchTab('flashcards')}
          >
            <WalletCards size={15} aria-hidden="true" /> Flashcards
          </button>
        </div>
      </div>
    </div>
  )

  return (
    <div className="studies-hub-shell">
      <div className="studies-hub-body">
        {mountedTabs.has('dashboard') && (
          <div
            className="studies-tab-pane"
            role="tabpanel"
            aria-label="Painel e Metas"
            hidden={tab !== 'dashboard'}
          >
            <AsyncFeature
              loader={loadDashboard}
              label="Estudos · Painel"
              onExit={onLibrary}
            >
              {(Dashboard) => (
                <Dashboard
                  username={username}
                  theme={theme}
                  pages={pages}
                  onTheme={onTheme}
                  onSettings={onSettings}
                  onLegacy={onLibrary}
                  onCurriculum={(id) => switchTab('plan', id)}
                  onChat={onChat}
                  onFlashcards={() => switchTab('flashcards')}
                  onGraph={onGraph}
                  onOpenPage={onOpenNote}
                  studiesSubbar={subbar}
                />
              )}
            </AsyncFeature>
          </div>
        )}

        {mountedTabs.has('plan') && (
          <div
            className="studies-tab-pane"
            role="tabpanel"
            aria-label="Planejamento e Trilhas"
            hidden={tab !== 'plan'}
          >
            <AsyncFeature
              loader={loadCurriculum}
              label="Estudos · Planejamento"
              onExit={() => switchTab('dashboard')}
            >
              {(CurriculumWorkspace) => (
                <CurriculumWorkspace
                  initialItemId={curriculumItemId}
                  initialView={initialView}
                  onViewChange={onViewChange}
                  username={username}
                  theme={theme}
                  onTheme={onTheme}
                  onSettings={onSettings}
                  onExit={onLibrary}
                  onDashboard={() => switchTab('dashboard')}
                  onChat={onChat}
                  onFlashcards={() => switchTab('flashcards')}
                  onGraph={onGraph}
                  onOpenNote={onOpenNote}
                  studiesSubbar={subbar}
                />
              )}
            </AsyncFeature>
          </div>
        )}

        {mountedTabs.has('flashcards') && (
          <div
            className="studies-tab-pane"
            role="tabpanel"
            aria-label="Flashcards"
            hidden={tab !== 'flashcards'}
          >
            <AsyncFeature
              loader={loadFlashcards}
              label="Estudos · Flashcards"
              onExit={() => switchTab('dashboard')}
            >
              {(FlashcardsWorkspace) => (
                <FlashcardsWorkspace
                  theme={theme}
                  pages={pages}
                  onTheme={onTheme}
                  onSettings={onSettings}
                  onLibrary={onLibrary}
                  onCurriculum={() => switchTab('plan')}
                  onDashboard={() => switchTab('dashboard')}
                  onChat={onChat}
                  onGraph={onGraph}
                  onOpenNote={onOpenNote}
                  studiesSubbar={subbar}
                />
              )}
            </AsyncFeature>
          </div>
        )}
      </div>
    </div>
  )
}

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react'
import { Bot, MessageSquare, PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import { useAI } from '../features/ai/AIContext'
import { useCatChat } from '../features/chat/ChatContext'
import { HeaderShortcutsButton, HeaderStudyAIStatus } from './SidebarTools'

const DEFAULT_LEFT_WIDTH = 274
const MIN_LEFT_WIDTH = 220
const MAX_LEFT_WIDTH = 420

const DEFAULT_RIGHT_WIDTH = 380
const MIN_RIGHT_WIDTH = 300
const MAX_RIGHT_WIDTH = 540

const STORAGE_COLLAPSED_KEY = 'catstudy-left-collapsed'
const STORAGE_LEFT_WIDTH_KEY = 'catstudy-left-width'
const STORAGE_RIGHT_WIDTH_KEY = 'catstudy-right-width'

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.round(value)))

function readStoredNumber(key: string, fallback: number, min: number, max: number) {
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return fallback
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? clamp(parsed, min, max) : fallback
  } catch {
    return fallback
  }
}

function readStoredBoolean(key: string, fallback: boolean) {
  try {
    const raw = sessionStorage.getItem(key)
    if (raw === 'true') return true
    if (raw === 'false') return false
    return fallback
  } catch {
    return fallback
  }
}

type ResizingSide = 'left' | 'right' | null

type WorkspaceLayoutContextValue = {
  leftCollapsed: boolean
  setLeftCollapsed: (collapsed: boolean) => void
  toggleLeft: () => void
  leftWidth: number
  setLeftWidth: (width: number) => void
  resetLeftWidth: () => void
  rightWidth: number
  setRightWidth: (width: number) => void
  resetRightWidth: () => void
  resizing: ResizingSide
  setResizing: (side: ResizingSide) => void
}

const WorkspaceLayoutContext = createContext<WorkspaceLayoutContextValue | null>(null)

export function useWorkspaceLayout() {
  const context = useContext(WorkspaceLayoutContext)
  if (!context) {
    throw new Error('WorkspaceLayoutProvider ausente')
  }
  return context
}

export function WorkspaceLayout({ children }: { children: ReactNode }) {
  const [leftCollapsed, setLeftCollapsedState] = useState(() =>
    readStoredBoolean(STORAGE_COLLAPSED_KEY, false)
  )
  const [leftWidth, setLeftWidthState] = useState(() =>
    readStoredNumber(STORAGE_LEFT_WIDTH_KEY, DEFAULT_LEFT_WIDTH, MIN_LEFT_WIDTH, MAX_LEFT_WIDTH)
  )
  const [rightWidth, setRightWidthState] = useState(() =>
    readStoredNumber(STORAGE_RIGHT_WIDTH_KEY, DEFAULT_RIGHT_WIDTH, MIN_RIGHT_WIDTH, MAX_RIGHT_WIDTH)
  )
  const [resizing, setResizing] = useState<ResizingSide>(null)

  const setLeftCollapsed = useCallback((next: boolean) => {
    setLeftCollapsedState(next)
    try {
      sessionStorage.setItem(STORAGE_COLLAPSED_KEY, String(next))
    } catch {}
  }, [])

  const toggleLeft = useCallback(() => {
    setLeftCollapsedState((prev) => {
      const next = !prev
      try {
        sessionStorage.setItem(STORAGE_COLLAPSED_KEY, String(next))
      } catch {}
      return next
    })
  }, [])

  const setLeftWidth = useCallback((width: number) => {
    const next = clamp(width, MIN_LEFT_WIDTH, MAX_LEFT_WIDTH)
    setLeftWidthState(next)
    try {
      sessionStorage.setItem(STORAGE_LEFT_WIDTH_KEY, String(next))
    } catch {}
  }, [])

  const resetLeftWidth = useCallback(() => {
    setLeftWidthState(DEFAULT_LEFT_WIDTH)
    try {
      sessionStorage.removeItem(STORAGE_LEFT_WIDTH_KEY)
    } catch {}
  }, [])

  const setRightWidth = useCallback((width: number) => {
    const next = clamp(width, MIN_RIGHT_WIDTH, MAX_RIGHT_WIDTH)
    setRightWidthState(next)
    try {
      sessionStorage.setItem(STORAGE_RIGHT_WIDTH_KEY, String(next))
    } catch {}
  }, [])

  const resetRightWidth = useCallback(() => {
    setRightWidthState(DEFAULT_RIGHT_WIDTH)
    try {
      sessionStorage.removeItem(STORAGE_RIGHT_WIDTH_KEY)
    } catch {}
  }, [])

  useEffect(() => {
    document.documentElement.style.setProperty('--sidebar-width', `${leftWidth}px`)
    document.documentElement.style.setProperty('--assistant-width', `${rightWidth}px`)
  }, [leftWidth, rightWidth])

  useEffect(() => {
    if (!resizing) return
    document.body.classList.add('is-resizing-panels')
    return () => {
      document.body.classList.remove('is-resizing-panels')
    }
  }, [resizing])

  const value: WorkspaceLayoutContextValue = {
    leftCollapsed,
    setLeftCollapsed,
    toggleLeft,
    leftWidth,
    setLeftWidth,
    resetLeftWidth,
    rightWidth,
    setRightWidth,
    resetRightWidth,
    resizing,
    setResizing
  }

  return <WorkspaceLayoutContext.Provider value={value}>{children}</WorkspaceLayoutContext.Provider>
}

export function AppShell({
  className = '',
  children
}: {
  className?: string
  children: ReactNode
}) {
  const { leftCollapsed, resizing } = useWorkspaceLayout()
  const ai = useAI()
  const chat = useCatChat()
  const classes = [
    'app-shell',
    'workspace-shell',
    leftCollapsed ? 'is-left-collapsed' : '',
    ai.open || chat.lateralOpen ? 'is-right-open' : '',
    resizing ? 'is-resizing' : '',
    className
  ]
    .filter(Boolean)
    .join(' ')

  return <div className={classes}>{children}</div>
}

export function Workspace({
  className = '',
  children
}: {
  className?: string
  children: ReactNode
}) {
  const classes = ['workspace', className].filter(Boolean).join(' ')
  return <div className={classes}>{children}</div>
}

export function LeftPanelToggle() {
  const { leftCollapsed, toggleLeft } = useWorkspaceLayout()
  const label = leftCollapsed ? 'Expandir painel lateral' : 'Recolher painel lateral'
  return (
    <button
      type="button"
      className={`icon-btn desktop-only workspace-panel-toggle ${!leftCollapsed ? 'active-panel-toggle' : ''}`}
      aria-label={label}
      title={`${label} (Alt+Shift+B)`}
      aria-controls="app-sidebar"
      aria-expanded={!leftCollapsed}
      onClick={toggleLeft}
    >
      {leftCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
    </button>
  )
}

export function AssistantPanelToggle() {
  const ai = useAI()
  const isLocal = ai.info?.settings.mode === 'LOCAL_SERVER'
  return (
    <>
      <HeaderShortcutsButton />
      <HeaderStudyAIStatus />
      <button
        type="button"
        className={`icon-btn workspace-panel-toggle ${ai.open ? 'active-action' : ''}`}
        aria-label="Alternar painel de IA"
        title="CatStudy AI (Alt+Shift+I)"
        aria-expanded={ai.open}
        onClick={() => ai.setOpen(!ai.open)}
      >
        <Bot size={18} />
        {isLocal && <span className="ai-active-dot" aria-hidden="true" />}
      </button>
    </>
  )
}

export function CatChatToggle() {
  const chat = useCatChat()
  const isLocal = chat.info?.settings.mode === 'LOCAL_SERVER' && chat.info.settings.consent
  return (
    <button
      type="button"
      className={`icon-btn workspace-panel-toggle ${chat.lateralOpen ? 'active-action' : ''}`}
      aria-label="Alternar Cat Chat lateral"
      title="Cat Chat lateral (Alt+Shift+C)"
      aria-expanded={chat.lateralOpen}
      onClick={chat.toggleLateral}
    >
      <MessageSquare size={18} />
      {isLocal && <span className="ai-active-dot" aria-hidden="true" />}
    </button>
  )
}

export function PanelResizer({ side }: { side: 'left' | 'right' }) {
  const {
    leftCollapsed,
    leftWidth,
    setLeftWidth,
    setLeftCollapsed,
    resetLeftWidth,
    rightWidth,
    setRightWidth,
    resetRightWidth,
    resizing,
    setResizing
  } = useWorkspaceLayout()
  const startRef = useRef<{ startX: number; startWidth: number } | null>(null)

  if (side === 'left' && leftCollapsed) return null

  const isLeft = side === 'left'
  const currentWidth = isLeft ? leftWidth : rightWidth
  const min = isLeft ? MIN_LEFT_WIDTH : MIN_RIGHT_WIDTH
  const max = isLeft ? MAX_LEFT_WIDTH : MAX_RIGHT_WIDTH

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    startRef.current = { startX: event.clientX, startWidth: currentWidth }
    setResizing(side)
  }

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!startRef.current) return
    const delta = event.clientX - startRef.current.startX
    if (isLeft) {
      const next = startRef.current.startWidth + delta
      if (next < 140) {
        startRef.current = null
        setResizing(null)
        setLeftCollapsed(true)
        return
      }
      setLeftWidth(next)
    } else {
      const next = startRef.current.startWidth - delta
      setRightWidth(next)
    }
  }

  const finishResize = () => {
    if (!startRef.current) return
    startRef.current = null
    setResizing(null)
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? 32 : 16
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      if (isLeft) setLeftWidth(currentWidth - step)
      else setRightWidth(currentWidth + step)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      if (isLeft) setLeftWidth(currentWidth + step)
      else setRightWidth(currentWidth - step)
    } else if (event.key === 'Home') {
      event.preventDefault()
      if (isLeft) resetLeftWidth()
      else resetRightWidth()
    }
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={isLeft ? 'Redimensionar painel lateral' : 'Redimensionar painel de IA'}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={currentWidth}
      tabIndex={0}
      className={`panel-resizer panel-resizer-${side} ${resizing === side ? 'is-dragging' : ''}`}
      title="Arraste para redimensionar · Duplo clique para restaurar largura padrão"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishResize}
      onPointerCancel={finishResize}
      onDoubleClick={() => (isLeft ? resetLeftWidth() : resetRightWidth())}
      onKeyDown={handleKeyDown}
    />
  )
}

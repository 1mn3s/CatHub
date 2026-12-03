import { ResponsiveActions } from '../../components/ActionMenu'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  HelpCircle,
  Link2,
  List,
  MapPin,
  Moon,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  Settings2,
  Sun,
  Trash2,
  X
} from 'lucide-react'
import { api } from '../../api'
import { HeaderNav } from '../../components/AppSidebar'
import { SidebarTools } from '../../components/SidebarTools'
import { Dialog } from '../../components/Dialog'
import { Logo } from '../../components/Logo'

type CalendarProvider = 'google' | 'outlook' | 'apple' | 'ical'

type CalendarFeed = {
  id: string
  name: string
  provider: CalendarProvider
  url: string
  color: string
  enabled: boolean
  lastSyncedAt: string | null
  lastError: string | null
  eventCount: number
}

type CalendarEvent = {
  id: string
  feedId: string
  feedName: string
  feedColor: string
  feedProvider: CalendarProvider
  uid: string
  title: string
  description: string
  location: string
  url: string
  startAt: string
  endAt: string
  allDay: boolean
  status: string
  recurrenceRule: string | null
}

type Props = {
  theme: 'light' | 'dark'
  onTheme: () => void
  onSettings: () => void
  onLibrary: () => void
  onCurriculum: () => void
  onDashboard: () => void
  onChat: () => void
  onFlashcards: () => void
  onGraph: () => void
  onPlugins: () => void
  onFinance: () => void
}

const PROVIDER_LABELS: Record<CalendarProvider, string> = {
  google: 'Google Agenda',
  outlook: 'Outlook',
  apple: 'Apple iCloud',
  ical: 'Link iCal (.ics)'
}

const FEED_COLORS = ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ec4899', '#06b6d4', '#ef4444']
const WEEKDAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const AUTO_SYNC_STALE_MS = 30 * 60 * 1000

function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function eventDayKey(ev: CalendarEvent): string {
  if (ev.allDay) return ev.startAt.slice(0, 10)
  return dayKey(new Date(ev.startAt))
}

function formatTimeRange(ev: CalendarEvent): string {
  if (ev.allDay) return 'Dia inteiro'
  const fmt = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return `${fmt.format(new Date(ev.startAt))} – ${fmt.format(new Date(ev.endAt))}`
}

function formatMonthTitle(date: Date): string {
  const raw = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' }).format(date)
  return raw ? raw[0].toUpperCase() + raw.slice(1) : raw
}

function formatFullDay(isoKey: string): string {
  const [y, m, d] = isoKey.split('-').map(Number)
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: '2-digit',
    month: 'long'
  }).format(new Date(y, m - 1, d))
}

function formatSyncTime(iso: string | null): string {
  if (!iso) return 'Ainda não sincronizada'
  try {
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

export function CalendarWorkspace({
  theme,
  onTheme,
  onSettings,
  onLibrary,
  onCurriculum,
  onDashboard,
  onChat,
  onFlashcards,
  onGraph,
  onPlugins,
  onFinance
}: Props) {
  const [feeds, setFeeds] = useState<CalendarFeed[]>([])
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [syncingId, setSyncingId] = useState<string | null>(null)
  const [syncingAll, setSyncingAll] = useState(false)
  const [error, setError] = useState('')

  const [view, setView] = useState<'month' | 'week' | 'list'>('month')
  const [cursor, setCursor] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })
  const [selectedFeedFilter, setSelectedFeedFilter] = useState<string>('')
  const [search, setSearch] = useState('')
  const [selectedEvent, setSelectedEvent] = useState<CalendarEvent | null>(null)

  const [addOpen, setAddOpen] = useState(false)
  const [showGoogleHelp, setShowGoogleHelp] = useState(true)
  const [newName, setNewName] = useState('')
  const [newProvider, setNewProvider] = useState<CalendarProvider>('google')
  const [newUrl, setNewUrl] = useState('')
  const [newColor, setNewColor] = useState(FEED_COLORS[0])
  const [adding, setAdding] = useState(false)

  const range = useMemo(() => {
    const from = new Date(cursor.getFullYear(), cursor.getMonth() - 1, 20)
    const to = new Date(cursor.getFullYear(), cursor.getMonth() + 2, 10)
    return { from: from.toISOString(), to: to.toISOString() }
  }, [cursor])

  const loadRequestRef = useRef(0)
  const loadData = useCallback(async (silent = false) => {
    const request = ++loadRequestRef.current
    if (!silent) setLoading(true)
    setError('')
    try {
      const qs = new URLSearchParams({ from: range.from, to: range.to })
      if (selectedFeedFilter) qs.set('feedId', selectedFeedFilter)
      if (search.trim()) qs.set('q', search.trim())
      const [feedsRes, eventsRes] = await Promise.all([
        api<{ feeds: CalendarFeed[] }>('/calendar/feeds'),
        api<{ events: CalendarEvent[] }>(`/calendar/events?${qs.toString()}`)
      ])
      if (request !== loadRequestRef.current) return
      setFeeds(feedsRes.feeds || [])
      setEvents(eventsRes.events || [])
    } catch (err) {
      if (request === loadRequestRef.current) setError(err instanceof Error ? err.message : 'Erro ao carregar agendas.')
    } finally {
      if (request === loadRequestRef.current) setLoading(false)
    }
  }, [range.from, range.to, selectedFeedFilter, search])

  const autoSyncedRef = useRef(false)
  const mountedRef = useRef(false)
  const loadDataRef = useRef(loadData)

  useEffect(() => {
    loadDataRef.current = loadData
  }, [loadData])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      loadRequestRef.current++
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  // Auto-sync enabled feeds silently if any hasn't synced in the last 30 minutes
  useEffect(() => {
    if (loading || autoSyncedRef.current || feeds.length === 0) return
    const nowMs = Date.now()
    const hasStaleFeed = feeds.some((feed) => {
      if (!feed.enabled) return false
      if (!feed.lastSyncedAt) return true
      const syncedAt = Date.parse(feed.lastSyncedAt)
      return Number.isNaN(syncedAt) || nowMs - syncedAt > AUTO_SYNC_STALE_MS
    })
    if (!hasStaleFeed) {
      autoSyncedRef.current = true
      return
    }
    autoSyncedRef.current = true
    setSyncingAll(true)
    void api('/calendar/sync-all', { method: 'POST' })
      .then(() => {
        if (mountedRef.current) return loadDataRef.current(true)
      })
      .catch(() => {
        // Silent background refresh; manual sync button still shows errors if needed
      })
      .finally(() => {
        if (mountedRef.current) setSyncingAll(false)
      })
  }, [loading, feeds])

  const handleAddFeed = async (e: React.FormEvent) => {
    e.preventDefault()
    setAdding(true)
    setError('')
    try {
      const res = await api<{ feed: CalendarFeed; imported: number }>('/calendar/feeds', {
        method: 'POST',
        body: JSON.stringify({
          name: newName.trim(),
          provider: newProvider,
          url: newUrl.trim(),
          color: newColor
        })
      })
      setNewName('')
      setNewUrl('')
      setAddOpen(false)
      if (res.feed.lastError) {
        setError(`Agenda adicionada, mas a sincronização falhou: ${res.feed.lastError}`)
      }
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível adicionar a agenda.')
    } finally {
      setAdding(false)
    }
  }

  const handleSyncFeed = async (feedId: string) => {
    setSyncingId(feedId)
    setError('')
    try {
      const res = await api<{ feed: CalendarFeed }>(`/calendar/feeds/${feedId}/sync`, {
        method: 'POST'
      })
      if (res.feed.lastError) setError(res.feed.lastError)
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha na sincronização.')
    } finally {
      setSyncingId(null)
    }
  }

  const handleSyncAll = async () => {
    setSyncingAll(true)
    setError('')
    try {
      await api('/calendar/sync-all', { method: 'POST' })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao sincronizar agendas.')
    } finally {
      setSyncingAll(false)
    }
  }

  const handleToggleFeed = async (feed: CalendarFeed) => {
    try {
      await api(`/calendar/feeds/${feed.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !feed.enabled })
      })
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível atualizar a agenda.')
    }
  }

  const handleDeleteFeed = async (feedId: string) => {
    try {
      await api(`/calendar/feeds/${feedId}`, { method: 'DELETE' })
      if (selectedFeedFilter === feedId) setSelectedFeedFilter('')
      await loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível remover a agenda.')
    }
  }

  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>()
    for (const ev of events) {
      const key = eventDayKey(ev)
      const list = map.get(key) ?? []
      list.push(ev)
      map.set(key, list)
    }
    return map
  }, [events])

  const monthCells = useMemo(() => {
    const year = cursor.getFullYear()
    const month = cursor.getMonth()
    const firstDay = new Date(year, month, 1)
    const startOffset = firstDay.getDay()
    const gridStart = new Date(year, month, 1 - startOffset)
    return Array.from({ length: 42 }, (_, idx) => {
      const d = new Date(gridStart.getFullYear(), gridStart.getMonth(), gridStart.getDate() + idx)
      return {
        date: d,
        key: dayKey(d),
        inMonth: d.getMonth() === month
      }
    })
  }, [cursor])

  const weekCells = useMemo(() => {
    const base = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate())
    const start = new Date(base.getFullYear(), base.getMonth(), base.getDate() - base.getDay())
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
      return { date: d, key: dayKey(d) }
    })
  }, [cursor])

  const groupedListDays = useMemo(() => {
    const todayStr = dayKey(new Date())
    const keys = [...eventsByDay.keys()].sort()
    const upcoming = keys.filter((k) => k >= todayStr)
    return (upcoming.length > 0 ? upcoming : keys).slice(0, 45)
  }, [eventsByDay])

  const todayKey = dayKey(new Date())

  const movePeriod = (dir: -1 | 1) => {
    if (view === 'week') {
      setCursor((prev) => new Date(prev.getFullYear(), prev.getMonth(), prev.getDate() + dir * 7))
    } else {
      setCursor((prev) => new Date(prev.getFullYear(), prev.getMonth() + dir, 1))
    }
  }

  return (
    <div className="hub-shell">
      <header className="hub-topbar">
        <div className="hub-topbar-left">
          <Logo compact />
          <HeaderNav
            active="calendar"
            onLibrary={onLibrary}
            onCurriculum={onCurriculum}
            onDashboard={onDashboard}
            onChat={onChat}
            onFlashcards={onFlashcards}
            onGraph={onGraph}
            onPlugins={onPlugins}
            onFinance={onFinance}
            onCalendar={() => {}}
          />
        </div>
        <ResponsiveActions className="hub-topbar-right">
          <button
            type="button"
            className="hub-btn sm"
            disabled={syncingAll || feeds.length === 0}
            onClick={() => void handleSyncAll()}
          >
            <RefreshCw size={15} className={syncingAll ? 'spin' : ''} />
            {syncingAll ? 'Sincronizando…' : 'Sincronizar'}
          </button>
          <button
            type="button"
            className="hub-btn primary sm"
            onClick={() => setAddOpen(true)}
          >
            <Plus size={15} /> Conectar agenda
          </button>
          <SidebarTools />
          <button
            type="button"
            className="icon-btn header-icon-btn"
            aria-label="Alternar tema"
            onClick={onTheme}
          >
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <button
            type="button"
            className="icon-btn header-icon-btn"
            aria-label="Configurações"
            onClick={onSettings}
          >
            <Settings2 size={19} />
          </button>
        </ResponsiveActions>
      </header>

      <main className="hub-body" id="main-content">
        <div className="hub-container">
          <section className="hub-hero">
            <div>
              <span className="hub-eyebrow">
                <CalendarDays size={14} /> Plugin · Integração iCal
              </span>
              <h1>
                Agenda Conectada
                <span className="hub-badge accent">
                  <Eye size={12} /> Somente leitura
                </span>
              </h1>
              <p>
                Receba automaticamente compromissos do Google Agenda, Outlook, Apple iCloud ou
                qualquer link <code>.ics</code> sem alterar sua agenda original.
              </p>
            </div>
            <div className="hub-tabs" role="tablist" aria-label="Visualização da agenda">
              <button
                type="button"
                role="tab"
                aria-selected={view === 'month'}
                className={`hub-tab ${view === 'month' ? 'active' : ''}`}
                onClick={() => setView('month')}
              >
                <CalendarDays size={15} /> Mês
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === 'week'}
                className={`hub-tab ${view === 'week' ? 'active' : ''}`}
                onClick={() => {
                  setCursor(new Date())
                  setView('week')
                }}
              >
                <Clock size={15} /> Semana
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={view === 'list'}
                className={`hub-tab ${view === 'list' ? 'active' : ''}`}
                onClick={() => setView('list')}
              >
                <List size={15} /> Próximos
              </button>
            </div>
          </section>

          {error && (
            <div className="hub-alert" role="alert">
              {error}
            </div>
          )}

          <div className="cal-layout">
            <aside className="hub-card">
              <div className="hub-card-head">
                <h2>
                  <Link2 size={16} /> Fontes ({feeds.length})
                </h2>
                <button
                  type="button"
                  className="hub-btn sm"
                  onClick={() => setAddOpen(true)}
                >
                  <Plus size={14} /> Link
                </button>
              </div>

              {feeds.length === 0 ? (
                <div className="hub-empty" style={{ padding: '20px 8px' }}>
                  <CalendarDays size={28} />
                  <p style={{ margin: 0, fontSize: '0.86rem' }}>
                    Nenhuma agenda conectada ainda. Cole o link secreto iCal (<code>.ics</code>) do
                    Google Agenda para começar.
                  </p>
                  <button
                    type="button"
                    className="hub-btn primary sm"
                    onClick={() => setAddOpen(true)}
                  >
                    <Plus size={14} /> Conectar Google Agenda
                  </button>
                </div>
              ) : (
                <div className="cal-feeds-list">
                  {selectedFeedFilter && (
                    <button
                      type="button"
                      className="hub-btn sm"
                      onClick={() => setSelectedFeedFilter('')}
                    >
                      Mostrar todas as agendas
                    </button>
                  )}
                  {feeds.map((feed) => (
                    <div key={feed.id} className="cal-feed-item">
                      <div className="cal-feed-top">
                        <button
                          type="button"
                          className="cal-feed-title"
                          style={{
                            background: 'none',
                            border: 0,
                            padding: 0,
                            color: 'var(--text)',
                            cursor: 'pointer'
                          }}
                          title="Filtrar apenas esta agenda"
                          onClick={() =>
                            setSelectedFeedFilter((prev) => (prev === feed.id ? '' : feed.id))
                          }
                        >
                          <span className="cal-dot" style={{ background: feed.color }} />
                          <span>{feed.name}</span>
                        </button>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={feed.enabled}
                          aria-label={`Exibir ${feed.name}`}
                          className={`hub-switch ${feed.enabled ? 'on' : ''}`}
                          onClick={() => void handleToggleFeed(feed)}
                        />
                      </div>

                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontSize: '0.76rem',
                          color: 'var(--muted)'
                        }}
                      >
                        <span>
                          {PROVIDER_LABELS[feed.provider]} · {feed.eventCount} eventos
                        </span>
                      </div>

                      <div style={{ fontSize: '0.74rem', color: 'var(--muted)' }}>
                        Sinc.: {formatSyncTime(feed.lastSyncedAt)}
                      </div>

                      {feed.lastError && (
                        <div
                          style={{
                            fontSize: '0.75rem',
                            color: 'var(--danger)',
                            display: 'flex',
                            gap: 5,
                            alignItems: 'flex-start'
                          }}
                        >
                          <AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />
                          <span>{feed.lastError}</span>
                        </div>
                      )}

                      <div className="hub-actions" style={{ justifyContent: 'space-between' }}>
                        <button
                          type="button"
                          className="hub-btn sm"
                          disabled={syncingId === feed.id}
                          onClick={() => void handleSyncFeed(feed.id)}
                        >
                          <RefreshCw
                            size={13}
                            className={syncingId === feed.id ? 'spin' : ''}
                          />
                          Atualizar
                        </button>
                        <button
                          type="button"
                          className="hub-btn sm danger-ghost"
                          aria-label={`Remover ${feed.name}`}
                          onClick={() => void handleDeleteFeed(feed.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </aside>

            <section className="hub-card">
              <div className="hub-card-head" style={{ flexWrap: 'wrap' }}>
                <div className="hub-actions">
                  <button
                    type="button"
                    className="hub-btn sm"
                    aria-label="Período anterior"
                    onClick={() => movePeriod(-1)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    className="hub-btn sm"
                    onClick={() => {
                      const now = new Date()
                      setCursor(
                        view === 'week' ? now : new Date(now.getFullYear(), now.getMonth(), 1)
                      )
                    }}
                  >
                    Hoje
                  </button>
                  <button
                    type="button"
                    className="hub-btn sm"
                    aria-label="Próximo período"
                    onClick={() => movePeriod(1)}
                  >
                    <ChevronRight size={16} />
                  </button>
                  <strong style={{ marginLeft: 4 }}>
                    {formatMonthTitle(cursor)}
                  </strong>
                </div>

                <div className="hub-actions">
                  <div style={{ position: 'relative' }}>
                    <Search
                      size={15}
                      style={{
                        position: 'absolute',
                        left: 10,
                        top: 11,
                        color: 'var(--muted)'
                      }}
                    />
                    <input
                      className="fin-input"
                      style={{ paddingLeft: 32, width: 210 }}
                      placeholder="Buscar evento ou local…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              {loading && events.length === 0 ? (
                <div className="hub-empty">Carregando compromissos…</div>
              ) : view === 'month' ? (
                <div className="cal-month-grid">
                  {WEEKDAYS.map((wd) => (
                    <div key={wd} className="cal-weekday">
                      {wd}
                    </div>
                  ))}
                  {monthCells.map((cell) => {
                    const dayEvents = eventsByDay.get(cell.key) ?? []
                    return (
                      <div
                        key={cell.key}
                        className={`cal-day-cell ${cell.inMonth ? '' : 'outside'} ${cell.key === todayKey ? 'today' : ''}`}
                      >
                        <span className="cal-day-num">{cell.date.getDate()}</span>
                        {dayEvents.slice(0, 3).map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            className="cal-event-pill"
                            style={{ ['--ev-color' as string]: ev.feedColor }}
                            title={`${ev.title} (${formatTimeRange(ev)})`}
                            onClick={() => setSelectedEvent(ev)}
                          >
                            {!ev.allDay && `${new Date(ev.startAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} `}
                            {ev.title}
                          </button>
                        ))}
                        {dayEvents.length > 3 && (
                          <span style={{ fontSize: '0.7rem', color: 'var(--muted)', paddingLeft: 4 }}>
                            +{dayEvents.length - 3} mais
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : view === 'week' ? (
                <div className="cal-month-grid">
                  {weekCells.map((cell) => (
                    <div key={`h-${cell.key}`} className="cal-weekday">
                      {WEEKDAYS[cell.date.getDay()]} · {cell.date.getDate()}
                    </div>
                  ))}
                  {weekCells.map((cell) => {
                    const dayEvents = eventsByDay.get(cell.key) ?? []
                    return (
                      <div
                        key={cell.key}
                        className={`cal-day-cell ${cell.key === todayKey ? 'today' : ''}`}
                        style={{ minHeight: 280 }}
                      >
                        {dayEvents.length === 0 ? (
                          <span style={{ fontSize: '0.75rem', color: 'var(--muted)' }}>Livre</span>
                        ) : (
                          dayEvents.map((ev) => (
                            <button
                              key={ev.id}
                              type="button"
                              className="cal-event-pill"
                              style={{
                                ['--ev-color' as string]: ev.feedColor,
                                whiteSpace: 'normal',
                                padding: '5px 7px'
                              }}
                              onClick={() => setSelectedEvent(ev)}
                            >
                              <div style={{ fontWeight: 700 }}>{ev.title}</div>
                              <div style={{ fontSize: '0.68rem', opacity: 0.85 }}>
                                {formatTimeRange(ev)}
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    )
                  })}
                </div>
              ) : groupedListDays.length === 0 ? (
                <div className="hub-empty">
                  <CalendarDays size={32} />
                  <strong>Nenhum evento encontrado neste período</strong>
                  <span>Conecte uma agenda iCal ou navegue para outro mês.</span>
                </div>
              ) : (
                <div>
                  {groupedListDays.map((day) => {
                    const dayEvents = eventsByDay.get(day) ?? []
                    return (
                      <div key={day} className="cal-list-group">
                        <div className="cal-list-day">
                          {formatFullDay(day)} {day === todayKey ? '· Hoje' : ''}
                        </div>
                        {dayEvents.map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            className="cal-list-item"
                            style={{ ['--ev-color' as string]: ev.feedColor }}
                            onClick={() => setSelectedEvent(ev)}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontWeight: 650, fontSize: '0.92rem' }}>{ev.title}</div>
                              <div
                                style={{
                                  fontSize: '0.8rem',
                                  color: 'var(--muted)',
                                  display: 'flex',
                                  flexWrap: 'wrap',
                                  gap: 10,
                                  marginTop: 3
                                }}
                              >
                                <span>{formatTimeRange(ev)}</span>
                                <span>· {ev.feedName}</span>
                                {ev.location && <span>· {ev.location}</span>}
                              </div>
                            </div>
                            {ev.recurrenceRule && (
                              <span className="hub-badge">
                                <Repeat size={12} /> Recorrente
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </main>

      {addOpen && (
        <Dialog labelledBy="add-feed-title" className="settings-modal" onClose={() => setAddOpen(false)}>
          <div className="modal-heading">
            <h2 id="add-feed-title">Conectar agenda externa (somente leitura)</h2>
            <button
              type="button"
              className="icon-btn"
              aria-label="Fechar"
              onClick={() => setAddOpen(false)}
            >
              <X size={18} />
            </button>
          </div>

          <form className="hub-form" onSubmit={(e) => void handleAddFeed(e)}>
            <div className="hub-form-grid">
              <label className="hub-field">
                Nome da agenda
                <input
                  required
                  placeholder="Ex.: Google Agenda · Faculdade"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                />
              </label>
              <label className="hub-field">
                Provedor
                <select
                  value={newProvider}
                  onChange={(e) => setNewProvider(e.target.value as CalendarProvider)}
                >
                  <option value="google">Google Agenda</option>
                  <option value="outlook">Outlook / Microsoft 365</option>
                  <option value="apple">Apple iCloud</option>
                  <option value="ical">Outro link iCal (.ics)</option>
                </select>
              </label>
            </div>

            <label className="hub-field">
              Link iCal (.ics ou webcal://)
              <input
                required
                type="url"
                placeholder="https://calendar.google.com/calendar/ical/.../basic.ics"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
              />
            </label>

            <div className="hub-field">
              <span>Cor de destaque</span>
              <div className="hub-actions">
                {FEED_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Cor ${color}`}
                    onClick={() => setNewColor(color)}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 999,
                      border: newColor === color ? '3px solid var(--text)' : '2px solid transparent',
                      background: color,
                      cursor: 'pointer'
                    }}
                  />
                ))}
              </div>
            </div>

            <div
              className="hub-card"
              style={{ padding: 14, background: 'var(--surface2)', fontSize: '0.83rem' }}
            >
              <button
                type="button"
                onClick={() => setShowGoogleHelp((v) => !v)}
                style={{
                  background: 'none',
                  border: 0,
                  padding: 0,
                  color: 'var(--text)',
                  fontWeight: 650,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: 'pointer'
                }}
              >
                <HelpCircle size={15} /> Como copiar o link do Google Agenda
              </button>
              {showGoogleHelp && (
                <ol style={{ margin: '8px 0 0', paddingLeft: 18, color: 'var(--muted)', lineHeight: 1.55 }}>
                  <li>Abra o Google Agenda no computador → clique nos 3 pontos da agenda → <strong>Configurações e compartilhamento</strong>.</li>
                  <li>Role até <strong>Integrar agenda</strong>.</li>
                  <li>Copie o <strong>Endereço secreto no formato iCal</strong> (termina em <code>.ics</code>) e cole acima. O CatHub apenas lê os eventos e nunca modifica sua agenda.</li>
                </ol>
              )}
            </div>

            <div className="hub-actions" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="hub-btn" onClick={() => setAddOpen(false)}>
                Cancelar
              </button>
              <button type="submit" className="hub-btn primary" disabled={adding}>
                {adding ? 'Sincronizando…' : 'Conectar e sincronizar'}
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {selectedEvent && (
        <Dialog
          labelledBy="event-detail-title"
          className="settings-modal"
          onClose={() => setSelectedEvent(null)}
        >
          <div className="modal-heading">
            <h2 id="event-detail-title">{selectedEvent.title}</h2>
            <button
              type="button"
              className="icon-btn"
              aria-label="Fechar"
              onClick={() => setSelectedEvent(null)}
            >
              <X size={18} />
            </button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="hub-actions">
              <span className="hub-badge">
                <span className="cal-dot" style={{ background: selectedEvent.feedColor }} />
                {selectedEvent.feedName}
              </span>
              <span className="hub-badge accent">
                <Eye size={12} /> Somente leitura
              </span>
              {selectedEvent.recurrenceRule && (
                <span className="hub-badge">
                  <Repeat size={12} /> Recorrente
                </span>
              )}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem' }}>
              <Clock size={16} />
              <span>
                {formatFullDay(eventDayKey(selectedEvent))} · {formatTimeRange(selectedEvent)}
              </span>
            </div>

            {selectedEvent.location && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.9rem' }}>
                <MapPin size={16} />
                <span>{selectedEvent.location}</span>
              </div>
            )}

            {selectedEvent.description && (
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: 'var(--surface2)',
                  border: '1px solid var(--border)',
                  whiteSpace: 'pre-wrap',
                  fontSize: '0.86rem',
                  color: 'var(--muted)',
                  maxHeight: 220,
                  overflow: 'auto'
                }}
              >
                {selectedEvent.description}
              </div>
            )}

            {selectedEvent.url && (
              <a
                href={selectedEvent.url}
                target="_blank"
                rel="noopener noreferrer"
                className="hub-btn sm"
                style={{ alignSelf: 'flex-start', textDecoration: 'none' }}
              >
                <ExternalLink size={14} /> Abrir link do evento
              </a>
            )}
          </div>
        </Dialog>
      )}
    </div>
  )
}

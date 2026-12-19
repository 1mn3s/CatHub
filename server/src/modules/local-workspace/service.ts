import { randomUUID } from 'node:crypto'
import { AppError } from '../../http/errors.js'
import type { WorkspaceStore } from './files.js'
import { defaultLayout, defaultPreferences, intervalDuration, widgetNames } from './model.js'
import type {
  Goals,
  Interval,
  Layout,
  LearningSnapshot,
  LibraryMetadata,
  Preferences,
  Runtime,
  StudySession,
  Task
} from './model.js'

const bad = (message: string): never => {
  throw new AppError(message, 400)
}
const conflict = (message: string): never => {
  throw new AppError(message, 409)
}
const record = (value: unknown): Record<string, any> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, any>)
    : bad('Dados inválidos')
const identifier = (value: unknown): string =>
  typeof value === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(value)
    ? value
    : bad('Identificador inválido')
const optionalId = (value: unknown) =>
  value === null || value === undefined || value === '' ? null : identifier(value)
const text = (value: unknown, max = 1000) =>
  typeof value === 'string' && value.length <= max ? value.trim() : bad('Texto inválido')
const number = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max
    ? value
    : bad('Número inválido')
const instant = (value: unknown) =>
  typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString()
    : bad('Horário inválido')
const validDay = (value: unknown) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(value + 'T12:00Z').toISOString().slice(0, 10) === value
    ? value
    : bad('Data inválida')
const sameRevision = (input: Record<string, any>, actual: { revision: number }) => {
  if (input.revision !== actual.revision)
    conflict('O registro mudou em outra aba. Atualize antes de salvar.')
}
export const LEASE_MS = 45000
function intervals(value: unknown, start: string, end: string): Interval[] {
  if (!Array.isArray(value) || value.length > 1000) bad('Intervalos inválidos')
  let previous = Date.parse(start)
  return (value as unknown[]).map((raw) => {
    const entry = record(raw),
      from = instant(entry.start),
      to = instant(entry.end)
    if (
      Date.parse(from) < previous ||
      Date.parse(to) < Date.parse(from) ||
      Date.parse(to) > Date.parse(end) ||
      Date.parse(to) - Date.parse(from) > 31 * 86400000
    )
      bad('Intervalos fora de ordem ou sobrepostos')
    previous = Date.parse(to)
    return { start: from, end: to }
  })
}
function validateSession(raw: unknown, live = false): StudySession {
  const value = record(raw)
  identifier(value.id)
  number(value.revision, 1, 1e9)
  if (
    value.version !== 1 ||
    !['manual', 'timer', 'pomodoro', 'editor'].includes(value.source) ||
    !(live ? ['running', 'paused'] : ['completed', 'interrupted']).includes(value.status)
  )
    bad('Formato de sessão inválido')
  optionalId(value.subjectId)
  optionalId(value.documentId)
  text(value.subjectTitle, 160)
  text(value.documentTitle, 160)
  text(value.note)
  const start = instant(value.startedAt),
    end = value.endedAt === null && live ? '2200-01-01T00:00:00.000Z' : instant(value.endedAt)
  if (Date.parse(start) > Date.parse(end)) bad('Horários invertidos')
  const ranges = intervals(value.intervals, start, end)
  if (
    !Number.isFinite(value.durationMs) ||
    value.durationMs < 0 ||
    (!live && value.durationMs !== intervalDuration(ranges))
  )
    bad('Duração de sessão inconsistente')
  return value as StudySession
}
export class LocalWorkspaceService {
  constructor(
    readonly store: WorkspaceStore,
    readonly now: () => number = Date.now
  ) {}
  private preferences(): Preferences {
    const value = this.store.read<Preferences>('learning/preferences.json', defaultPreferences())
    this.validatePreferences(value)
    return value
  }
  private validatePreferences(value: Preferences) {
    number(value.revision, 0, 1e9)
    number(value.idleMinutes, 1, 120)
    number(value.focusMinutes, 1, 240)
    number(value.shortBreak, 1, 60)
    number(value.longBreak, 1, 120)
    if (typeof value.trackEditing !== 'boolean' || typeof value.notifications !== 'boolean')
      bad('Preferência inválida')
    try {
      new Intl.DateTimeFormat('en', { timeZone: value.timezone }).format()
    } catch {
      bad('Fuso horário inválido')
    }
    if (
      !Array.isArray(value.thresholds) ||
      value.thresholds.length !== 3 ||
      value.thresholds.some(
        (v, i) =>
          !Number.isInteger(v) || v < 1 || v > 1440 || (i > 0 && v <= value.thresholds[i - 1])
      )
    )
      bad('Faixas de intensidade devem ser crescentes')
  }
  private parsedSessionFiles = new Map<string, { source: string; entries: StudySession[] }>()
  private parseSessionFile(file: string): StudySession[] {
    const source = this.store.text(`learning/sessions/${file}`)
    const cached = this.parsedSessionFiles.get(file)
    if (cached && cached.source === source) return cached.entries
    const entries: StudySession[] = []
    for (const line of source.split('\n').filter(Boolean)) {
      try {
        entries.push(validateSession(JSON.parse(line)))
      } catch {
        conflict(
          `Histórico inválido: ${file}. O original foi preservado; restaure o backup .bak.`
        )
      }
    }
    this.parsedSessionFiles.set(file, { source, entries })
    return entries
  }
  private history(): StudySession[] {
    const latest = new Map<string, StudySession>()
    for (const file of this.store
      .list('learning/sessions')
      .filter((file) => /^\d{4}\.jsonl$/.test(file))) {
      for (const session of this.parseSessionFile(file)) {
        const previous = latest.get(session.id)
        if (
          previous?.revision === session.revision &&
          JSON.stringify(previous) !== JSON.stringify(session)
        )
          conflict(
            `Histórico inválido: ${file}. O original foi preservado; restaure o backup .bak.`
          )
        if (!previous || session.revision > previous.revision) latest.set(session.id, session)
      }
    }
    return [...latest.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  }
  private isArchived(id: string, startedAt?: string): boolean {
    if (startedAt && /^\d{4}/.test(startedAt)) {
      const file = `${startedAt.slice(0, 4)}.jsonl`
      if (this.parseSessionFile(file).some((entry) => entry.id === id)) return true
    }
    return this.history().some((entry) => entry.id === id)
  }
  private runtime(): Runtime | null {
    const value = this.store.read<Runtime | null>('learning/runtime.json', null)
    if (value) {
      validateSession(value, true)
      identifier(value.clientToken)
      instant(value.lastHeartbeat)
      instant(value.lastActivityAt)
      if (value.openSince !== null) instant(value.openSince)
      if (value.targetMs !== null) number(value.targetMs, 60000, 240 * 60000)
    }
    return value
  }
  private archive(runtime: Runtime, status: 'completed' | 'interrupted', end: string) {
    const {
      clientToken: _client,
      openSince: _open,
      lastHeartbeat: _heart,
      lastActivityAt: _activity,
      targetMs: _target,
      reason: _reason,
      ...base
    } = runtime
    const session: StudySession = {
      ...base,
      status,
      endedAt: end,
      durationMs: intervalDuration(runtime.intervals)
    }
    if (!this.isArchived(session.id, session.startedAt)) this.append(session)
    this.store.write('learning/runtime.json', null)
    return session
  }
  private append(session: StudySession) {
    validateSession(session)
    const path = `learning/sessions/${session.startedAt.slice(0, 4)}.jsonl`
    if (this.store.appendLine) {
      this.store.appendLine(path, JSON.stringify(session))
      return
    }
    const previous = this.store.text(path)
    if (previous && !previous.endsWith('\n'))
      conflict('Histórico incompleto. Restaure o backup antes de registrar mais sessões.')
    this.store.writeText(path, previous + JSON.stringify(session) + '\n')
  }
  private closeInterval(runtime: Runtime, end: number) {
    if (runtime.openSince) {
      const start = Date.parse(runtime.openSince)
      if (end > start)
        runtime.intervals.push({ start: runtime.openSince, end: new Date(end).toISOString() })
      runtime.openSince = null
    }
    runtime.durationMs = intervalDuration(runtime.intervals)
  }
  private settle(): { runtime: Runtime | null; recovered: boolean } {
    const runtime = this.runtime()
    if (!runtime) return { runtime: null, recovered: false }
    if (this.isArchived(runtime.id, runtime.startedAt)) {
      this.store.write('learning/runtime.json', null)
      return { runtime: null, recovered: true }
    }
    const now = this.now(),
      heartbeat = Date.parse(runtime.lastHeartbeat)
    if (now < heartbeat)
      conflict('O relógio do sistema retrocedeu. Corrija-o antes de continuar a sessão.')
    if (now - heartbeat > LEASE_MS) {
      this.closeInterval(runtime, heartbeat)
      runtime.reason = 'recovered'
      this.archive(runtime, 'interrupted', runtime.lastHeartbeat)
      return { runtime: null, recovered: true }
    }
    if (runtime.status === 'running' && runtime.openSince) {
      const idleAt = Date.parse(runtime.lastActivityAt) + this.preferences().idleMinutes * 60000
      const targetAt = runtime.targetMs
        ? Date.parse(runtime.openSince) +
          Math.max(0, runtime.targetMs - intervalDuration(runtime.intervals))
        : Infinity
      const end = Math.min(now, idleAt, targetAt)
      if (end < now || end === targetAt) {
        this.closeInterval(runtime, end)
        if (targetAt <= idleAt && targetAt <= now) {
          runtime.reason = 'target'
          this.archive(runtime, 'completed', new Date(end).toISOString())
          return { runtime: null, recovered: false }
        }
        runtime.status = 'paused'
        runtime.reason = 'idle'
        this.store.write('learning/runtime.json', runtime)
      }
    }
    return { runtime, recovered: false }
  }
  private dayTasks(file: string): Task[] {
    return this.store.read<Task[]>(`learning/tasks/${file}`, []).map((task) => {
      identifier(task.id)
      number(task.revision, 1, 1e9)
      validDay(task.date)
      text(task.title, 300)
      if (typeof task.completed !== 'boolean') bad('Tarefa inválida')
      optionalId(task.subjectId)
      optionalId(task.documentId)
      return task
    })
  }
  private allTasks() {
    return this.store
      .list('learning/tasks')
      .filter((file) => /^\d{4}-\d{2}-\d{2}\.json$/.test(file))
      .flatMap((file) => this.dayTasks(file))
  }
  async snapshot(): Promise<LearningSnapshot> {
    return this.store.transaction(() => {
      const { runtime, recovered } = this.settle(),
        preferences = this.preferences()
      if (runtime?.status === 'running' && runtime.openSince)
        runtime.durationMs =
          intervalDuration(runtime.intervals) +
          Math.max(0, this.now() - Date.parse(runtime.openSince))
      const goals = this.store.read<Goals>('learning/goals.json', {
        revision: 0,
        dailyMinutes: 60,
        weeklyMinutes: 300
      })
      number(goals.revision, 0, 1e9)
      number(goals.dailyMinutes, 0, 1440)
      number(goals.weeklyMinutes, 0, 10080)
      const layout = this.store.read<Layout>('layout/dashboard.json', defaultLayout())
      this.validateLayout(layout)
      return {
        now: new Date(this.now()).toISOString(),
        runtime,
        recovered,
        preferences,
        goals,
        layout,
        tasks: this.allTasks(),
        sessions: this.history()
      }
    })
  }
  async command(action: string, input: unknown) {
    const data = record(input)
    return this.store.transaction(() => {
      const settled = this.settle(),
        runtime = settled.runtime,
        now = this.now(),
        iso = new Date(now).toISOString()
      if (action === 'start') {
        const id = identifier(data.requestId),
          client = identifier(data.clientToken)
        const archived = this.history().find((session) => session.id === id)
        if (archived) return archived
        if (runtime) {
          if (runtime.id === id && runtime.clientToken === client) return runtime
          return conflict(
            'Já existe uma sessão ativa em outra aba ou neste workspace. Pause ou finalize primeiro.'
          )
        }
        if (!['timer', 'pomodoro', 'editor'].includes(data.source)) bad('Origem inválida')
        if (data.source === 'editor' && !this.preferences().trackEditing)
          bad('Acompanhamento de edição desativado')
        const result: Runtime = {
          version: 1,
          id,
          revision: 1,
          subjectId: optionalId(data.subjectId),
          subjectTitle: text(data.subjectTitle || 'Sem disciplina', 160),
          documentId: optionalId(data.documentId),
          documentTitle: text(data.documentTitle || '', 160),
          startedAt: iso,
          endedAt: null,
          intervals: [],
          durationMs: 0,
          source: data.source,
          status: 'running',
          note: '',
          clientToken: client,
          openSince: iso,
          lastHeartbeat: iso,
          lastActivityAt: iso,
          targetMs: data.source === 'pomodoro' ? number(data.minutes, 1, 240) * 60000 : null,
          reason: 'user'
        }
        this.store.write('learning/runtime.json', result)
        return result
      }
      const id = identifier(data.sessionId),
        client = identifier(data.clientToken)
      if (!runtime || runtime.id !== id) {
        const previous = this.history().find((session) => session.id === id)
        if (previous) return previous
        return conflict('A sessão não está mais ativa. Atualize o painel.')
      }
      if (runtime.clientToken !== client)
        conflict(
          'Esta sessão pertence a outra aba. Ela precisa ser finalizada ou recuperada antes de iniciar outra.'
        )
      if (action === 'heartbeat') {
        if (data.lastActivityAt) {
          const activity = instant(data.lastActivityAt)
          if (Date.parse(activity) > now + 1000) bad('Atividade no futuro')
          runtime.lastActivityAt = new Date(
            Math.max(Date.parse(runtime.lastActivityAt), Math.min(now, Date.parse(activity)))
          ).toISOString()
        }
      } else if (action === 'pause' || action === 'finish') {
        this.closeInterval(runtime, now)
        runtime.status = 'paused'
        runtime.reason = 'user'
        if (action === 'finish') return this.archive(runtime, 'completed', iso)
      } else if (action === 'resume') {
        if (runtime.status !== 'running') {
          runtime.openSince = iso
          runtime.status = 'running'
          runtime.lastActivityAt = iso
          runtime.reason = 'user'
        }
      } else bad('Comando inválido')
      runtime.lastHeartbeat = iso
      runtime.revision++
      this.store.write('learning/runtime.json', runtime)
      return runtime
    })
  }
  async manual(input: unknown) {
    const data = record(input)
    return this.store.transaction(() => {
      this.settle()
      const history = this.history(),
        id = identifier(data.id || data.requestId)
      const previous = history.find((entry) => entry.id === id)
      if (previous && data.id) sameRevision(data, previous)
      const start = instant(data.startedAt),
        end = instant(data.endedAt)
      const ranges = intervals(data.intervals || [{ start, end }], start, end)
      if (
        Date.parse(end) > this.now() ||
        Date.parse(end) <= Date.parse(start) ||
        Date.parse(end) - Date.parse(start) > 86400000 ||
        intervalDuration(ranges) <= 0
      )
        bad('Registre um período passado de até 24 horas')
      const active = this.runtime(),
        others: StudySession[] = history.filter((entry) => entry.id !== id)
      if (active)
        others.push({
          ...active,
          intervals: [
            ...active.intervals,
            ...(active.openSince
              ? [{ start: active.openSince, end: new Date(this.now()).toISOString() }]
              : [])
          ]
        })
      if (
        others.some((entry) =>
          entry.intervals.some((a) =>
            ranges.some(
              (b) =>
                Date.parse(a.start) < Date.parse(b.end) && Date.parse(b.start) < Date.parse(a.end)
            )
          )
        )
      )
        conflict(
          'Este período se sobrepõe a outra sessão. Corrija os horários para evitar tempo duplicado.'
        )
      const session: StudySession = {
        version: 1,
        id,
        revision: (previous?.revision || 0) + 1,
        source: previous?.source || 'manual',
        status: 'completed',
        subjectId: optionalId(data.subjectId),
        subjectTitle: text(data.subjectTitle || 'Sem disciplina', 160),
        documentId: optionalId(data.documentId),
        documentTitle: text(data.documentTitle || '', 160),
        startedAt: start,
        endedAt: end,
        intervals: ranges,
        durationMs: intervalDuration(ranges),
        note: text(data.note || '')
      }
      if (previous && !data.id) {
        if (
          JSON.stringify({ ...session, revision: previous.revision }) === JSON.stringify(previous)
        )
          return previous
        return conflict('Este identificador de registro já foi utilizado com outros dados')
      }
      // Readers reconcile revisions by stable ID, including corrections across years.
      this.append(session)
      return session
    })
  }
  private validateLayout(layout: Layout) {
    number(layout.revision, 0, 1e9)
    if (
      !Array.isArray(layout.widgets) ||
      layout.widgets.length !== Object.keys(widgetNames).length ||
      new Set(layout.widgets.map((w) => w.id)).size !== layout.widgets.length ||
      layout.widgets.some(
        (w) =>
          !Object.hasOwn(widgetNames, w.id) ||
          typeof w.visible !== 'boolean' ||
          !['small', 'wide', 'full'].includes(w.width) ||
          !['auto', 'tall'].includes(w.height)
      )
    )
      bad('Organização de widgets inválida')
  }
  async configure(kind: string, input: unknown) {
    const data = record(input)
    return this.store.transaction(() => {
      if (kind === 'preferences') {
        const current = this.preferences()
        sameRevision(data, current)
        const next: Preferences = {
          revision: current.revision + 1,
          timezone: text(data.timezone, 100),
          idleMinutes: data.idleMinutes,
          trackEditing: data.trackEditing,
          thresholds: data.thresholds,
          focusMinutes: data.focusMinutes,
          shortBreak: data.shortBreak,
          longBreak: data.longBreak,
          notifications: data.notifications
        }
        this.validatePreferences(next)
        if (!next.trackEditing) {
          const active = this.settle().runtime
          if (active?.source === 'editor') {
            this.closeInterval(active, this.now())
            this.archive(active, 'completed', new Date(this.now()).toISOString())
          }
        }
        this.store.write('learning/preferences.json', next)
        return next
      }
      if (kind === 'goals') {
        const current = this.store.read<Goals>('learning/goals.json', {
          revision: 0,
          dailyMinutes: 60,
          weeklyMinutes: 300
        })
        sameRevision(data, current)
        const next: Goals = {
          revision: current.revision + 1,
          dailyMinutes: number(data.dailyMinutes, 0, 1440),
          weeklyMinutes: number(data.weeklyMinutes, 0, 10080)
        }
        this.store.write('learning/goals.json', next)
        return next
      }
      if (kind === 'layout') {
        const current = this.store.read<Layout>('layout/dashboard.json', defaultLayout())
        sameRevision(data, current)
        const next: Layout = { revision: current.revision + 1, widgets: data.widgets }
        this.validateLayout(next)
        this.store.write('layout/dashboard.json', next)
        return next
      }
      bad('Configuração desconhecida')
    })
  }
  async task(input: unknown) {
    const data = record(input)
    return this.store.transaction(() => {
      const day = validDay(data.date),
        path = `learning/tasks/${day}.json`,
        tasks = this.dayTasks(`${day}.json`).filter((task) => task.date === day)
      const existing = data.id ? tasks.find((task) => task.id === data.id) : undefined
      if (data.id && !existing) conflict('Tarefa não encontrada nesta data')
      if (existing) sameRevision(data, existing)
      const task: Task = {
        id: existing?.id || randomUUID(),
        revision: (existing?.revision || 0) + 1,
        date: day,
        title: text(data.title, 300),
        completed: data.completed === true,
        subjectId: optionalId(data.subjectId),
        documentId: optionalId(data.documentId)
      }
      if (!task.title) bad('Informe a tarefa')
      this.store.write(path, [...tasks.filter((entry) => entry.id !== task.id), task])
      return task
    })
  }
  // Internal sync import: retain the stable ID without weakening normal API
  // optimistic concurrency or allowing a missing task ID to act as an edit.
  async applySyncedTask(id: string, value: Record<string, unknown> | null, expected: Record<string, unknown> | null) {
    identifier(id)
    return this.store.transaction(() => {
      const existing = this.allTasks().find(t => t.id === id)
      const { revision: _, ...actual } = existing || { revision: 0 }
      const keys = ['id','date','title','completed','subjectId','documentId']
      if ((existing ? JSON.stringify(keys.map(k => (actual as Record<string, unknown>)[k])) : null) !==
          (expected ? JSON.stringify(keys.map(k => expected[k])) : null)) conflict('A tarefa mudou durante a sincronização. Tente novamente.')
      let next: Task | null = null
      if (value) {
        if (value.id !== id) bad('Identificador remoto inválido')
        next = { id, revision: (existing?.revision || 0) + 1, date: validDay(value.date),
          title: text(value.title, 300), completed: value.completed === true || value.done === true,
          subjectId: optionalId(value.subjectId), documentId: optionalId(value.documentId) }
        if (!next.title) bad('Informe a tarefa')
      }
      for (const day of new Set([existing?.date, next?.date].filter((d): d is string => !!d))) {
        const tasks = this.dayTasks(`${day}.json`).filter(t => t.id !== id)
        if (next?.date === day) tasks.push(next)
        this.store.write(`learning/tasks/${day}.json`, tasks)
      }
      return next
    })
  }
  async deleteTask(date: string, id: string) {
    const day = validDay(date)
    const taskId = identifier(id)
    return this.store.transaction(() => {
      const path = `learning/tasks/${day}.json`
      const tasks = this.dayTasks(`${day}.json`).filter((task) => task.date === day)
      const next = tasks.filter((entry) => entry.id !== taskId)
      if (next.length === tasks.length) throw new AppError('Tarefa não encontrada', 404)
      this.store.write(path, next)
      return { ok: true, id: taskId, date: day }
    })
  }
  static readonly ALLOWED_LIBRARY_ICONS = new Set([
    'folder',
    'file',
    'book',
    'code',
    'brain',
    'network',
    'globe',
    'terminal',
    'database',
    'cpu',
    'atom',
    'flask',
    'sigma',
    'palette',
    'music',
    'gamepad',
    'rocket',
    'flame',
    'sparkles',
    'star',
    'heart',
    'bookmark',
    'shield',
    'graduation',
    'compass',
    'coffee',
    'wrench'
  ])
  private readLibraryMetadata(): LibraryMetadata {
    const metadata = this.store.read<LibraryMetadata>('library.json', {})
    for (const [id, entry] of Object.entries(metadata)) {
      identifier(id)
      if (
        !['folder', 'document'].includes(entry.kind) ||
        !LocalWorkspaceService.ALLOWED_LIBRARY_ICONS.has(entry.icon)
      )
        conflict('Metadados de biblioteca inválidos')
    }
    return metadata
  }
  async library(input?: unknown): Promise<LibraryMetadata> {
    if (input === undefined) return this.readLibraryMetadata()
    return this.store.transaction(() => {
      const metadata = this.readLibraryMetadata()
      const value = record(input),
        id = identifier(value.id)
      if (
        !['folder', 'document'].includes(value.kind) ||
        !LocalWorkspaceService.ALLOWED_LIBRARY_ICONS.has(value.icon)
      )
        bad('Ícone ou tipo inválido')
      metadata[id] = { kind: value.kind, icon: value.icon }
      this.store.write('library.json', metadata)
      return metadata
    })
  }
  async pruneLibrary(ids: string[]) {
    if (!ids.length) return
    return this.store.transaction(() => {
      const metadata = this.readLibraryMetadata()
      let changed = false
      for (const id of ids) {
        if (Object.hasOwn(metadata, id)) {
          delete metadata[id]
          changed = true
        }
      }
      if (changed) this.store.write('library.json', metadata)
    })
  }
  async copyLibraryMetadata(pairs: Array<{ sourceId: string; id: string }>) {
    if (!pairs.length) return
    return this.store.transaction(() => {
      const metadata = this.readLibraryMetadata()
      let changed = false
      for (const { sourceId, id } of pairs) {
        if (Object.hasOwn(metadata, sourceId)) {
          metadata[id] = { ...metadata[sourceId] }
          changed = true
        }
      }
      if (changed) this.store.write('library.json', metadata)
    })
  }
  async saveAsset(bytes: Uint8Array, name: string) {
    return this.store.transaction(() => {
      const id = randomUUID(),
        index = this.store.read<Record<string, { name: string; size: number }>>(
          'assets/index.json',
          {}
        )
      this.store.binary(`assets/${id}.bin`, bytes)
      index[id] = { name: text(name, 250), size: bytes.length }
      this.store.write('assets/index.json', index)
      return { id }
    })
  }
  async saveAssetStream(source: ReadableStream<Uint8Array>, name: string) {
    const filename = text(name, 250)
    if (!filename) bad('Nome de arquivo obrigatório')
    const id = randomUUID()
    const path = `assets/${id}.bin`
    try {
      const size = await this.store.binaryStream(path, source)
      return await this.store.transaction(() => {
        const index = this.store.read<Record<string, { name: string; size: number }>>(
          'assets/index.json', {}
        )
        index[id] = { name: filename, size }
        this.store.write('assets/index.json', index)
        return { id }
      })
    } catch (error) {
      this.store.remove?.(path)
      throw error
    }
  }
  async saveAssetFromFile(sourcePath: string, name: string) {
    const filename = text(name, 250)
    if (!filename) bad('Nome de arquivo obrigatório')
    const id = randomUUID()
    const path = `assets/${id}.bin`
    try {
      const size = this.store.adoptFile
        ? await this.store.adoptFile(path, sourcePath)
        : await (async () => {
            const { createReadStream } = await import('node:fs')
            const { Readable } = await import('node:stream')
            return this.store.binaryStream(
              path,
              Readable.toWeb(createReadStream(sourcePath)) as ReadableStream<Uint8Array>
            )
          })()
      return await this.store.transaction(() => {
        const index = this.store.read<Record<string, { name: string; size: number }>>(
          'assets/index.json', {}
        )
        index[id] = { name: filename, size }
        this.store.write('assets/index.json', index)
        return { id }
      })
    } catch (error) {
      this.store.remove?.(path)
      throw error
    }
  }
  async assetInfo(id: string) {
    identifier(id)
    const item = this.store.read<Record<string, { name: string; size: number }>>(
      'assets/index.json', {}
    )[id]
    if (!item) throw new AppError('Anexo não encontrado', 404)
    try {
      return { ...item, size: this.store.byteLength(`assets/${id}.bin`) }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new AppError('Anexo não encontrado no disco', 404)
      throw error
    }
  }
  async assetStream(id: string, range?: { start: number; end: number }) {
    const item = await this.assetInfo(id)
    return { ...item, stream: this.store.byteStream(`assets/${id}.bin`, range) }
  }
  async asset(id: string) {
    identifier(id)
    const item = this.store.read<Record<string, { name: string; size: number }>>(
      'assets/index.json',
      {}
    )[id]
    if (!item) throw new AppError('Anexo não encontrado', 404)
    return { ...item, bytes: this.store.bytes(`assets/${id}.bin`) }
  }
  listAssets(): Record<string, { name: string; size: number }> {
    return this.store.read<Record<string, { name: string; size: number }>>('assets/index.json', {})
  }
  async importAsset(id: string, name: string, bytes: Uint8Array): Promise<boolean> {
    identifier(id)
    const safeName = text(name, 250) || 'anexo'
    return this.store.transaction(() => {
      const index = this.store.read<Record<string, { name: string; size: number }>>(
        'assets/index.json',
        {}
      )
      if (Object.hasOwn(index, id)) return false
      this.store.binary(`assets/${id}.bin`, bytes)
      index[id] = { name: safeName, size: bytes.length }
      this.store.write('assets/index.json', index)
      return true
    })
  }
  async deleteAsset(id: string) {
    identifier(id)
    return this.store.transaction(() => {
      const index = this.store.read<Record<string, { name: string; size: number }>>(
        'assets/index.json',
        {}
      )
      if (!Object.hasOwn(index, id)) throw new AppError('Anexo não encontrado', 404)
      const size = index[id].size
      delete index[id]
      this.store.write('assets/index.json', index)
      this.store.remove?.(`assets/${id}.bin`)
      return { ok: true, id, freedBytes: size }
    })
  }
  findOrphanAssets(referencedTexts: Iterable<string>) {
    const index = this.store.read<Record<string, { name: string; size: number }>>(
      'assets/index.json',
      {}
    )
    const ids = Object.keys(index)
    if (!ids.length)
      return { count: 0, totalBytes: 0, items: [] as Array<{ id: string; name: string; size: number }> }
    const referenced = new Set<string>()
    // Protect standalone CatVideo library entries even when not yet embedded in a note.
    const videoIndex = this.store.read<Record<string, unknown>>('videos/index.json', {})
    for (const videoId of Object.keys(videoIndex)) referenced.add(videoId.toLowerCase())
    const assetRe = /\/api\/workspace\/assets\/([a-z0-9_-]{1,100})/gi
    for (const source of referencedTexts) {
      assetRe.lastIndex = 0
      let match: RegExpExecArray | null
      while ((match = assetRe.exec(source))) referenced.add(match[1].toLowerCase())
    }
    const items = ids
      .filter((id) => !referenced.has(id.toLowerCase()))
      .map((id) => ({ id, name: index[id].name, size: index[id].size }))
    const totalBytes = items.reduce((sum, item) => sum + item.size, 0)
    return { count: items.length, totalBytes, items }
  }
  async deleteOrphanAssets(referencedTexts: Iterable<string>) {
    return this.store.transaction(() => {
      const { items } = this.findOrphanAssets(referencedTexts)
      if (!items.length) return { deleted: 0, freedBytes: 0 }
      const index = this.store.read<Record<string, { name: string; size: number }>>(
        'assets/index.json',
        {}
      )
      let deleted = 0
      let freedBytes = 0
      for (const item of items) {
        if (Object.hasOwn(index, item.id)) {
          freedBytes += index[item.id].size
          delete index[item.id]
          deleted++
        }
        this.store.remove?.(`assets/${item.id}.bin`)
      }
      this.store.write('assets/index.json', index)
      return { deleted, freedBytes }
    })
  }
  async backup() {
    return this.store.transaction(() => {
      const paths = [
        'library.json',
        'planning/presentation.json',
        'learning/preferences.json',
        'learning/goals.json',
        'learning/runtime.json',
        'layout/dashboard.json',
        ...this.store
          .list('learning/sessions')
          .filter((p) => /^\d{4}\.jsonl$/.test(p))
          .map((p) => `learning/sessions/${p}`),
        ...this.store
          .list('learning/tasks')
          .filter((p) => /^\d{4}-\d{2}-\d{2}\.json$/.test(p))
          .map((p) => `learning/tasks/${p}`)
      ]
      const files = Object.fromEntries(paths.map((path) => [path, this.store.text(path)]))
      const binaries = {}
      return {
        format: 'cathub-workspace',
        version: 1,
        exportedAt: new Date(this.now()).toISOString(),
        files,
        binaries
      }
    })
  }
}

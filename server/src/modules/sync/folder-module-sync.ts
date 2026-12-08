import { createHash } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import { workspaceServiceFor, workspaceStoreFor } from '../local-workspace/routes.js'
import { readFolderModuleStates, writeFolderModuleState, type FolderModuleName } from './folder-files.js'

type Value = Record<string, unknown>
type Entry = { value: Value | null; clock: number; device: string }
type State = { protocol: 2; entries: Record<string, Entry>; observed?: Record<string, string>; generation?: number }
type Config = { target_dir: string; workspace_id: string; device_id: string }
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>[k,canonical(v)]))
  return value
}
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex')
const withoutRevision = (v: Value): Value => { const { revision: _, ...rest } = v; return rest }
const validId = (id: string) => /^[a-zA-Z0-9_-]{1,100}$/.test(id) && !['__proto__','constructor','prototype'].includes(id)

// Each device keeps a durable baseline. Only actual local changes advance its
// logical clock. Explicit tombstones propagate deletion; absent files never do.
export async function syncFolderModules(userId: string, cfg: Config, selected: { modules: { flashcards: boolean; planning: boolean; preferences: boolean } }, password: string | undefined, assertSession: () => void) {
  const svc = workspaceServiceFor(userId), store = workspaceStoreFor(userId)
  const result = { flashcards: 0, planning: 0, preferences: 0 }
  for (const name of ['flashcards', 'planning', 'preferences'] as const) {
    if (!selected.modules[name]) continue
    const path = `sync/folder-${cfg.workspace_id}/${name}.json`
    const previous = store.read<State>(path, { protocol: 2, entries: {} })
    const local: Record<string, Value> = Object.create(null)
    let snapshot = await svc.snapshot()
    if (name === 'flashcards') {
      for (const row of db.prepare('SELECT * FROM flashcards WHERE user_id=?').all(userId) as Value[]) {
        const { user_id: _, ...value } = row
        local[String(row.id)] = value
      }
    } else if (name === 'planning') {
      for (const task of snapshot.tasks) local[task.id] = withoutRevision(task)
      local.goals = withoutRevision(snapshot.goals)
    } else local.preferences = withoutRevision(snapshot.preferences)
    const envelopes = await readFolderModuleStates<State & { cards?: Value[]; tasks?: Value[]; goals?: Value; preferences?: Value }>(cfg.target_dir, cfg.workspace_id, name, password)
    const candidates: Record<string, Entry[]> = Object.create(null)
    let maxClock = 0
    const add = (id: string, entry: Entry) => {
      if (!validId(id) || !entry || !Number.isSafeInteger(entry.clock) || entry.clock < 0 ||
          typeof entry.device !== 'string' || (entry.value !== null && (typeof entry.value !== 'object' || Array.isArray(entry.value))))
        throw new AppError(`Estado inválido no módulo ${name}. Nenhum dado foi descartado.`, 409)
      maxClock = Math.max(maxClock, entry.clock)
      ;(candidates[id] ||= []).push(entry)
    }
    for (const [id, entry] of Object.entries(previous.entries)) add(id, entry)
    for (const env of envelopes) {
      if (env.deviceId === cfg.device_id) continue
      if (env.data?.protocol === 2 && env.data.entries) {
        for (const [id, entry] of Object.entries(env.data.entries)) add(id, entry)
      } else {
        // Adopt existing v1 snapshots without treating their absence as deletion.
        const values: Record<string, Value> = Object.create(null)
        if (name === 'flashcards') for (const c of env.data?.cards || []) values[String(c.id)] = c
        if (name === 'planning') {
          for (const t of env.data?.tasks || []) values[String(t.id)] = withoutRevision(t)
          if (env.data?.goals) values.goals = withoutRevision(env.data.goals)
        }
        if (name === 'preferences' && env.data?.preferences) values.preferences = withoutRevision(env.data.preferences)
        for (const [id, value] of Object.entries(values)) add(id, { value, clock: 0, device: env.deviceId })
      }
    }
    const nextClock = maxClock + 1
    for (const id of new Set([...Object.keys(local), ...Object.keys(previous.entries)])) {
      const current = local[id] || null, prev = previous.entries[id]
      if ((!prev && current && !candidates[id]?.length) || (prev && hash(current) !== (previous.observed?.[id] || hash(prev.value))))
        add(id, { value: current, clock: nextClock, device: cfg.device_id })
    }
    const next: State = { protocol: 2, entries: Object.create(null), observed: Object.create(null), generation: previous.generation || 0 }
    for (const [id, entries] of Object.entries(candidates)) {
      entries.sort((a,b)=> b.clock-a.clock || b.device.localeCompare(a.device) || hash(b.value).localeCompare(hash(a.value)))
      const winner = entries[0]
      next.entries[id] = winner
      for (const loser of entries.slice(1)) {
        if (!loser.value || hash(loser.value) === hash(winner.value)) continue
        const archive = `sync/folder-${cfg.workspace_id}/preserved/${name}-${id}-${hash(loser.value)}.json`
        if (!store.read(archive, null)) await store.transaction(() => { assertSession(); store.write(archive, loser.value) })
      }
      const current = local[id] || null
      // Keep unresolved note/curriculum links in the synchronized record. A
      // missing local parent must not become a new edit that erases the link.
      const effective = name === 'flashcards' && winner.value ? linkedCard(userId, winner.value) : winner.value
      if (hash(effective) === hash(current)) continue
      assertSession()
      // Preserve the complete replaced value before mutation, including local
      // revisions that lose a concurrent edit. These archives are in the cofre.
      if (current) await store.transaction(() => {
        store.write(`sync/folder-${cfg.workspace_id}/preserved/${name}-${id}-${hash(current)}.json`, current)
      })
      if (name === 'planning' && id !== 'goals') {
        await svc.applySyncedTask(id, winner.value, current)
      } else if (name === 'flashcards') {
        applyCard(userId, id, winner.value, current)
      } else {
        snapshot = await svc.snapshot()
        const kind = name === 'planning' ? 'goals' : 'preferences'
        const actual = snapshot[kind]
        if (hash(withoutRevision(actual)) !== hash(current)) throw new AppError('O módulo mudou durante a sincronização. Tente novamente.', 409)
        if (!winner.value) throw new AppError('Configuração remota inválida.', 409)
        await svc.configure(kind, { ...winner.value, revision: actual.revision })
      }
      result[name]++
    }
    const observed: Record<string, Value> = Object.create(null)
    if (name === 'flashcards') {
      for (const row of db.prepare('SELECT * FROM flashcards WHERE user_id=?').all(userId) as Value[]) {
        const { user_id: _, ...value } = row; observed[String(row.id)] = value
      }
    } else {
      const after = await svc.snapshot()
      if (name === 'planning') { for (const task of after.tasks) observed[task.id] = withoutRevision(task); observed.goals = withoutRevision(after.goals) }
      else observed.preferences = withoutRevision(after.preferences)
    }
    for (const id of Object.keys(next.entries)) next.observed![id] = hash(observed[id] || null)
    assertSession()
    // Avoid periodic rewrites of unchanged snapshots and full encrypted databases.
    if (hash(next) !== hash(previous)) {
      next.generation = (previous.generation || 0) + 1
      writeFolderModuleState(cfg.target_dir, cfg.workspace_id, name as FolderModuleName, cfg.device_id, next, new Date().toISOString())
      await store.transaction(() => { assertSession(); store.write(path, next) })
    }
  }
  return result
}

function linkedCard(userId: string, value: Value): Value {
  const pageId = typeof value.page_id === 'string' && db.prepare('SELECT 1 FROM pages WHERE id=? AND user_id=?').get(value.page_id,userId) ? value.page_id : null
  const curriculumId = typeof value.curriculum_item_id === 'string' && db.prepare('SELECT 1 FROM curriculum_items WHERE id=? AND user_id=?').get(value.curriculum_item_id,userId) ? value.curriculum_item_id : null
  return { ...value, page_id: pageId, curriculum_item_id: curriculumId }
}
function applyCard(userId: string, id: string, value: Value | null, expected: Value | null) {
  db.transaction(() => {
    const row = db.prepare('SELECT * FROM flashcards WHERE id=? AND user_id=?').get(id,userId) as Value | undefined
    const current = row ? Object.fromEntries(Object.entries(row).filter(([k])=>k!=='user_id')) : null
    if (hash(current) !== hash(expected)) throw new AppError('O cartão mudou durante a sincronização.',409)
    if (!value) { db.prepare('DELETE FROM flashcards WHERE id=? AND user_id=?').run(id,userId); return }
    if (value.id !== id || typeof value.front !== 'string' || typeof value.back !== 'string' ||
        !['basic','cloze'].includes(String(value.card_type)) || !Number.isFinite(Date.parse(String(value.due_at))) ||
        !Number.isFinite(Date.parse(String(value.updated_at))) || !Number.isFinite(Date.parse(String(value.created_at))) ||
        ['ease_factor','interval_days','repetitions','lapses'].some(k=>typeof value[k] !== 'number' || !Number.isFinite(value[k]) || Number(value[k])<0))
      throw new AppError('Cartão remoto inválido. O original foi preservado.',409)
    const pageId = typeof value.page_id === 'string' && db.prepare('SELECT 1 FROM pages WHERE id=? AND user_id=?').get(value.page_id,userId) ? value.page_id : null
    const curriculumId = typeof value.curriculum_item_id === 'string' && db.prepare('SELECT 1 FROM curriculum_items WHERE id=? AND user_id=?').get(value.curriculum_item_id,userId) ? value.curriculum_item_id : null
    const keys = ['id','user_id','deck','card_type','front','back','page_id','curriculum_item_id','ease_factor','interval_days','repetitions','lapses','due_at','suspended','created_at','updated_at']
    const fields = { ...value, id, user_id:userId, page_id:pageId, curriculum_item_id:curriculumId }
    const owned = db.prepare('SELECT user_id FROM flashcards WHERE id=?').get(id) as {user_id:string}|undefined
    if (owned && owned.user_id!==userId) throw new AppError('Identificador de cartão incompatível.',409)
    db.prepare(`INSERT INTO flashcards(${keys.join(',')}) VALUES(${keys.map(()=>'?').join(',')}) ON CONFLICT(id) DO UPDATE SET ${keys.filter(k=>k!=='id'&&k!=='user_id').map(k=>`${k}=excluded.${k}`).join(',')}`).run(...keys.map(k=>(fields as Value)[k] as string|number|null))
  })()
}

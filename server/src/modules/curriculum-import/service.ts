import { randomUUID, createHash } from 'node:crypto'
import { db } from '../../persistence/connection.js'
import { AppError } from '../../http/errors.js'
import * as repo from '../curriculum/repository.js'
import type { Kind, ItemValues } from '../curriculum/types.js'
import { parseCSV, csvFile } from './csv.js'
import { validateSource, namespace } from './validation.js'
import { allItems } from '../curriculum/service.js'
export const mapping =
  'Área = Pilar / Área; Disciplina = Área; Curso = MATRIZ DE ENSINO 2026–2027; Módulo = Módulo; Aula = Objetivos do módulo; Tópico = objetivo original. Organizadores importados já existentes não são renomeados nem movidos.'
export function snapshot(user: string, id: string) {
  const r = repo.row(user, id)
  if (!r) return null
  const tags = (
    db
      .prepare(
        'SELECT t.name FROM curriculum_item_tags it JOIN curriculum_tags t ON t.id=it.tag_id WHERE it.item_id=? AND it.user_id=? ORDER BY t.name'
      )
      .all(id, user) as { name: string }[]
  ).map((t) => t.name)
  return {
    parentId: r.parent_id,
    title: r.title,
    description: r.description,
    priority: r.priority,
    difficulty: r.difficulty,
    estimatedMinutes: r.estimated_minutes,
    status: r.status,
    topicType: r.topic_type,
    tags,
    override:
      db
        .prepare('SELECT status,created_at FROM topic_overrides WHERE topic_id=? AND user_id=?')
        .get(id, user) || null
  }
}
function sourceRows(user: string, key: string) {
  return db
    .prepare(
      'SELECT * FROM curriculum_import_sources WHERE user_id=? AND source_key=? ORDER BY external_id'
    )
    .all(user, key) as any[]
}
function token(user: string, key: string, csv: string) {
  const state = {
    overrides: db
      .prepare(
        'SELECT topic_id,status,created_at FROM topic_overrides WHERE user_id=? ORDER BY topic_id'
      )
      .all(user),
    items: db
      .prepare(
        'SELECT i.*,t.status,t.topic_type FROM curriculum_items i LEFT JOIN curriculum_topics t ON t.item_id=i.id WHERE i.user_id=? ORDER BY i.id'
      )
      .all(user),
    tags: repo.allTags(user),
    sources: sourceRows(user, key),
    nodes: db
      .prepare(
        'SELECT * FROM curriculum_import_nodes WHERE user_id=? AND source_key=? ORDER BY path'
      )
      .all(user, key)
  }
  return createHash('sha256')
    .update(JSON.stringify([mapping, key, csv, state]))
    .digest('hex')
}
function mappedLesson(user: string, key: string, v: ReturnType<typeof validateSource>) {
  const found = db
    .prepare(
      'SELECT item_id FROM curriculum_import_nodes WHERE user_id=? AND source_key=? AND path=?'
    )
    .get(user, key, JSON.stringify(['lesson', v.pillar, v.area, v.module])) as any
  return found?.item_id ? repo.row(user, found.item_id) : undefined
}
function destinationPath(user: string, key: string, v: ReturnType<typeof validateSource>) {
  let node = mappedLesson(user, key, v)
  if (!node)
    return [
      `${v.pillar} / ${v.area}`,
      v.area,
      'MATRIZ DE ENSINO 2026–2027',
      v.module,
      'Objetivos do módulo'
    ]
  const names: string[] = []
  while (node) {
    names.unshift(node.title)
    node = node.parent_id ? repo.row(user, node.parent_id) : undefined
  }
  return names
}
export function preview(user: string, sourceKey: unknown, csv: unknown) {
  const key = namespace(sourceKey)
  if (typeof csv !== 'string') throw new AppError('Envie o texto CSV UTF-8', 400)
  const parsed = parseCSV(csv),
    existing = new Map(sourceRows(user, key).map((r) => [r.external_id, r]))
  const counts = new Map<string, number>()
  for (const r of parsed.rows) {
    const id = r.values.ID.trim()
    counts.set(id, (counts.get(id) || 0) + 1)
  }
  const rows = parsed.rows.map((r) => {
    try {
      if (!r.widthValid) throw Error('Quantidade de colunas diferente do cabeçalho')
      const value = validateSource(r.values)
      if (counts.get(value.externalId) !== 1) throw Error('ID duplicado no arquivo')
      const old = existing.get(value.externalId),
        current = old?.item_id ? snapshot(user, old.item_id) : null
      const action = !old
        ? 'new'
        : !current || JSON.stringify(current) !== old.baseline_json
          ? 'conflict'
          : JSON.stringify(value.source) === old.source_json
            ? 'unchanged'
            : 'update'
      return {
        line: r.line,
        externalId: value.externalId,
        title: value.title,
        pillar: value.pillar,
        area: value.area,
        module: value.module,
        action,
        warnings: value.warnings,
        deleted: !!old && !current,
        current,
        incoming: {
          parentPath: destinationPath(user, key, value),
          title: value.title,
          description: value.description,
          status: value.status,
          priority: value.priority,
          difficulty: value.difficulty,
          estimatedMinutes: value.estimatedMinutes
        },
        source: value.source
      }
    } catch (e) {
      return {
        line: r.line,
        externalId: r.values.ID,
        title: r.values['Tópico / objetivo específico'],
        action: 'invalid',
        error: e instanceof Error ? e.message : 'Linha inválida'
      }
    }
  })
  const levels = new Map<string, Set<string>>()
  for (const row of rows) {
    if (row.action === 'invalid' || !row.incoming) continue
    const group = JSON.stringify([row.pillar, row.area, row.module])
    const values = levels.get(group) || new Set<string>()
    values.add(row.incoming.difficulty)
    levels.set(group, values)
  }
  for (const row of rows) {
    if (
      row.action !== 'invalid' &&
      (levels.get(JSON.stringify([row.pillar, row.area, row.module]))?.size || 0) > 1
    ) {
      row.action = 'invalid'
      row.error = 'Níveis divergentes para o mesmo módulo no arquivo'
    }
  }
  return {
    sourceKey: key,
    mapping,
    delimiter: parsed.delimiter,
    token: token(user, key, csv),
    rows,
    summary: {
      modules: new Set(
        rows
          .filter((r) => r.action !== 'invalid')
          .map((r) => JSON.stringify([r.pillar, r.area, r.module]))
      ).size,
      new: rows.filter((r) => r.action === 'new').length,
      updated: rows.filter((r) => r.action === 'update').length,
      conflicts: rows.filter((r) => r.action === 'conflict').length,
      ignored: rows.filter((r) => r.action === 'unchanged').length,
      invalid: rows.filter((r) => r.action === 'invalid').length
    }
  }
}
export function commit(user: string, input: unknown) {
  if (!input || typeof input !== 'object') throw new AppError('Dados inválidos', 400)
  const d = input as any
  if (d.confirmMapping !== true) throw new AppError('Confirme explicitamente o mapeamento', 400)
  if (
    !Array.isArray(d.overwriteIds) ||
    d.overwriteIds.some((id: unknown) => typeof id !== 'string')
  )
    throw new AppError('Confirmações inválidas', 400)
  return repo.atomic(() => {
    const plan = preview(user, d.sourceKey, d.csv)
    if (d.token !== plan.token)
      throw new AppError('A prévia expirou: arquivo ou currículo alterado. Gere nova prévia.', 409)
    if (plan.summary.invalid && d.skipInvalid !== true)
      throw new AppError('Corrija as linhas inválidas ou confirme ignorá-las', 400)
    const allowed = new Set(d.overwriteIds)
    for (const id of allowed)
      if (!plan.rows.some((r) => r.externalId === id && r.action === 'conflict'))
        throw new AppError('Confirmação não corresponde a um conflito da prévia', 400)
    let capacity = (
      db.prepare('SELECT COUNT(*) n FROM curriculum_items WHERE user_id=?').get(user) as {
        n: number
      }
    ).n
    const tracked = (
      db.prepare('SELECT COUNT(*) n FROM curriculum_import_sources WHERE user_id=?').get(user) as {
        n: number
      }
    ).n
    if (tracked + plan.summary.new > 10000)
      throw new AppError('A conta excederia 10 mil identificadores externos preservados', 400)
    let nodeRecords = (
      db.prepare('SELECT COUNT(*) n FROM curriculum_import_nodes WHERE user_id=?').get(user) as {
        n: number
      }
    ).n
    const ensure = (
      kind: Kind,
      path: string[],
      parent: string | null,
      title: string,
      difficulty: ItemValues['difficulty'] = 'beginner'
    ) => {
      const pathKey = JSON.stringify([kind, ...path])
      const old = db
        .prepare(
          'SELECT item_id FROM curriculum_import_nodes WHERE user_id=? AND source_key=? AND path=?'
        )
        .get(user, plan.sourceKey, pathKey) as any
      if (old?.item_id && repo.row(user, old.item_id)) return old.item_id as string
      if (!old && ++nodeRecords > 50000)
        throw new AppError('Limite de organizadores de importação atingido', 400)
      if (++capacity > 10000) throw new AppError('O currículo excederia 10 mil itens', 400)
      const id = randomUUID()
      repo.insertItem(user, id, kind, parent, repo.siblings(user, parent).length, {
        title,
        description:
          kind === 'area'
            ? `Pilar de origem: ${path[0]}`
            : 'Organizador criado pelo importador da MATRIZ DE ENSINO.',
        priority: 'normal',
        difficulty,
        estimatedMinutes: 0,
        tags: [],
        status: 'diagnose',
        topicType: 'topic'
      })
      db.prepare(
        'INSERT INTO curriculum_import_nodes VALUES(?,?,?,?) ON CONFLICT(user_id,source_key,path) DO UPDATE SET item_id=excluded.item_id'
      ).run(user, plan.sourceKey, pathKey, id)
      return id
    }
    const report: Array<{
      line: number
      externalId: string
      result: string
      reason?: string
    }> = []
    for (const row of plan.rows) {
      if (row.action === 'invalid') {
        report.push({
          line: row.line,
          externalId: row.externalId,
          result: 'invalid',
          reason: row.error
        })
        continue
      }
      if (
        row.action === 'unchanged' ||
        (row.action === 'conflict' && !allowed.has(row.externalId))
      ) {
        report.push({
          line: row.line,
          externalId: row.externalId,
          result: 'ignored',
          reason:
            row.action === 'conflict' ? 'Alteração/exclusão local preservada' : 'Origem inalterada'
        })
        continue
      }
      const v = validateSource(row.source!),
        path = [v.pillar, v.area]
      let lesson = mappedLesson(user, plan.sourceKey, v)?.id
      if (!lesson) {
        const root = ensure('area', path, null, `${v.pillar} / ${v.area}`),
          subject = ensure('subject', path, root, v.area),
          course = ensure('course', path, subject, 'MATRIZ DE ENSINO 2026–2027'),
          module = ensure(
            'module',
            [...path, v.module],
            course,
            v.module,
            v.difficulty as ItemValues['difficulty']
          )
        lesson = ensure('lesson', [...path, v.module], module, 'Objetivos do módulo')
      }
      const old = db
        .prepare(
          'SELECT * FROM curriculum_import_sources WHERE user_id=? AND source_key=? AND external_id=?'
        )
        .get(user, plan.sourceKey, v.externalId) as any
      let id = old?.item_id
      const values = {
        title: v.title,
        description: v.description,
        priority: v.priority,
        difficulty: v.difficulty,
        estimatedMinutes: v.estimatedMinutes,
        status: v.status
      } as Partial<ItemValues>
      if (id && repo.row(user, id)) {
        const current = repo.row(user, id)!
        repo.updateItem(user, id, values)
        if (current.parent_id !== lesson) {
          repo.moveItem(user, id, lesson)
          repo.setOrder(
            user,
            repo.siblings(user, current.parent_id).map((r) => r.id)
          )
          repo.setOrder(user, [
            ...repo
              .siblings(user, lesson)
              .map((r) => r.id)
              .filter((i) => i !== id),
            id
          ])
        }
      } else {
        if (++capacity > 10000) throw new AppError('O currículo excederia 10 mil itens', 400)
        id = randomUUID()
        repo.insertItem(user, id, 'topic', lesson, repo.siblings(user, lesson).length, {
          ...values,
          tags: [],
          topicType: 'topic'
        } as ItemValues)
      }
      db.prepare('UPDATE topic_overrides SET status=? WHERE topic_id=? AND user_id=?').run(
        v.status,
        id,
        user
      )
      db.prepare(
        'INSERT INTO curriculum_import_sources VALUES(?,?,?,?,?,?,?) ON CONFLICT(user_id,source_key,external_id) DO UPDATE SET item_id=excluded.item_id,source_json=excluded.source_json,baseline_json=excluded.baseline_json,imported_at=excluded.imported_at'
      ).run(
        user,
        plan.sourceKey,
        v.externalId,
        id,
        JSON.stringify(v.source),
        JSON.stringify(snapshot(user, id)),
        new Date().toISOString()
      )
      report.push({
        line: row.line,
        externalId: v.externalId,
        result: old ? 'updated' : 'imported'
      })
    }
    return {
      imported: report.filter((r) => r.result === 'imported').length,
      updated: report.filter((r) => r.result === 'updated').length,
      ignored: report.filter((r) => r.result === 'ignored').length,
      invalid: report.filter((r) => r.result === 'invalid').length,
      rows: report
    }
  })
}
export function exportTree(user: string) {
  const metadata = new Map(
    (db.prepare('SELECT * FROM curriculum_import_sources WHERE user_id=?').all(user) as any[])
      .filter((r) => r.item_id)
      .map((r) => [r.item_id, r])
  )
  return {
    format: 'lm-curriculum-export',
    version: 1,
    exportedAt: new Date().toISOString(),
    mapping,
    items: allItems(user).map((item) => ({
      ...item,
      ...(item.kind === 'lesson'
        ? {
            content: repo.content(user, item.id),
            linkedNotes: repo.notes(user, item.id)
          }
        : {}),
      external: metadata.has(item.id)
        ? {
            sourceKey: metadata.get(item.id).source_key,
            id: metadata.get(item.id).external_id,
            source: JSON.parse(metadata.get(item.id).source_json)
          }
        : null
    }))
  }
}
export function exportTreeCSV(user: string) {
  const items = exportTree(user).items
  const byId = new Map(items.map((i) => [i.id, i]))
  const path = (id: string) => {
    const names: string[] = []
    let node = byId.get(id)
    while (node) {
      names.unshift(node.title)
      node = node.parentId ? byId.get(node.parentId) : undefined
    }
    return names.join(' / ')
  }
  return csvFile(
    [
      'ID plataforma',
      'Tipo',
      'Pai ID',
      'Caminho',
      'Título',
      'Descrição',
      'Status',
      'Prioridade',
      'Dificuldade',
      'Carga (min)',
      'Tags JSON',
      'Origem',
      'ID externo',
      'Campos de origem JSON',
      'Conteúdo da aula JSON',
      'Notas vinculadas JSON'
    ],
    items.map((i) => [
      i.id,
      i.kind,
      i.parentId,
      path(i.id),
      i.title,
      i.description,
      i.status,
      i.priority,
      i.difficulty,
      i.estimatedMinutes,
      JSON.stringify(i.tags),
      i.external?.sourceKey,
      i.external?.id,
      i.external ? JSON.stringify(i.external.source) : '',
      JSON.stringify('content' in i ? i.content : null),
      JSON.stringify('linkedNotes' in i ? i.linkedNotes : [])
    ]),
    true
  )
}
export function sources(user: string) {
  return db
    .prepare(
      'SELECT source_key,COUNT(*) topics FROM curriculum_import_sources WHERE user_id=? GROUP BY source_key ORDER BY source_key'
    )
    .all(user)
}

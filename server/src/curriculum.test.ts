import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import type { ItemDetail, CurriculumItem } from './modules/curriculum/types.js'

test('currículo completo: contratos, segurança, movimentos, progresso e recuperação', async (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'lm-curriculum-test-'))
  process.env.DATA_DIR = directory
  process.env.CATSTUDY_MODE = 'AUTHENTICATED'
  process.env.PUBLIC_ORIGIN = 'http://localhost:5173'
  process.env.COOKIE_SECURE = 'false'
  const { createApp } = await import('./app.js')
  const { db } = await import('./persistence/connection.js')
  const { createSession } = await import('./modules/auth/repository.js')
  const app = createApp()
  let cookie = '',
    otherCookie = '',
    area = '',
    subject = '',
    course = '',
    module = '',
    lesson = '',
    topic = '',
    otherArea = '',
    pageId = ''
  const request = async (path: string, method = 'GET', data?: unknown, session = cookie) =>
    app.request(`/api${path}`, {
      method,
      headers: {
        origin: 'http://localhost:5173',
        ...(session ? { cookie: session } : {}),
        ...(data === undefined ? {} : { 'content-type': 'application/json' })
      },
      ...(data === undefined ? {} : { body: JSON.stringify(data) })
    })
  const list = async () =>
    (await request('/curriculum/items').then((r) => r.json())).items as CurriculumItem[]
  const get = async (id: string) =>
    (await request(`/curriculum/items/${id}`).then((r) => r.json())).item as ItemDetail
  const create = async (
    kind: string,
    parentId: string | null,
    title: string,
    extra: object = {}
  ) => {
    const result = await request('/curriculum/items', 'POST', { kind, parentId, title, ...extra })
    assert.equal(result.status, 201, await result.clone().text())
    return (await result.json()).item as ItemDetail
  }
  try {
    const setup = await request('/auth/setup', 'POST', {
      username: 'curriculum',
      password: 'fixture-password-123'
    })
    assert.equal(setup.status, 201)
    cookie = setup.headers.get('set-cookie')!.split(';')[0]
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('other', 'other', 'fixture', '2026-01-01')
    otherCookie = `lmsh_session=${createSession('other')}`
    await t.test('instalação limpa sem áreas iniciais, autenticação em todos os endpoints e validação', async () => {
      const initial = await list()
      assert.equal(initial.length, 0)
      const createdArea = await request('/curriculum/items', 'POST', {
        kind: 'area',
        title: 'Área inicial de teste'
      })
      assert.equal(createdArea.status, 201)
      area = (await createdArea.json()).item.id
      for (const [path, method, body] of [
        ['/curriculum/items', 'GET', undefined],
        ['/curriculum/items', 'POST', {}],
        [`/curriculum/items/${area}`, 'GET', undefined],
        [`/curriculum/items/${area}`, 'PATCH', {}],
        [`/curriculum/items/${area}`, 'DELETE', undefined],
        [`/curriculum/items/${area}/move`, 'POST', {}],
        [`/curriculum/items/${area}/duplicate`, 'POST', {}],
        [`/curriculum/items/${area}/notes`, 'POST', {}],
        [`/curriculum/items/${area}/notes/fake`, 'DELETE', undefined]
      ] as const)
        assert.equal((await request(path, method, body, '')).status, 401)
      assert.equal(
        (await request('/curriculum/items', 'POST', { kind: 'fake', title: 'x' })).status,
        400
      )
      assert.equal(
        (await request('/curriculum/items', 'POST', { kind: 'area', title: ' ' })).status,
        400
      )
      assert.equal(
        (
          await request('/curriculum/items', 'POST', {
            kind: 'lesson',
            parentId: area,
            title: 'Aula inválida'
          })
        ).status,
        400
      )
      assert.equal(
        (
          await request('/curriculum/items', 'POST', {
            kind: 'area',
            title: 'x',
            priority: 'invalid'
          })
        ).status,
        400
      )
      assert.equal(
        (
          await request('/curriculum/items', 'POST', {
            kind: 'area',
            title: 'x',
            estimatedMinutes: -1
          })
        ).status,
        400
      )
      assert.equal(
        (
          await request('/curriculum/items', 'POST', {
            kind: 'area',
            title: 'x',
            tags: Array(17).fill('x')
          })
        ).status,
        400
      )
      assert.equal(
        (
          await request('/curriculum/items', 'POST', {
            kind: 'area',
            title: 'x',
            content: { type: 'doc' }
          })
        ).status,
        400
      )
      assert.equal((await request('/curriculum/items?status=invalid')).status, 400)
      assert.equal(
        (await request('/curriculum/items', 'POST', { kind: 'area', title: 'x', user_id: 'other' }))
          .status,
        400
      )
    })
    await t.test('CRUD em todos os níveis, metadados e atividades', async () => {
      const root = await create('area', null, 'Área fixture')
      otherArea = root.id
      subject = (await create('subject', area, 'Disciplina fixture')).id
      course = (await create('course', subject, 'Trilha fixture')).id
      module = (await create('module', course, 'Módulo fixture')).id
      lesson = (await create('lesson', module, 'Aula fixture')).id
      topic = (await create('topic', lesson, 'Atividade prática', { topicType: 'activity' })).id
      for (const id of [otherArea, subject, course, module, lesson, topic]) {
        const edited = await request(`/curriculum/items/${id}`, 'PATCH', {
          description: 'Objetivos de aprendizagem',
          priority: 'high',
          difficulty: 'advanced',
          estimatedMinutes: 90,
          tags: ['SQL', 'sql', 'Linux']
        })
        assert.equal(edited.status, 200)
        const item = (await edited.json()).item
        assert.equal(item.estimatedMinutes, 90)
        assert.equal(item.tags.length, 2)
        assert.equal(item.priority, 'high')
        assert.equal((await get(id)).description, 'Objetivos de aprendizagem')
      }
      assert.equal((await get(topic)).topicType, 'activity')
      const temporary = await create('topic', lesson, 'Descartável')
      assert.equal((await request(`/curriculum/items/${temporary.id}`, 'DELETE')).status, 200)
      assert.equal((await request(`/curriculum/items/${temporary.id}`)).status, 404)
      for (const status of ['diagnose', 'studying', 'mastered', 'review', 'paused'])
        assert.equal((await request(`/curriculum/items/${topic}`, 'PATCH', { status })).status, 200)
      assert.equal(
        (await request(`/curriculum/items/${lesson}`, 'PATCH', { status: 'mastered' })).status,
        400
      )
      assert.equal(
        (await request(`/curriculum/items/${topic}`, 'PATCH', { status: 'wrong' })).status,
        400
      )
    })
    await t.test(
      'editor rico, imagens, notas vinculadas e busca textual com ancestrais',
      async () => {
        const form = new FormData()
        form.append(
          'file',
          new File(
            [
              Buffer.from(
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=',
                'base64'
              )
            ],
            'screenshot.png',
            { type: 'image/png' }
          )
        )
        const uploaded = await (
          await app.request('/api/uploads', { method: 'POST', headers: { cookie }, body: form })
        ).json()
        const content = {
          type: 'doc',
          content: [
            {
              type: 'paragraph',
              content: [
                {
                  type: 'text',
                  text: 'conteudo-unico',
                  marks: [{ type: 'link', attrs: { href: 'https://example.com' } }]
                }
              ]
            },
            { type: 'codeBlock', content: [{ type: 'text', text: 'const valor = 42' }] },
            { type: 'image', attrs: { src: uploaded.url } }
          ]
        }
        assert.equal(
          (await request(`/curriculum/items/${lesson}`, 'PATCH', { content })).status,
          200
        )
        assert.equal((await get(lesson)).content?.content?.[2].attrs?.src, uploaded.url)
        assert.equal(
          (await request(`/curriculum/items/${lesson}`, 'PATCH', { content: { type: 'script' } }))
            .status,
          400
        )
        pageId = (
          await request('/pages', 'POST', { title: 'Nota existente' }).then((r) => r.json())
        ).page.id
        assert.equal(
          (await request(`/curriculum/items/${lesson}/notes`, 'POST', { pageId })).status,
          200
        )
        assert.equal(
          (await request(`/curriculum/items/${lesson}/notes`, 'POST', { pageId })).status,
          200
        )
        assert.equal((await get(lesson)).linkedNotes.length, 1)
        assert.equal(
          (await request(`/curriculum/items/${subject}/notes`, 'POST', { pageId })).status,
          400
        )
        const filtered = await request('/curriculum/items?search=conteudo-unico').then((r) =>
          r.json()
        )
        assert.deepEqual(filtered.matchedIds, [lesson])
        assert.equal(filtered.items.length, 5)
        const tagged = await request(
          '/curriculum/items?kind=topic&tag=linux&priority=high&difficulty=advanced&status=paused'
        ).then((r) => r.json())
        assert.deepEqual(tagged.matchedIds, [topic])
        assert.equal(tagged.items.length, 6)
      }
    )
    await t.test(
      'progresso deriva de tópicos dominados, incluindo atividades e pausados no total',
      async () => {
        const second = await create('topic', lesson, 'Revisão')
        await request(`/curriculum/items/${topic}`, 'PATCH', { status: 'mastered' })
        for (const id of [subject, course, module, lesson])
          assert.deepEqual((await get(id)).progress, { total: 2, mastered: 1, percent: 50 })
        await request(`/curriculum/items/${second.id}`, 'PATCH', { status: 'paused' })
        assert.equal((await get(course)).progress.percent, 50)
        await request(`/curriculum/items/${second.id}`, 'DELETE')
        assert.equal((await get(course)).progress.percent, 100)
      }
    )
    await t.test(
      'reorganização preserva IDs, conteúdo, notas e status; ciclos e nível inválido são rejeitados',
      async () => {
        const otherModule = await create('module', course, 'Outro módulo')
        const before = await get(lesson)
        assert.equal(
          (
            await request(`/curriculum/items/${lesson}/move`, 'POST', {
              parentId: otherModule.id,
              position: 0
            })
          ).status,
          200
        )
        const after = await get(lesson)
        assert.equal(after.id, before.id)
        assert.deepEqual(after.content, before.content)
        assert.deepEqual(after.linkedNotes, before.linkedNotes)
        assert.equal((await get(topic)).status, 'mastered')
        assert.equal(
          (await request(`/curriculum/items/${lesson}/move`, 'POST', { parentId: lesson })).status,
          400
        )
        assert.equal(
          (await request(`/curriculum/items/${subject}/move`, 'POST', { parentId: topic })).status,
          400
        )
        assert.equal(
          (await request(`/curriculum/items/${area}/move`, 'POST', { parentId: topic })).status,
          400
        )
        assert.equal(
          (await request(`/curriculum/items/${subject}`, 'PATCH', { kind: 'area' })).status,
          400
        )
        assert.equal(
          (await request(`/curriculum/items/${subject}`, 'PATCH', { parentId: otherArea })).status,
          400
        )
        assert.equal(
          (
            await request(`/curriculum/items/${subject}/move`, 'POST', {
              parentId: otherArea,
              position: 0
            })
          ).status,
          200
        )
        assert.equal((await get(subject)).parentId, otherArea)
        assert.equal((await get(area)).progress.total, 0)
        const second = await create('subject', otherArea, 'Segunda disciplina')
        await request(`/curriculum/items/${second.id}/move`, 'POST', {
          parentId: otherArea,
          position: 0
        })
        const ordered = (await list())
          .filter((item) => item.parentId === otherArea)
          .sort((a, b) => a.position - b.position)
        assert.deepEqual(
          ordered.map((item) => item.id),
          [second.id, subject]
        )
        assert.deepEqual(
          ordered.map((item) => item.position),
          [0, 1]
        )
        assert.throws(
          () =>
            db.prepare('UPDATE curriculum_items SET parent_id=? WHERE id=?').run(topic, subject),
          /hierarchy/
        )
      }
    )
    await t.test(
      'isolamento entre proprietários em leitura, escrita, movimento, cópia, exclusão e vínculos',
      async () => {
        for (const [suffix, method, data] of [
          ['', 'GET', undefined],
          ['', 'PATCH', { title: 'Invasão' }],
          ['', 'DELETE', undefined],
          ['/move', 'POST', { parentId: null }],
          ['/duplicate', 'POST', {}],
          ['/notes', 'POST', { pageId }],
          ['/notes/' + pageId, 'DELETE', undefined]
        ] as const) {
          assert.equal(
            (await request(`/curriculum/items/${lesson}${suffix}`, method, data, otherCookie))
              .status,
            404
          )
        }
        assert.equal(
          (
            await request(
              '/curriculum/items',
              'POST',
              { kind: 'subject', parentId: otherArea, title: 'Invasão' },
              otherCookie
            )
          ).status,
          404
        )
        db.prepare('INSERT INTO pages (id,user_id,parent_id,title,content_json,plain_text,tags_json,pinned,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(
          'foreign-note',
          'other',
          null,
          'Privada',
          '{"type":"doc"}',
          '',
          '[]',
          0,
          '2026-01-01',
          '2026-01-01'
        )
        assert.equal(
          (await request(`/curriculum/items/${lesson}/notes`, 'POST', { pageId: 'foreign-note' }))
            .status,
          404
        )
        assert.throws(
          () =>
            db.prepare('INSERT INTO curriculum_lesson_notes VALUES(?,?,?)').run(
              lesson,
              (
                db.prepare('SELECT user_id FROM curriculum_items WHERE id=?').get(lesson) as {
                  user_id: string
                }
              ).user_id,
              'foreign-note'
            ),
          /ownership/
        )
        assert.equal(
          (await request('/curriculum/items', 'GET', undefined, otherCookie).then((r) => r.json()))
            .items.length,
          0
        )
      }
    )
    await t.test(
      'duplicação recursiva copia conteúdo e vínculos sem compartilhar IDs de currículo',
      async () => {
        const before = await list(),
          copied = await request(`/curriculum/items/${course}/duplicate`, 'POST', {}).then((r) =>
            r.json()
          )
        assert.notEqual(copied.item.id, course)
        assert.equal(copied.item.progress.percent, 100)
        const added = (await list()).filter((item) => !before.some((old) => old.id === item.id))
        assert.equal(added.length, 5)
        const copiedLesson = added.find((item) => item.kind === 'lesson')!
        assert.deepEqual((await get(copiedLesson.id)).content, (await get(lesson)).content)
        assert.deepEqual((await get(copiedLesson.id)).linkedNotes, [
          { id: pageId, title: 'Nota existente' }
        ])
        const copiedTopic = added.find((item) => item.kind === 'topic')!
        await request(`/curriculum/items/${copiedTopic.id}`, 'PATCH', { status: 'review' })
        assert.equal((await get(topic)).status, 'mastered')
        assert.equal((await request(`/curriculum/items/${copied.item.id}`, 'DELETE')).status, 409)
        assert.equal(
          (await request(`/curriculum/items/${copied.item.id}?subtree=true`, 'DELETE')).status,
          200
        )
        assert.equal((await request(`/pages/${pageId}`)).status, 200)
      }
    )
    await t.test(
      'backup V2 restaura currículo, rich text, tags, estados e vínculo remapeado; V1 continua aceito',
      async () => {
        const backup = await request('/backup').then((r) => r.json()),
          before = await list()
        assert.equal(backup.version, 6)
        assert.equal(backup.curriculum.length, before.length)
        const imported = await request('/backup/import', 'POST', backup)
        assert.equal(imported.status, 200, await imported.clone().text())
        assert.equal((await imported.json()).importedCurriculum, before.length)
        const added = (await list()).filter((item) => !before.some((old) => old.id === item.id)),
          restoredLesson = added.find((item) => item.kind === 'lesson')!
        const restored = await get(restoredLesson.id)
        assert.equal(restored.linkedNotes.length, 1)
        assert.notEqual(restored.linkedNotes[0].id, pageId)
        assert.notEqual(
          restored.content?.content?.[2].attrs?.src,
          (await get(lesson)).content?.content?.[2].attrs?.src
        )
        assert.deepEqual(restored.tags, (await get(lesson)).tags)
        const files = readdirSync(join(directory, 'uploads')).sort(),
          count = (await list()).length
        const pageCount = (await request('/pages').then((r) => r.json())).pages.length
        db.exec(
          "CREATE TEMP TRIGGER fixture_fail_curriculum BEFORE INSERT ON curriculum_items BEGIN SELECT RAISE(ABORT,'fixture failure'); END"
        )
        try {
          const failed = await request('/backup/import', 'POST', backup)
          assert.equal(failed.status, 400)
          assert.equal((await request('/pages').then((r) => r.json())).pages.length, pageCount)
          assert.equal((await list()).length, count)
          assert.deepEqual(readdirSync(join(directory, 'uploads')).sort(), files)
        } finally {
          db.exec('DROP TRIGGER fixture_fail_curriculum')
        }
        backup.curriculum.find((item: { kind: string }) => item.kind === 'subject').parentId =
          'invalid'
        assert.equal((await request('/backup/import', 'POST', backup)).status, 400)
        assert.equal((await list()).length, count)
        assert.deepEqual(readdirSync(join(directory, 'uploads')).sort(), files)
        assert.equal(
          (
            await request('/backup/import', 'POST', {
              format: 'lm-study-hub-backup',
              version: 1,
              pages: [],
              uploads: []
            })
          ).status,
          200
        )
        assert.equal((await list()).length, count)
      }
    )
    await t.test(
      'exclusão em cada nível remove só a subárvore; notas e imagens permanecem',
      async () => {
        const imageCount = readdirSync(join(directory, 'uploads')).length
        for (const kind of ['topic', 'lesson', 'module', 'course', 'subject', 'area']) {
          const candidate = (await list()).find((item) => item.kind === kind)
          assert.ok(candidate)
          assert.equal(
            (await request(`/curriculum/items/${candidate.id}?subtree=true`, 'DELETE')).status,
            200
          )
          assert.equal((await request(`/curriculum/items/${candidate.id}`)).status, 404)
        }
        assert.equal((await request(`/pages/${pageId}`)).status, 200)
        assert.equal(readdirSync(join(directory, 'uploads')).length, imageCount)
        assert.deepEqual(db.pragma('foreign_key_check'), [])
      }
    )
  } finally {
    db.close()
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep))
    assert.ok(directory.includes('lm-curriculum-test-'))
    rmSync(directory, { recursive: true, force: true })
  }
})

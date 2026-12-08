import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SMART_FOLDERS, matchesSmartFolder, type SmartFolder } from './smartFolders.ts'
import type { PageMeta } from '../../types.ts'

const nowMs = Date.parse('2026-12-07T12:00:00Z')

const mkPage = (partial: Partial<PageMeta>): PageMeta => ({
  id: 'p1',
  parentId: null,
  title: 'Mitose e Meiose',
  preview: 'Resumo de Biologia celular',
  tags: ['biologia'],
  pinned: false,
  createdAt: '2026-11-01T12:00:00Z',
  updatedAt: '2026-12-05T12:00:00Z',
  ...partial
})

test('pastas inteligentes filtram por período, tag, termo e favoritos sem mover originais', () => {
  const recentBio = mkPage({ id: 'p1', updatedAt: '2026-12-05T12:00:00Z' })
  const staleBio = mkPage({ id: 'p2', updatedAt: '2026-11-10T12:00:00Z' })

  const weekFolder = DEFAULT_SMART_FOLDERS.find((f) => f.id === 'builtin-week')!
  const staleFolder = DEFAULT_SMART_FOLDERS.find((f) => f.id === 'builtin-stale')!

  assert.equal(matchesSmartFolder(recentBio, false, weekFolder, nowMs), true)
  assert.equal(matchesSmartFolder(staleBio, false, weekFolder, nowMs), false)
  assert.equal(matchesSmartFolder(staleBio, false, staleFolder, nowMs), true)
  assert.equal(matchesSmartFolder(recentBio, true, weekFolder, nowMs), false)

  const customBioStale: SmartFolder = {
    id: 'custom-1',
    name: 'Biologia sem revisão',
    tag: 'biologia',
    notUpdatedWithinDays: 14
  }
  assert.equal(matchesSmartFolder(staleBio, false, customBioStale, nowMs), true)
  assert.equal(matchesSmartFolder(recentBio, false, customBioStale, nowMs), false)
})

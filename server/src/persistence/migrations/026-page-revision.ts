import type { Migration } from './types.js'

export const pageRevision: Migration = {
  version: 26,
  name: 'page_revision',
  up(db) {
    const columns = db.prepare(`PRAGMA table_info(pages)`).all() as Array<{ name: string }>
    if (!columns.some((col) => col.name === 'version')) {
      db.exec(`ALTER TABLE pages ADD COLUMN version INTEGER NOT NULL DEFAULT 1;`)
    }
  }
}

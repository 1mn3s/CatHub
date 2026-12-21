import type { Migration } from './types.js'

const ATTACHMENT_URL_RE = /\/api\/(?:uploads\/[0-9a-f-]{8,64}|workspace\/assets\/[a-z0-9_-]{1,100})/gi

export function extractAttachmentUrlsFromContent(contentJson: string): string[] {
  if (!contentJson || (!contentJson.includes('/api/uploads/') && !contentJson.includes('/api/workspace/assets/'))) {
    return []
  }
  const found = new Set<string>()
  ATTACHMENT_URL_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = ATTACHMENT_URL_RE.exec(contentJson)) !== null) {
    found.add(match[0])
  }
  return [...found]
}

export const performanceAndSyncSeq: Migration = {
  version: 36,
  name: 'performance_and_sync_seq',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS page_attachment_refs (
        user_id TEXT NOT NULL,
        url TEXT NOT NULL,
        page_id TEXT NOT NULL,
        PRIMARY KEY (user_id, url, page_id),
        FOREIGN KEY (page_id) REFERENCES pages(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_page_attachment_refs_user_url
        ON page_attachment_refs (user_id, url);
      CREATE INDEX IF NOT EXISTS idx_page_attachment_refs_page
        ON page_attachment_refs (page_id);

      CREATE TABLE IF NOT EXISTS page_attachment_refs_dirty (
        page_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_page_attachment_refs_dirty_user
        ON page_attachment_refs_dirty (user_id);

      CREATE TRIGGER IF NOT EXISTS trg_pages_att_refs_ins AFTER INSERT ON pages BEGIN
        DELETE FROM page_attachment_refs_dirty WHERE page_id = NEW.id;
        INSERT INTO page_attachment_refs_dirty(page_id, user_id)
        VALUES (NEW.id, NEW.user_id);
      END;

      CREATE TRIGGER IF NOT EXISTS trg_pages_att_refs_upd AFTER UPDATE OF content_json ON pages BEGIN
        DELETE FROM page_attachment_refs_dirty WHERE page_id = NEW.id;
        INSERT INTO page_attachment_refs_dirty(page_id, user_id)
        VALUES (NEW.id, NEW.user_id);
      END;

      CREATE TRIGGER IF NOT EXISTS trg_pages_att_refs_del AFTER DELETE ON pages BEGIN
        DELETE FROM page_attachment_refs WHERE page_id = OLD.id;
        DELETE FROM page_attachment_refs_dirty WHERE page_id = OLD.id;
      END;

      CREATE TABLE IF NOT EXISTS sync_change_log (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        entity_type TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        action TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (user_id, entity_type, entity_id)
      );
      CREATE INDEX IF NOT EXISTS idx_sync_change_log_user_seq
        ON sync_change_log (user_id, seq);

      CREATE TABLE IF NOT EXISTS sync_peer_cursors (
        user_id TEXT NOT NULL,
        server_url TEXT NOT NULL,
        mode TEXT NOT NULL,
        last_remote_seq INTEGER NOT NULL DEFAULT 0,
        last_local_seq INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, server_url, mode)
      );

      CREATE TRIGGER IF NOT EXISTS trg_pages_sync_seq_ins AFTER INSERT ON pages BEGIN
        DELETE FROM sync_change_log WHERE user_id = NEW.user_id AND entity_type = 'page' AND entity_id = NEW.id;
        INSERT INTO sync_change_log(user_id, entity_type, entity_id, action, updated_at)
        VALUES (NEW.user_id, 'page', NEW.id, 'upsert', NEW.updated_at);
      END;

      CREATE TRIGGER IF NOT EXISTS trg_pages_sync_seq_upd AFTER UPDATE ON pages BEGIN
        DELETE FROM sync_change_log WHERE user_id = NEW.user_id AND entity_type = 'page' AND entity_id = NEW.id;
        INSERT INTO sync_change_log(user_id, entity_type, entity_id, action, updated_at)
        VALUES (NEW.user_id, 'page', NEW.id, 'upsert', NEW.updated_at);
      END;

      CREATE TRIGGER IF NOT EXISTS trg_pages_sync_seq_del AFTER DELETE ON pages BEGIN
        DELETE FROM sync_change_log WHERE user_id = OLD.user_id AND entity_type = 'page' AND entity_id = OLD.id;
        INSERT INTO sync_change_log(user_id, entity_type, entity_id, action, updated_at)
        VALUES (
          OLD.user_id,
          'page',
          OLD.id,
          'delete',
          COALESCE(
            (SELECT deleted_at FROM sync_tombstones WHERE user_id = OLD.user_id AND entity_type = 'page' AND entity_id = OLD.id),
            strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          )
        );
      END;

      CREATE TRIGGER IF NOT EXISTS trg_tombstones_sync_seq_ins AFTER INSERT ON sync_tombstones
      WHEN NEW.entity_type = 'page' AND NOT EXISTS (SELECT 1 FROM pages WHERE id = NEW.entity_id AND user_id = NEW.user_id)
      BEGIN
        DELETE FROM sync_change_log WHERE user_id = NEW.user_id AND entity_type = 'page' AND entity_id = NEW.entity_id;
        INSERT INTO sync_change_log(user_id, entity_type, entity_id, action, updated_at)
        VALUES (NEW.user_id, 'page', NEW.entity_id, 'delete', NEW.deleted_at);
      END;

      CREATE TRIGGER IF NOT EXISTS trg_vault_sync_seq_ins AFTER INSERT ON sync_vault_items BEGIN
        DELETE FROM sync_change_log WHERE user_id = NEW.user_id AND entity_type = ('vault:' || NEW.entity_type) AND entity_id = NEW.entity_id;
        INSERT INTO sync_change_log(user_id, entity_type, entity_id, action, updated_at)
        VALUES (
          NEW.user_id,
          'vault:' || NEW.entity_type,
          NEW.entity_id,
          CASE WHEN NEW.deleted_at IS NULL THEN 'upsert' ELSE 'delete' END,
          NEW.updated_at
        );
      END;

      CREATE TRIGGER IF NOT EXISTS trg_vault_sync_seq_upd AFTER UPDATE ON sync_vault_items BEGIN
        DELETE FROM sync_change_log WHERE user_id = NEW.user_id AND entity_type = ('vault:' || NEW.entity_type) AND entity_id = NEW.entity_id;
        INSERT INTO sync_change_log(user_id, entity_type, entity_id, action, updated_at)
        VALUES (
          NEW.user_id,
          'vault:' || NEW.entity_type,
          NEW.entity_id,
          CASE WHEN NEW.deleted_at IS NULL THEN 'upsert' ELSE 'delete' END,
          NEW.updated_at
        );
      END;
    `)

    const pendingRefs: Array<[string, string, string]> = []
    for (const row of db
      .prepare(
        `SELECT id, user_id, content_json FROM pages
         WHERE instr(content_json, '/api/uploads/') > 0
            OR instr(content_json, '/api/workspace/assets/') > 0`
      )
      .iterate() as Iterable<{
      id: string
      user_id: string
      content_json: string
    }>) {
      for (const url of extractAttachmentUrlsFromContent(row.content_json)) {
        pendingRefs.push([row.user_id, url, row.id])
      }
    }
    const insertRef = db.prepare(
      'INSERT OR IGNORE INTO page_attachment_refs(user_id, url, page_id) VALUES (?, ?, ?)'
    )
    for (const [userId, url, pageId] of pendingRefs) {
      insertRef.run(userId, url, pageId)
    }

    // Backfill monotonic sync change log for existing rows
    db.exec(`
      INSERT OR IGNORE INTO sync_change_log(user_id, entity_type, entity_id, action, updated_at)
      SELECT user_id, 'page', id, 'upsert', updated_at FROM pages ORDER BY updated_at ASC, id ASC;

      INSERT OR IGNORE INTO sync_change_log(user_id, entity_type, entity_id, action, updated_at)
      SELECT user_id, 'page', entity_id, 'delete', deleted_at FROM sync_tombstones
      WHERE entity_type = 'page'
        AND NOT EXISTS (SELECT 1 FROM pages p WHERE p.id = sync_tombstones.entity_id AND p.user_id = sync_tombstones.user_id)
      ORDER BY deleted_at ASC, entity_id ASC;

      INSERT OR IGNORE INTO sync_change_log(user_id, entity_type, entity_id, action, updated_at)
      SELECT user_id, 'vault:' || entity_type, entity_id, CASE WHEN deleted_at IS NULL THEN 'upsert' ELSE 'delete' END, updated_at
      FROM sync_vault_items ORDER BY updated_at ASC, entity_id ASC;
    `)
  }
}

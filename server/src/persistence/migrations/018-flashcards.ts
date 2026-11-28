import type { Migration } from './types.js'

export const flashcards: Migration = {
  version: 18,
  name: 'flashcards',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS flashcards (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        deck TEXT NOT NULL DEFAULT 'Geral',
        card_type TEXT NOT NULL DEFAULT 'basic',
        front TEXT NOT NULL,
        back TEXT NOT NULL,
        page_id TEXT DEFAULT NULL,
        curriculum_item_id TEXT DEFAULT NULL,
        ease_factor REAL NOT NULL DEFAULT 2.5,
        interval_days INTEGER NOT NULL DEFAULT 0,
        repetitions INTEGER NOT NULL DEFAULT 0,
        lapses INTEGER NOT NULL DEFAULT 0,
        due_at TEXT NOT NULL,
        suspended INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY(page_id) REFERENCES pages(id) ON DELETE SET NULL,
        FOREIGN KEY(curriculum_item_id) REFERENCES curriculum_items(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_flashcards_user_due
        ON flashcards(user_id, suspended, due_at);
      CREATE INDEX IF NOT EXISTS idx_flashcards_user_deck
        ON flashcards(user_id, deck);
      CREATE INDEX IF NOT EXISTS idx_flashcards_page
        ON flashcards(user_id, page_id);

      CREATE TABLE IF NOT EXISTS flashcard_reviews (
        id TEXT PRIMARY KEY,
        card_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        rating INTEGER NOT NULL,
        previous_interval INTEGER NOT NULL,
        next_interval INTEGER NOT NULL,
        reviewed_at TEXT NOT NULL,
        FOREIGN KEY(card_id) REFERENCES flashcards(id) ON DELETE CASCADE,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_flashcard_reviews_user_date
        ON flashcard_reviews(user_id, reviewed_at DESC);
    `)
  }
}

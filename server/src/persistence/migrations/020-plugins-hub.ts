import type { Migration } from './types.js'

export const pluginsHub: Migration = {
  version: 20,
  name: 'plugins_hub',
  up(db) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS plugin_states (
        user_id TEXT NOT NULL,
        plugin_id TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        config_json TEXT NOT NULL DEFAULT '{}',
        updated_at TEXT NOT NULL,
        PRIMARY KEY (user_id, plugin_id),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS calendar_feeds (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        provider TEXT NOT NULL DEFAULT 'ical',
        url TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#3b82f6',
        enabled INTEGER NOT NULL DEFAULT 1,
        last_synced_at TEXT DEFAULT NULL,
        last_error TEXT DEFAULT NULL,
        event_count INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_calendar_feeds_user
        ON calendar_feeds(user_id, created_at DESC);

      CREATE TABLE IF NOT EXISTS calendar_events (
        id TEXT PRIMARY KEY,
        feed_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        uid TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL DEFAULT '',
        location TEXT NOT NULL DEFAULT '',
        url TEXT NOT NULL DEFAULT '',
        start_at TEXT NOT NULL,
        end_at TEXT NOT NULL,
        all_day INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'confirmed',
        recurrence_rule TEXT DEFAULT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (feed_id) REFERENCES calendar_feeds(id) ON DELETE CASCADE,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_calendar_events_user_range
        ON calendar_events(user_id, start_at, end_at);
      CREATE INDEX IF NOT EXISTS idx_calendar_events_feed
        ON calendar_events(feed_id);

      CREATE TABLE IF NOT EXISTS finance_accounts (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'checking',
        institution TEXT NOT NULL DEFAULT '',
        color TEXT NOT NULL DEFAULT '#277966',
        initial_balance_cents INTEGER NOT NULL DEFAULT 0,
        credit_limit_cents INTEGER NOT NULL DEFAULT 0,
        closing_day INTEGER DEFAULT NULL,
        due_day INTEGER DEFAULT NULL,
        archived INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_finance_accounts_user
        ON finance_accounts(user_id, archived, created_at);

      CREATE TABLE IF NOT EXISTS finance_categories (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        kind TEXT NOT NULL,
        color TEXT NOT NULL DEFAULT '#64748b',
        icon TEXT NOT NULL DEFAULT 'tag',
        is_default INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_finance_categories_user
        ON finance_categories(user_id, kind, name);

      CREATE TABLE IF NOT EXISTS finance_transactions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        account_id TEXT NOT NULL,
        target_account_id TEXT DEFAULT NULL,
        category_id TEXT DEFAULT NULL,
        description TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        amount_cents INTEGER NOT NULL,
        occurred_on TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'paid',
        installment_group_id TEXT DEFAULT NULL,
        installment_number INTEGER DEFAULT NULL,
        installment_total INTEGER DEFAULT NULL,
        recurrence_group_id TEXT DEFAULT NULL,
        recurrence_freq TEXT DEFAULT NULL,
        tags_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (account_id) REFERENCES finance_accounts(id) ON DELETE CASCADE,
        FOREIGN KEY (target_account_id) REFERENCES finance_accounts(id) ON DELETE SET NULL,
        FOREIGN KEY (category_id) REFERENCES finance_categories(id) ON DELETE SET NULL
      );
      CREATE INDEX IF NOT EXISTS idx_finance_tx_user_date
        ON finance_transactions(user_id, occurred_on DESC, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_finance_tx_user_account
        ON finance_transactions(user_id, account_id, occurred_on DESC);
      CREATE INDEX IF NOT EXISTS idx_finance_tx_group
        ON finance_transactions(user_id, installment_group_id, recurrence_group_id);

      CREATE TABLE IF NOT EXISTS finance_budgets (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        category_id TEXT NOT NULL,
        month TEXT NOT NULL,
        limit_cents INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        UNIQUE (user_id, category_id, month),
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
        FOREIGN KEY (category_id) REFERENCES finance_categories(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_finance_budgets_user_month
        ON finance_budgets(user_id, month);

      CREATE TABLE IF NOT EXISTS finance_goals (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        target_cents INTEGER NOT NULL,
        current_cents INTEGER NOT NULL DEFAULT 0,
        target_date TEXT DEFAULT NULL,
        color TEXT NOT NULL DEFAULT '#277966',
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_finance_goals_user
        ON finance_goals(user_id, created_at DESC);
    `)
  }
}

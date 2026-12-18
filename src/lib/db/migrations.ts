import type { Db } from './client';

/**
 * Every table except `profiles` and `sessions` belongs to one profile (`profile_id`),
 * and every query must be scoped by it. Money is stored as integer cents.
 * Add new migrations at the END of this list; never edit an old one.
 */
export const MIGRATIONS: { version: number; sql: string }[] = [
  {
    version: 1,
    sql: `
CREATE TABLE profiles (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  initial TEXT NOT NULL,
  avatar TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  palette TEXT NOT NULL DEFAULT 'teal',
  mode TEXT NOT NULL DEFAULT 'auto',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,                -- sha256 of the cookie token, never the token itself
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE categories (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  grp TEXT NOT NULL CHECK (grp IN ('Income','Expenses','Bills','Savings','Investments','Debts')),
  name TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0,
  UNIQUE (profile_id, grp, name)
);

CREATE TABLE accounts (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('credit','checking','savings','cash','investment')),
  bank TEXT,
  last4 TEXT,
  credit_limit_cents INTEGER,
  import_pdfs INTEGER NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0,
  UNIQUE (profile_id, name)
);

CREATE TABLE transactions (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  date TEXT NOT NULL,                 -- YYYY-MM-DD
  grp TEXT CHECK (grp IS NULL OR grp IN ('Income','Expenses','Bills','Savings','Investments','Debts')),  -- NULL = not categorized yet
  sub TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL,      -- full amount; negative = refund
  description TEXT NOT NULL DEFAULT '',
  raw_description TEXT NOT NULL DEFAULT '',
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  source TEXT NOT NULL DEFAULT 'manual',   -- manual | sheet | pdf
  note TEXT NOT NULL DEFAULT '',
  tags TEXT NOT NULL DEFAULT '[]',
  flag TEXT,                          -- why this row needs a look (shown to the user)
  fingerprint TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (profile_id, fingerprint)
);
CREATE INDEX idx_tx_profile_date ON transactions (profile_id, date);

CREATE TABLE bills (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  cycle TEXT NOT NULL DEFAULT 'Monthly',
  due_day INTEGER,
  amount_cents INTEGER,
  UNIQUE (profile_id, name)
);

CREATE TABLE debts (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  balance_cents INTEGER,
  due_day INTEGER,
  min_payment_cents INTEGER,
  interest TEXT,
  notes TEXT NOT NULL DEFAULT '',
  UNIQUE (profile_id, name)
);

CREATE TABLE goals (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  target_cents INTEGER,
  starting_cents INTEGER NOT NULL DEFAULT 0,
  monthly_cents INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  sort INTEGER NOT NULL DEFAULT 0,
  UNIQUE (profile_id, name)
);

-- Planned amounts apply from \`month\` onward until a later row changes them.
CREATE TABLE budgets (
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  month TEXT NOT NULL,                -- YYYY-MM
  grp TEXT NOT NULL CHECK (grp IN ('Income','Expenses','Bills','Savings','Investments','Debts')),
  sub TEXT NOT NULL,
  planned_cents INTEGER NOT NULL,
  PRIMARY KEY (profile_id, month, grp, sub)
);
`,
  },
  {
    version: 2,
    sql: `
-- Statement PDFs: what was read, what is waiting for review, and your own category rules.
CREATE TABLE statements (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  bank TEXT NOT NULL,
  account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
  period_start TEXT,
  period_end TEXT,
  new_balance_cents INTEGER,
  minimum_due_cents INTEGER,
  due_date TEXT,
  credit_limit_cents INTEGER,
  warnings TEXT NOT NULL DEFAULT '[]',
  payments_skipped INTEGER NOT NULL DEFAULT 0,
  duplicates_skipped INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'review' CHECK (status IN ('review','added','discarded')),
  rows_added INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_statements_profile ON statements (profile_id, status);

CREATE TABLE import_rows (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  statement_id INTEGER NOT NULL REFERENCES statements(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  grp TEXT CHECK (grp IS NULL OR grp IN ('Income','Expenses','Bills','Savings','Investments','Debts')),
  sub TEXT NOT NULL DEFAULT '',
  amount_cents INTEGER NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  raw_description TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'purchase',
  fingerprint TEXT NOT NULL,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_import_rows_statement ON import_rows (profile_id, statement_id);

CREATE TABLE rules (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  contains TEXT NOT NULL COLLATE NOCASE,
  grp TEXT NOT NULL CHECK (grp IN ('Income','Expenses','Bills','Savings','Investments','Debts')),
  sub TEXT NOT NULL DEFAULT '',
  UNIQUE (profile_id, contains)
);

ALTER TABLE transactions ADD COLUMN statement_id INTEGER REFERENCES statements(id) ON DELETE SET NULL;
`,
  },
  {
    version: 3,
    sql: `
-- Sharing purchases between two profiles. The payer's transaction keeps its full amount (so statements still match);
-- other_share_cents is the part that belongs to the other person. They get their own entry (source 'shared').
CREATE TABLE splits (
  id INTEGER PRIMARY KEY,
  payer_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  other_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  payer_tx_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id) ON DELETE CASCADE,
  other_tx_id INTEGER REFERENCES transactions(id) ON DELETE SET NULL,
  method TEXT NOT NULL CHECK (method IN ('equal','amount','percent','all')),
  method_value TEXT NOT NULL DEFAULT '',
  total_cents INTEGER NOT NULL,
  share_cents INTEGER NOT NULL,
  tx_date TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  sub_label TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','seen','disputed')),
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (payer_id <> other_id)
);
CREATE INDEX idx_splits_pair ON splits (payer_id, other_id);
CREATE INDEX idx_splits_other ON splits (other_id, status);

CREATE TABLE settlements (
  id INTEGER PRIMARY KEY,
  from_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  to_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  date TEXT NOT NULL,
  how TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK (from_id <> to_id)
);

ALTER TABLE transactions ADD COLUMN other_share_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE transactions ADD COLUMN split_id INTEGER REFERENCES splits(id) ON DELETE SET NULL;
`,
  },
  {
    version: 4,
    sql: `
-- A rule (or an imported statement row) can suggest splitting equally with another profile.
ALTER TABLE rules ADD COLUMN split_with_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL;
ALTER TABLE import_rows ADD COLUMN split_with_id INTEGER REFERENCES profiles(id) ON DELETE SET NULL;
`,
  },
  {
    version: 5,
    sql: `
-- Account balances over time (net worth), a savings-rate target, and subscriptions you chose to hide.
CREATE TABLE balances (
  id INTEGER PRIMARY KEY,
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  balance_cents INTEGER NOT NULL,  -- for a credit card: what you owe, as a positive number
  source TEXT NOT NULL DEFAULT 'manual',
  UNIQUE (account_id, date)
);
CREATE INDEX idx_balances_profile ON balances (profile_id, date);

ALTER TABLE profiles ADD COLUMN savings_target_pct INTEGER NOT NULL DEFAULT 15;

CREATE TABLE hidden_subscriptions (
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  PRIMARY KEY (profile_id, key)
);
`,
  },
  {
    version: 6,
    sql: `
-- Saved month summaries from the Ask page, and whether merchant names may be sent to Gemini (off by default).
CREATE TABLE summaries (
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  month TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (profile_id, month)
);
ALTER TABLE profiles ADD COLUMN ai_share_merchants INTEGER NOT NULL DEFAULT 0;
`,
  },
  {
    version: 7,
    sql: `
-- Rollover: the cash you carry from month to month. It starts from an opening balance in a chosen month
-- (NULL = not set) and then adds each month's leftover.
ALTER TABLE profiles ADD COLUMN opening_balance_cents INTEGER;
ALTER TABLE profiles ADD COLUMN opening_month TEXT;
`,
  },
  {
    version: 8,
    sql: `
-- "Saved" can include the money you didn't spend (on by default), not only Savings and Investments transactions.
ALTER TABLE profiles ADD COLUMN count_unspent_as_saved INTEGER NOT NULL DEFAULT 1;
`,
  },
  {
    version: 9,
    sql: `
-- CSV imports: where a batch came from, and the column mapping remembered for an account whose file isn't recognized automatically.
ALTER TABLE statements ADD COLUMN source TEXT NOT NULL DEFAULT 'pdf';
ALTER TABLE accounts ADD COLUMN csv_mapping TEXT;
`,
  },
  {
    version: 10,
    sql: `
-- Ticking a shared item as paid records a payment tied to that item. If the item goes away, so does that payment.
ALTER TABLE settlements ADD COLUMN split_id INTEGER REFERENCES splits(id) ON DELETE CASCADE;
CREATE INDEX idx_settlements_split ON settlements (split_id);
`,
  },
  {
    version: 11,
    sql: `
-- "Worth a look" alerts you dismissed. The key includes what the alert was about (the new price, the due date…),
-- so the same thing changing again shows up again.
CREATE TABLE dismissed_alerts (
  profile_id INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  PRIMARY KEY (profile_id, key)
);
`,
  },
  {
    version: 12,
    sql: `
-- A copy of a profile taken just before it is deleted, for a hosted database (where there is no file to copy).
-- No foreign key on purpose: it must survive the profile. Only whoever runs the database can read or restore it.
CREATE TABLE profile_archives (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  profile_name TEXT NOT NULL,
  archived_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  data TEXT NOT NULL
);
`,
  },
  {
    version: 13,
    sql: `
-- One row, touched once a day by the scheduled keep-alive call, so a hosted database never counts as idle.
CREATE TABLE keepalive (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  pinged_at TEXT NOT NULL
);
`,
  },
  {
    version: 14,
    sql: `
-- Login attempts, kept in the database so the limit holds even when a host runs many copies of the app.
CREATE TABLE login_attempts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX login_attempts_key ON login_attempts (key, at);
`,
  },
  {
    version: 15,
    sql: `
-- A profile picture is one of a fixed set of drawings (see AVATAR_SYMBOLS); empty means show the initial.
ALTER TABLE profiles ADD COLUMN symbol TEXT NOT NULL DEFAULT '';
`,
  },
];

/**
 * Applies the migrations that have not run yet. The version is kept in a `schema_migrations` table
 * (a hosted Turso database does not allow `PRAGMA user_version`). An older local file that tracked its version with
 * that pragma is adopted on first run.
 */
export async function migrate(db: Db): Promise<void> {
  await db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)');
  let current = ((await db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get()) as { v: number | null }).v;
  if (current === null) {
    let legacy = 0;
    try { legacy = Number(await db.pragma('user_version', { simple: true })) || 0; } catch { /* a hosted database has none */ }
    if (legacy > 0) await db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(legacy);
    current = legacy;
  }
  for (const m of MIGRATIONS) {
    if (m.version <= current) continue;
    await db.transaction(async (db) => {
      // another copy of the app may have just applied it (several start at once on a host): look again inside the lock
      if (await db.prepare('SELECT 1 AS done FROM schema_migrations WHERE version = ?').get(m.version)) return;
      await db.exec(m.sql);
      await db.prepare('INSERT INTO schema_migrations (version) VALUES (?)').run(m.version);
    });
  }
}

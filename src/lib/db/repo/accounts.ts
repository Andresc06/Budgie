import type { CsvMapping } from '@/lib/import/csv';
import type { Db } from '@/lib/db/client';
import { AppError } from '@/lib/errors';
import { ACCOUNT_TYPES, type AccountType } from '@/lib/constants';

export interface Account {
  id: number;
  name: string;
  type: AccountType;
  bank: string | null;
  last4: string | null;
  creditLimitCents: number | null;
  importPdfs: boolean;
  archived: boolean;
  /** Column mapping remembered for CSV files (JSON), when the file isn't recognized automatically. */
  csvMapping?: CsvMapping | null;
}

export interface AccountInput {
  name: string;
  type: AccountType;
  bank?: string | null;
  last4?: string | null;
  creditLimitCents?: number | null;
  importPdfs?: boolean;
}

function parseMapping(v: unknown): CsvMapping | null {
  if (typeof v !== 'string' || !v) return null;
  try { const m = JSON.parse(v) as CsvMapping; return typeof m?.date === 'string' && typeof m?.description === 'string' ? m : null; } catch { return null; }
}

export async function saveCsvMapping(db: Db, profileId: number, accountId: number, mapping: CsvMapping): Promise<void> {
  await db.prepare('UPDATE accounts SET csv_mapping = ? WHERE id = ? AND profile_id = ?').run(JSON.stringify(mapping), accountId, profileId);
}

const toAccount = (r: Record<string, unknown>): Account => ({
  id: r.id as number,
  name: r.name as string,
  type: r.type as AccountType,
  bank: (r.bank as string | null) ?? null,
  last4: (r.last4 as string | null) ?? null,
  creditLimitCents: (r.credit_limit_cents as number | null) ?? null,
  importPdfs: r.import_pdfs === 1,
  csvMapping: parseMapping(r.csv_mapping),
  archived: r.archived === 1,
});

function clean(input: AccountInput) {
  const name = input.name.trim();
  if (!name) throw new AppError('Give the account a name.');
  if (!(ACCOUNT_TYPES as readonly string[]).includes(input.type)) throw new AppError('Choose an account type.');
  const last4 = (input.last4 ?? '').trim();
  if (last4 !== '' && !/^\d{4}$/.test(last4)) throw new AppError('The last 4 digits must be exactly 4 digits.');
  return {
    name,
    type: input.type,
    bank: input.bank?.trim() || null,
    last4: last4 || null,
    limit: input.type === 'credit' && input.creditLimitCents && input.creditLimitCents > 0 ? Math.round(input.creditLimitCents) : null,
    importPdfs: input.importPdfs ? 1 : 0,
  };
}

export async function listAccounts(db: Db, profileId: number, opts: { includeArchived?: boolean } = {}): Promise<Account[]> {
  const rows = await db
    .prepare(`SELECT * FROM accounts WHERE profile_id = ? ${opts.includeArchived ? '' : 'AND archived = 0'} ORDER BY sort, id`)
    .all(profileId) as Record<string, unknown>[];
  return rows.map(toAccount);
}

export async function getAccount(db: Db, profileId: number, id: number): Promise<Account | undefined> {
  const r = await db.prepare('SELECT * FROM accounts WHERE id = ? AND profile_id = ?').get(id, profileId) as Record<string, unknown> | undefined;
  return r ? toAccount(r) : undefined;
}

export async function createAccount(db: Db, profileId: number, input: AccountInput): Promise<Account> {
  const c = clean(input);
  if (await db.prepare('SELECT 1 FROM accounts WHERE profile_id = ? AND name = ?').get(profileId, c.name)) {
    throw new AppError('You already have an account with that name.');
  }
  const next = (await db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM accounts WHERE profile_id = ?').get(profileId) as { n: number }).n;
  const info = await db
    .prepare('INSERT INTO accounts (profile_id, name, type, bank, last4, credit_limit_cents, import_pdfs, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(profileId, c.name, c.type, c.bank, c.last4, c.limit, c.importPdfs, next);
  return (await getAccount(db, profileId, Number(info.lastInsertRowid)))!;
}

export async function updateAccount(db: Db, profileId: number, id: number, input: AccountInput): Promise<Account> {
  if (!await getAccount(db, profileId, id)) throw new AppError('Account not found.');
  const c = clean(input);
  if (await db.prepare('SELECT 1 FROM accounts WHERE profile_id = ? AND name = ? AND id <> ?').get(profileId, c.name, id)) {
    throw new AppError('You already have an account with that name.');
  }
  await db.prepare('UPDATE accounts SET name = ?, type = ?, bank = ?, last4 = ?, credit_limit_cents = ?, import_pdfs = ? WHERE id = ? AND profile_id = ?')
    .run(c.name, c.type, c.bank, c.last4, c.limit, c.importPdfs, id, profileId);
  return (await getAccount(db, profileId, id))!;
}

/** Hides an account from menus and imports. Its past transactions stay. */
export async function archiveAccount(db: Db, profileId: number, id: number): Promise<void> {
  const info = await db.prepare('UPDATE accounts SET archived = 1 WHERE id = ? AND profile_id = ?').run(id, profileId);
  if (info.changes === 0) throw new AppError('Account not found.');
}

/** Finds an account by name, creating it if it is new. Used when importing a spreadsheet. */
export async function ensureAccount(db: Db, profileId: number, input: AccountInput): Promise<{ id: number; created: boolean }> {
  const existing = await db.prepare('SELECT id FROM accounts WHERE profile_id = ? AND name = ?').get(profileId, input.name.trim()) as { id: number } | undefined;
  if (existing) return { id: existing.id, created: false };
  return { id: (await createAccount(db, profileId, input)).id, created: true };
}

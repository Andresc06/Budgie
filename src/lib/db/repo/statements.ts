import type { Db } from '@/lib/db/client';
import { AppError } from '@/lib/errors';
import { toCents as sharedToCents } from '@/lib/money';
import { isGroup, type Group } from '@/lib/constants';
import { createTransaction } from '@/lib/db/repo/transactions';
import { createSplit } from '@/lib/db/repo/splits';
import { setBalance } from '@/lib/db/repo/balances';
import type { Extraction } from '@/lib/import/types';
import type { ProcessResult } from '@/lib/import/process';

export interface StatementRow {
  id: number;
  date: string;
  grp: Group | null;
  sub: string;
  amountCents: number;
  description: string;
  rawDescription: string;
  note: string;
  kind: string;
  fingerprint: string;
  splitWithId: number | null;
}

export interface Statement {
  id: number;
  fileName: string;
  bank: string;
  accountId: number | null;
  accountName: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  newBalanceCents: number | null;
  minimumDueCents: number | null;
  dueDate: string | null;
  creditLimitCents: number | null;
  warnings: string[];
  paymentsSkipped: number;
  duplicatesSkipped: number;
  status: 'review' | 'added' | 'discarded';
  rowsAdded: number;
  inputTokens: number;
  outputTokens: number;
  createdAt: string;
  /** 'pdf' (read by Claude) or 'csv' (a bank download). */
  source: 'pdf' | 'csv';
}

export interface StatementWithRows extends Statement {
  rows: StatementRow[];
}

const toCents = (n: number | null | undefined): number | null => (typeof n === 'number' ? sharedToCents(n) : null);

const toStatement = (r: Record<string, any>): Statement => ({
  id: r.id, fileName: r.file_name, bank: r.bank, accountId: r.account_id ?? null, accountName: r.account_name ?? null,
  periodStart: r.period_start ?? null, periodEnd: r.period_end ?? null,
  newBalanceCents: r.new_balance_cents ?? null, minimumDueCents: r.minimum_due_cents ?? null, dueDate: r.due_date ?? null, creditLimitCents: r.credit_limit_cents ?? null,
  warnings: JSON.parse(r.warnings || '[]'), paymentsSkipped: r.payments_skipped, duplicatesSkipped: r.duplicates_skipped,
  status: r.status, rowsAdded: r.rows_added, inputTokens: r.input_tokens, outputTokens: r.output_tokens, createdAt: r.created_at,
  source: r.source === 'csv' ? 'csv' : 'pdf',
});

const SELECT = 'SELECT s.*, a.name AS account_name FROM statements s LEFT JOIN accounts a ON a.id = s.account_id';

/** Saves one read statement and its rows, waiting for you to review them. */
export async function saveStatement(
  db: Db,
  profileId: number,
  input: { fileName: string; extraction: Extraction; result: ProcessResult; usage?: { inputTokens: number; outputTokens: number }; source?: 'pdf' | 'csv' },
): Promise<number> {
  const x = input.extraction;
  return await db.transaction(async (db) => {
      const info = await db
        .prepare(
          `INSERT INTO statements (profile_id, file_name, bank, account_id, period_start, period_end, new_balance_cents, minimum_due_cents, due_date, credit_limit_cents,
           warnings, payments_skipped, duplicates_skipped, input_tokens, output_tokens, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          profileId, input.fileName, x.bank, input.result.accountId, x.statement_period?.start ?? null, x.statement_period?.end ?? null,
          toCents(x.balance?.new_balance), toCents(x.balance?.minimum_payment_due), x.balance?.payment_due_date ?? null, toCents(x.balance?.credit_limit),
          JSON.stringify(input.result.warnings), input.result.payments, input.result.duplicates, input.usage?.inputTokens ?? 0, input.usage?.outputTokens ?? 0, input.source ?? 'pdf',
        );
      const id = Number(info.lastInsertRowid);
      const add = db.prepare(
        `INSERT INTO import_rows (profile_id, statement_id, date, grp, sub, amount_cents, description, raw_description, note, kind, fingerprint, sort, split_with_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      for (const [i, r] of input.result.rows.entries()) await add.run(profileId, id, r.date, r.grp, r.sub, r.amountCents, r.description, r.rawDescription, r.note, r.kind, r.fingerprint, i, r.splitWithId);
      return id;
    });
}

export async function getStatement(db: Db, profileId: number, id: number): Promise<StatementWithRows | undefined> {
  const r = await db.prepare(`${SELECT} WHERE s.id = ? AND s.profile_id = ?`).get(id, profileId) as Record<string, any> | undefined;
  if (!r) return undefined;
  const rows = await db.prepare('SELECT * FROM import_rows WHERE statement_id = ? AND profile_id = ? ORDER BY sort, id').all(id, profileId) as Record<string, any>[];
  return {
    ...toStatement(r),
    rows: rows.map((x) => ({ id: x.id, date: x.date, grp: x.grp ?? null, sub: x.sub, amountCents: x.amount_cents, description: x.description, rawDescription: x.raw_description, note: x.note, kind: x.kind, fingerprint: x.fingerprint, splitWithId: x.split_with_id ?? null })),
  };
}

export async function listStatements(db: Db, profileId: number, opts: { status?: Statement['status'] } = {}): Promise<Statement[]> {
  const rows = await db
    .prepare(`${SELECT} WHERE s.profile_id = ? ${opts.status ? 'AND s.status = ?' : "AND s.status <> 'discarded'"} ORDER BY s.id DESC`)
    .all(...(opts.status ? [profileId, opts.status] : [profileId])) as Record<string, any>[];
  return rows.map(toStatement);
}

export async function discardStatement(db: Db, profileId: number, id: number): Promise<void> {
  await db.transaction(async (db) => {
        if ((await db.prepare("UPDATE statements SET status = 'discarded' WHERE id = ? AND profile_id = ? AND status = 'review'").run(id, profileId)).changes === 0) {
          throw new AppError('Statement not found.');
        }
        await db.prepare('DELETE FROM import_rows WHERE statement_id = ? AND profile_id = ?').run(id, profileId);
      });
}

/** Fingerprints of everything already in your transactions or waiting in review, so nothing is imported twice. */
export async function knownFingerprints(db: Db, profileId: number): Promise<Set<string>> {
  const rows = await db
    .prepare(
      `SELECT fingerprint FROM transactions WHERE profile_id = ? AND fingerprint IS NOT NULL
       UNION
       SELECT r.fingerprint FROM import_rows r JOIN statements s ON s.id = r.statement_id WHERE r.profile_id = ? AND s.status = 'review'`,
    )
    .all(profileId, profileId) as { fingerprint: string }[];
  return new Set(rows.map((r) => r.fingerprint));
}

/** "YYYY-MM-DD|cents" → description, for the "possible duplicate of something you typed in" hint. */
export async function ledgerDateAmounts(db: Db, profileId: number, from: string, to: string): Promise<Map<string, string>> {
  const rows = await db
    .prepare('SELECT date, amount_cents, description, sub FROM transactions WHERE profile_id = ? AND date >= ? AND date <= ?')
    .all(profileId, from, to) as { date: string; amount_cents: number; description: string; sub: string }[];
  return new Map(rows.map((r) => [`${r.date}|${r.amount_cents}`, r.description || r.sub || 'a transaction']));
}

export interface RowEdit {
  id: number;
  include: boolean;
  grp: Group | null;
  sub: string;
  /** Split equally with this profile when added. */
  splitWithId?: number | null;
}

const fiveFields = (date: string, grp: string | null, sub: string, cents: number, description: string) =>
  [date, grp ?? '', sub, cents, description.trim().toLowerCase()].join('|');

/**
 * Moves the rows you kept into your transactions, all or nothing.
 * A row that matches one you already have (same date, category, subcategory, amount and description) is skipped,
 * and each existing row cancels only one new row, so two real identical charges are both kept.
 */
export async function addStatementToLedger(db: Db, profileId: number, statementId: number, edits: RowEdit[]): Promise<{ added: number; skippedDuplicates: number; excluded: number }> {
  return await db.transaction(async (db) => {
      const st = await getStatement(db, profileId, statementId);
      if (!st) throw new AppError('Statement not found.');
      if (st.status !== 'review') throw new AppError('This statement was already added or discarded.');

      const byId = new Map(edits.map((e) => [e.id, e]));
      const existing = new Map<string, number>();
      if (st.rows.length) {
        const from = st.rows.reduce((m, r) => (r.date < m ? r.date : m), st.rows[0].date);
        const to = st.rows.reduce((m, r) => (r.date > m ? r.date : m), st.rows[0].date);
        const have = await db
          .prepare('SELECT date, grp, sub, amount_cents, description FROM transactions WHERE profile_id = ? AND date >= ? AND date <= ?')
          .all(profileId, from, to) as { date: string; grp: string | null; sub: string; amount_cents: number; description: string }[];
        for (const t of have) { const k = fiveFields(t.date, t.grp, t.sub, t.amount_cents, t.description); existing.set(k, (existing.get(k) ?? 0) + 1); }
      }

      let added = 0, skippedDuplicates = 0, excluded = 0;
      for (const row of st.rows) {
        const e = byId.get(row.id) ?? { id: row.id, include: true, grp: row.grp, sub: row.sub, splitWithId: row.splitWithId };
        if (!e.include) { excluded++; continue; }
        const grp = e.grp !== null && isGroup(e.grp) ? e.grp : null;
        const key = fiveFields(row.date, grp, e.sub, row.amountCents, row.description);
        if ((existing.get(key) ?? 0) > 0) { existing.set(key, existing.get(key)! - 1); skippedDuplicates++; continue; }
        try {
          const created = await createTransaction(db, profileId, {
            date: row.date, grp, sub: grp ? e.sub : '', amountCents: row.amountCents, description: row.description, rawDescription: row.rawDescription,
            accountId: st.accountId, source: st.source, fingerprint: row.fingerprint, statementId: st.id,
          });
          if (e.splitWithId) await createSplit(db, profileId, created.id, { otherId: e.splitWithId, method: 'equal' });
          added++;
        } catch (err) {
          if ((err as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') { skippedDuplicates++; continue; }
          throw err;
        }
      }
      await db.prepare("UPDATE statements SET status = 'added', rows_added = ? WHERE id = ? AND profile_id = ?").run(added, statementId, profileId);
      // what you owed on the card at the end of the statement feeds your net worth
      if (st.accountId !== null && st.newBalanceCents !== null && st.periodEnd) await setBalance(db, profileId, st.accountId, st.periodEnd, st.newBalanceCents, 'statement');
      await db.prepare('DELETE FROM import_rows WHERE statement_id = ? AND profile_id = ?').run(statementId, profileId);
      return { added, skippedDuplicates, excluded };
    });
}

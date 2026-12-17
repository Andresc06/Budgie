import type { Db } from '@/lib/db/client';
import { AppError } from '@/lib/errors';
import { isGroup, type Group } from '@/lib/constants';
import { isIsoDate, monthBounds } from '@/lib/dates';
import { listCategories } from '@/lib/db/repo/setup';
import { getAccount } from '@/lib/db/repo/accounts';
import { DEMO_MAX_TRANSACTIONS, isDemo } from '@/lib/demo-mode';

export interface Transaction {
  id: number;
  date: string;
  grp: Group | null;
  sub: string;
  amountCents: number;
  description: string;
  rawDescription: string;
  accountId: number | null;
  accountName: string | null;
  source: string;
  note: string;
  tags: string[];
  flag: string | null;
  /** The part of this purchase that belongs to the person you split it with (0 if not split). */
  otherShareCents: number;
  splitId: number | null;
  split: SplitInfo | null;
}

/** Who a purchase is shared with, from the point of view of the profile looking at it. */
export interface SplitInfo {
  id: number;
  status: 'new' | 'seen' | 'disputed';
  iAmPayer: boolean;
  /** The other person's name (the payer's name when someone shared it with you). */
  withName: string;
  shareCents: number;
  /** Marked as paid back on the Shared page. */
  paid: boolean;
}

export interface NewTransaction {
  date: string;
  grp: Group | null;
  sub: string;
  amountCents: number;
  description?: string;
  rawDescription?: string;
  accountId?: number | null;
  source?: string;
  note?: string;
  tags?: string[];
  flag?: string | null;
  /** Set when a row comes from a statement or file, so importing it again adds nothing. */
  fingerprint?: string | null;
  statementId?: number | null;
  splitId?: number | null;
}

export interface TransactionFilter {
  month?: string;
  q?: string;
  grp?: Group;
  sub?: string;
  accountId?: number;
  uncategorized?: boolean;
  flagged?: boolean;
  /** Only purchases that are shared with someone. */
  shared?: boolean;
  limit?: number;
  offset?: number;
}

const SELECT = `SELECT t.*, a.name AS account_name, sp.status AS split_status, sp.payer_id AS split_payer_id, sp.share_cents AS split_share,
    pp.name AS split_payer_name, po.name AS split_other_name,
    EXISTS (SELECT 1 FROM settlements st WHERE st.split_id = sp.id) AS split_paid
  FROM transactions t LEFT JOIN accounts a ON a.id = t.account_id
  LEFT JOIN splits sp ON sp.id = t.split_id LEFT JOIN profiles pp ON pp.id = sp.payer_id LEFT JOIN profiles po ON po.id = sp.other_id`;

const toTx = (r: Record<string, unknown>): Transaction => ({
  id: r.id as number,
  date: r.date as string,
  grp: (r.grp as Group | null) ?? null,
  sub: r.sub as string,
  amountCents: r.amount_cents as number,
  description: r.description as string,
  rawDescription: r.raw_description as string,
  accountId: (r.account_id as number | null) ?? null,
  accountName: (r.account_name as string | null) ?? null,
  source: r.source as string,
  note: r.note as string,
  tags: JSON.parse((r.tags as string) || '[]') as string[],
  flag: (r.flag as string | null) ?? null,
  otherShareCents: (r.other_share_cents as number) ?? 0,
  splitId: (r.split_id as number | null) ?? null,
  split: r.split_id == null ? null : {
    id: r.split_id as number,
    status: r.split_status as 'new' | 'seen' | 'disputed',
    iAmPayer: r.split_payer_id === r.profile_id,
    withName: (r.split_payer_id === r.profile_id ? r.split_other_name : r.split_payer_name) as string,
    shareCents: r.split_share as number,
    paid: r.split_paid === 1,
  },
});

/** A category must be one of the profile's own: a known group, and (if the group has any) one of its subcategories. */
async function checkCategory(db: Db, profileId: number, grp: Group | null, sub: string): Promise<void> {
  if (grp === null) return;
  if (!isGroup(grp)) throw new AppError('Choose a category.');
  const subs = (await listCategories(db, profileId))[grp];
  if (subs.length > 0 && !subs.includes(sub)) throw new AppError('Choose a subcategory from your list.');
  if (subs.length === 0 && sub !== '') throw new AppError('Choose a subcategory from your list.');
}

async function checkAccount(db: Db, profileId: number, accountId: number | null | undefined): Promise<void> {
  if (accountId != null && !await getAccount(db, profileId, accountId)) throw new AppError('Choose one of your own accounts.');
}

export async function createTransaction(db: Db, profileId: number, input: NewTransaction): Promise<Transaction> {
  if (isDemo() && input.source !== 'demo' && ((await db.prepare('SELECT COUNT(*) AS n FROM transactions').get()) as { n: number }).n >= DEMO_MAX_TRANSACTIONS) throw new AppError('The public demo is full. It resets when the server restarts.');
  if (!isIsoDate(input.date)) throw new AppError('Enter a valid date.');
  if (!Number.isInteger(input.amountCents)) throw new AppError('Enter an amount.');
  await checkCategory(db, profileId, input.grp, input.sub);
  await checkAccount(db, profileId, input.accountId);
  const info = await db
    .prepare(
      `INSERT INTO transactions (profile_id, date, grp, sub, amount_cents, description, raw_description, account_id, source, note, tags, flag, fingerprint, statement_id, split_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      profileId, input.date, input.grp, input.sub, input.amountCents,
      (input.description ?? '').trim(), input.rawDescription ?? (input.description ?? '').trim(),
      input.accountId ?? null, input.source ?? 'manual', input.note ?? '', JSON.stringify(input.tags ?? []), input.flag ?? null,
      input.fingerprint ?? null, input.statementId ?? null, input.splitId ?? null,
    );
  return (await getTransaction(db, profileId, Number(info.lastInsertRowid)))!;
}

export async function getTransaction(db: Db, profileId: number, id: number): Promise<Transaction | undefined> {
  const r = await db.prepare(`${SELECT} WHERE t.id = ? AND t.profile_id = ?`).get(id, profileId) as Record<string, unknown> | undefined;
  return r ? toTx(r) : undefined;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => '\\' + c);

export async function listTransactions(db: Db, profileId: number, f: TransactionFilter): Promise<Transaction[]> {
  const where = ['t.profile_id = ?'];
  const args: unknown[] = [profileId];
  if (f.month) { const [from, to] = monthBounds(f.month); where.push('t.date >= ? AND t.date < ?'); args.push(from, to); }
  if (f.q?.trim()) {
    const like = `%${escapeLike(f.q.trim().toLowerCase())}%`;
    where.push("(LOWER(t.description) LIKE ? ESCAPE '\\' OR LOWER(t.raw_description) LIKE ? ESCAPE '\\' OR LOWER(t.note) LIKE ? ESCAPE '\\' OR LOWER(t.tags) LIKE ? ESCAPE '\\' OR LOWER(t.sub) LIKE ? ESCAPE '\\')");
    args.push(like, like, like, like, like);
  }
  if (f.grp) { where.push('t.grp = ?'); args.push(f.grp); }
  if (f.sub !== undefined && f.grp) { where.push('t.sub = ?'); args.push(f.sub); }
  if (f.accountId !== undefined) { where.push('t.account_id = ?'); args.push(f.accountId); }
  if (f.uncategorized) where.push('t.grp IS NULL');
  if (f.flagged) where.push('t.flag IS NOT NULL');
  if (f.shared) where.push('t.split_id IS NOT NULL');
  const rows = await db
    .prepare(`${SELECT} WHERE ${where.join(' AND ')} ORDER BY t.date DESC, t.id DESC LIMIT ? OFFSET ?`)
    .all(...args, f.limit ?? 1000, f.offset ?? 0) as Record<string, unknown>[];
  return rows.map(toTx);
}

export interface TransactionPatch {
  date?: string;
  grp?: Group | null;
  sub?: string;
  amountCents?: number;
  description?: string;
  accountId?: number | null;
  note?: string;
  tags?: string[];
  flag?: string | null;
}

export async function updateTransaction(db: Db, profileId: number, id: number, patch: TransactionPatch): Promise<Transaction> {
  const current = await getTransaction(db, profileId, id);
  if (!current) throw new AppError('Transaction not found.');
  const sets: string[] = [];
  const args: unknown[] = [];
  const set = (col: string, v: unknown) => { sets.push(`${col} = ?`); args.push(v); };

  if (current.source === 'shared' && current.split) {
    const changesFixed = (patch.amountCents !== undefined && patch.amountCents !== current.amountCents)
      || (patch.date !== undefined && patch.date !== current.date)
      || (patch.description !== undefined && patch.description.trim() !== current.description);
    if (changesFixed) throw new AppError(`This comes from ${current.split.withName}’s split, so its amount, date and description can’t be changed. Dispute it on the Shared page if something is wrong.`);
  }
  if (current.split?.iAmPayer
    && ((patch.date !== undefined && patch.date !== current.date) || (patch.description !== undefined && patch.description.trim() !== current.description))
    && await db.prepare('SELECT 1 FROM settlements WHERE split_id = ?').get(current.split.id)) {
    throw new AppError('This share is ticked as paid. Untick it on the Shared page before changing the date or description.');
  }
  if (current.split?.iAmPayer && patch.amountCents !== undefined && patch.amountCents !== current.amountCents) {
    throw new AppError('Remove the split before changing the amount, then split it again.');
  }

  if (patch.date !== undefined) { if (!isIsoDate(patch.date)) throw new AppError('Enter a valid date.'); set('date', patch.date); }
  if (patch.amountCents !== undefined) { if (!Number.isInteger(patch.amountCents)) throw new AppError('Enter an amount.'); set('amount_cents', patch.amountCents); }
  if (patch.description !== undefined) set('description', patch.description.trim());
  if (patch.note !== undefined) set('note', patch.note);
  if (patch.tags !== undefined) set('tags', JSON.stringify(patch.tags));
  if (patch.accountId !== undefined) { await checkAccount(db, profileId, patch.accountId); set('account_id', patch.accountId); }
  const touchesCategory = patch.grp !== undefined || patch.sub !== undefined;
  if (touchesCategory) {
    const grp = patch.grp !== undefined ? patch.grp : current.grp;
    const sub = patch.sub !== undefined ? patch.sub : patch.grp !== undefined && patch.grp !== current.grp ? '' : current.sub;
    await checkCategory(db, profileId, grp, sub);
    set('grp', grp); set('sub', sub);
  }
  // Fixing the category or the date counts as having looked at the row.
  if (patch.flag !== undefined) set('flag', patch.flag);
  else if (touchesCategory || patch.date !== undefined) set('flag', null);

  await db.transaction(async (db) => {
        if (sets.length) await db.prepare(`UPDATE transactions SET ${sets.join(', ')} WHERE id = ? AND profile_id = ?`).run(...args, id, profileId);
        // The person you shared it with sees the same date and description.
        if (current.split?.iAmPayer && (patch.description !== undefined || patch.date !== undefined)) {
          const now = await db.prepare('SELECT date, description FROM transactions WHERE id = ?').get(id) as { date: string; description: string };
          await db.prepare('UPDATE splits SET tx_date = ?, description = ? WHERE id = ?').run(now.date, now.description, current.split.id);
          await db.prepare('UPDATE transactions SET date = ?, description = ? WHERE id = (SELECT other_tx_id FROM splits WHERE id = ?)').run(now.date, now.description, current.split.id);
        }
      });
  return (await getTransaction(db, profileId, id))!;
}

const chunks = <T,>(list: T[], size = 500): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
};

/** Sets the same category on many rows. Rows that are not yours are ignored. Returns how many changed. */
export async function setCategoryFor(db: Db, profileId: number, ids: number[], grp: Group, sub: string): Promise<number> {
  await checkCategory(db, profileId, grp, sub);
  let changed = 0;
  await db.transaction(async (db) => {
        for (const part of chunks(ids)) {
          changed += (await db
            .prepare(`UPDATE transactions SET grp = ?, sub = ?, flag = NULL WHERE profile_id = ? AND id IN (${part.map(() => '?').join(',')})`)
            .run(grp, sub, profileId, ...part)).changes;
        }
      });
  return changed;
}

export async function deleteTransactions(db: Db, profileId: number, ids: number[]): Promise<number> {
  let removed = 0;
  await db.transaction(async (db) => {
        for (const part of chunks(ids)) {
          const marks = part.map(() => '?').join(',');
          const mine = await db.prepare(`SELECT t.id, t.source, t.split_id, sp.payer_id FROM transactions t LEFT JOIN splits sp ON sp.id = t.split_id WHERE t.profile_id = ? AND t.id IN (${marks})`).all(profileId, ...part) as { id: number; source: string; split_id: number | null; payer_id: number | null }[];
          if (mine.some((r) => r.source === 'shared')) throw new AppError('Something here was shared with you, so it can’t be deleted. Dispute it on the Shared page if it’s wrong.');
          // Deleting a purchase you split also removes the other person's entry.
          for (const r of mine) if (r.split_id !== null && r.payer_id === profileId) await db.prepare('DELETE FROM transactions WHERE id = (SELECT other_tx_id FROM splits WHERE id = ?)').run(r.split_id);
          removed += (await db.prepare(`DELETE FROM transactions WHERE profile_id = ? AND id IN (${marks})`).run(profileId, ...part)).changes;
        }
      });
  return removed;
}

export async function countUncategorized(db: Db, profileId: number): Promise<number> {
  return (await db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE profile_id = ? AND grp IS NULL').get(profileId) as { n: number }).n;
}

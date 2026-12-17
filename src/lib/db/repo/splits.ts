import type { Db } from '@/lib/db/client';
import { AppError } from '@/lib/errors';
import { isIsoDate } from '@/lib/dates';
import { computeShare, isSplitMethod, methodLabel, type SplitMethod } from '@/lib/splits';
import { listCategories } from '@/lib/db/repo/setup';
import { createTransaction, getTransaction } from '@/lib/db/repo/transactions';
import { getProfile } from '@/lib/db/repo/profiles';

export interface SharedItem {
  id: number;
  date: string;
  description: string;
  sub: string;
  method: SplitMethod;
  methodValue: string;
  methodText: string;
  totalCents: number;
  shareCents: number;
  status: 'new' | 'seen' | 'disputed';
  note: string;
  payerId: number;
  otherId: number;
  /** The other person has paid this share back (ticked as paid). */
  paid: boolean;
  paidDate: string | null;
}

const toItem = (r: Record<string, any>): SharedItem => ({
  id: r.id, date: r.tx_date, description: r.description, sub: r.sub_label, method: r.method, methodValue: r.method_value,
  methodText: methodLabel(r.method, r.method_value), totalCents: r.total_cents, shareCents: r.share_cents,
  status: r.status, note: r.note, payerId: r.payer_id, otherId: r.other_id,
  paid: r.paid_date != null, paidDate: r.paid_date ?? null,
});

/** A split row plus the date it was ticked as paid, if it was. */
const SELECT_ITEM = 'SELECT s.*, (SELECT st.date FROM settlements st WHERE st.split_id = s.id) AS paid_date FROM splits s';

const notFound = () => new AppError('Shared item not found.');
const getRaw = async (db: Db, id: number) => await db.prepare('SELECT * FROM splits WHERE id = ?').get(id) as Record<string, any> | undefined;

async function otherProfile(db: Db, me: number, otherId: number) {
  if (otherId === me) throw new AppError('You can’t share with yourself.');
  if (!await getProfile(db, otherId)) throw new AppError('That profile doesn’t exist.');
}

/** Their entry takes your category if they have the same one, otherwise it waits for them in "Needs a category". */
async function theirCategory(db: Db, otherId: number, grp: string | null, sub: string): Promise<{ grp: any; sub: string }> {
  if (!grp) return { grp: null, sub: '' };
  const subs = (await listCategories(db, otherId))[grp as 'Expenses'] ?? [];
  const ok = subs.length ? subs.includes(sub) : sub === '';
  return ok ? { grp, sub } : { grp: null, sub: '' };
}

/**
 * Shares part of a purchase with another profile. Your budget then counts only your part, and they get their
 * own entry right away, marked new, which they can accept or dispute.
 */
export async function createSplit(db: Db, payerId: number, txId: number, input: { otherId: number; method: string; value?: string; note?: string }): Promise<SharedItem> {
  return await db.transaction(async (db) => {
      const tx = await getTransaction(db, payerId, txId);
      if (!tx) throw new AppError('Transaction not found.');
      if (tx.source === 'shared') throw new AppError('This was shared with you, so you can’t split it again.');
      if (tx.splitId !== null) throw new AppError('This purchase is already split. Edit or remove the split instead.');
      await otherProfile(db, payerId, input.otherId);
      if (!isSplitMethod(input.method)) throw new AppError('Choose how to split.');
      const share = computeShare(input.method, input.value ?? '', tx.amountCents);
      if (share === 0) throw new AppError('Their part would be zero, so there is nothing to split.');

      const info = await db
        .prepare(`INSERT INTO splits (payer_id, other_id, payer_tx_id, method, method_value, total_cents, share_cents, tx_date, description, sub_label, note)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '')`)
        .run(payerId, input.otherId, txId, input.method, input.value ?? '', tx.amountCents, share, tx.date, tx.description, tx.sub || tx.grp || '');
      const splitId = Number(info.lastInsertRowid);
      const cat = await theirCategory(db, input.otherId, tx.grp, tx.sub);
      const theirs = await createTransaction(db, input.otherId, {
        date: tx.date, grp: cat.grp, sub: cat.sub, amountCents: share, description: tx.description, rawDescription: tx.rawDescription, source: 'shared', splitId,
      });
      await db.prepare('UPDATE splits SET other_tx_id = ? WHERE id = ?').run(theirs.id, splitId);
      await db.prepare('UPDATE transactions SET other_share_cents = ?, split_id = ? WHERE id = ? AND profile_id = ?').run(share, splitId, txId, payerId);
      return toItem((await getRaw(db, splitId))!);
    });
}

/** Changes how a purchase is split. They are asked to look again only if their part changed. */
export async function updateSplit(db: Db, payerId: number, txId: number, input: { method: string; value?: string }): Promise<SharedItem> {
  return await db.transaction(async (db) => {
      const tx = await getTransaction(db, payerId, txId);
      const sp = tx?.splitId != null ? await getRaw(db, tx.splitId) : undefined;
      if (!tx || !sp || sp.payer_id !== payerId) throw new AppError('Split not found.');
      if (!isSplitMethod(input.method)) throw new AppError('Choose how to split.');
      if (await db.prepare('SELECT 1 FROM settlements WHERE split_id = ?').get(sp.id)) throw new AppError('This share is ticked as paid. Untick it on the Shared page before changing the split.');
      const share = computeShare(input.method, input.value ?? '', tx.amountCents);
      if (share === 0) throw new AppError('Their part would be zero. Remove the split instead.');
      const changed = share !== sp.share_cents;
      await db.prepare('UPDATE splits SET method = ?, method_value = ?, share_cents = ?, status = ?, note = ? WHERE id = ?')
        .run(input.method, input.value ?? '', share, changed ? 'new' : sp.status, changed ? '' : sp.note, sp.id);
      await db.prepare('UPDATE transactions SET other_share_cents = ? WHERE id = ?').run(share, txId);
      if (sp.other_tx_id) await db.prepare('UPDATE transactions SET amount_cents = ? WHERE id = ?').run(share, sp.other_tx_id);
      return toItem((await getRaw(db, sp.id))!);
    });
}

/** Takes the split away: the whole amount counts in your budget again and their entry is removed. */
export async function removeSplit(db: Db, payerId: number, txId: number): Promise<void> {
  await db.transaction(async (db) => {
        const tx = await getTransaction(db, payerId, txId);
        const sp = tx?.splitId != null ? await getRaw(db, tx.splitId) : undefined;
        if (!tx || !sp || sp.payer_id !== payerId) throw new AppError('Split not found.');
        if (sp.other_tx_id) await db.prepare('DELETE FROM transactions WHERE id = ?').run(sp.other_tx_id);
        await db.prepare('UPDATE transactions SET other_share_cents = 0, split_id = NULL WHERE id = ?').run(txId);
        await db.prepare('DELETE FROM splits WHERE id = ?').run(sp.id);
      });
}

/** "Looks right": only the person it was shared with can say so. */
export async function markSeen(db: Db, me: number, splitId: number): Promise<void> {
  if ((await db.prepare("UPDATE splits SET status = 'seen', note = '' WHERE id = ? AND other_id = ?").run(splitId, me)).changes === 0) throw notFound();
}

export async function disputeSplit(db: Db, me: number, splitId: number, note: string): Promise<void> {
  if (await db.prepare('SELECT 1 FROM settlements WHERE split_id = ?').get(splitId)) throw new AppError('This share is already paid, so it can’t be disputed.');
  if ((await db.prepare("UPDATE splits SET status = 'disputed', note = ? WHERE id = ? AND other_id = ?").run(note.trim().slice(0, 300), splitId, me)).changes === 0) throw notFound();
}

/** The payer marks a dispute as sorted out. */
export async function resolveSplit(db: Db, me: number, splitId: number): Promise<void> {
  if ((await db.prepare("UPDATE splits SET status = 'seen', note = '' WHERE id = ? AND payer_id = ? AND status = 'disputed'").run(splitId, me)).changes === 0) throw notFound();
}

export async function countNewSplits(db: Db, me: number): Promise<number> {
  return (await db.prepare("SELECT COUNT(*) AS n FROM splits WHERE other_id = ? AND status = 'new'").get(me) as { n: number }).n;
}

/** Shared items between you and one other profile, newest first. Only the shared details are visible, never the payer's other transactions. */
export async function listShared(db: Db, me: number, withId: number): Promise<{ paidByMe: SharedItem[]; paidByThem: SharedItem[] }> {
  const rows = async (a: number, b: number) =>
    (await db.prepare(`${SELECT_ITEM} WHERE s.payer_id = ? AND s.other_id = ? ORDER BY s.tx_date DESC, s.id DESC`).all(a, b) as Record<string, any>[]).map(toItem);
  return { paidByMe: await rows(me, withId), paidByThem: await rows(withId, me) };
}

export interface Balance {
  /** Positive: they owe you. Negative: you owe them. */
  balanceCents: number;
  paidForThemCents: number;
  paidForMeCents: number;
  receivedCents: number;
  paidCents: number;
  /** Money in disputed items, left out of the balance until it is sorted out. */
  disputedCents: number;
}

export async function getBalance(db: Db, me: number, withId: number): Promise<Balance> {
  const sum = async (sql: string, ...args: number[]) => ((await db.prepare(sql).get(...args) as { n: number | null }).n ?? 0);
  const paidForThem = await sum("SELECT SUM(share_cents) AS n FROM splits WHERE payer_id = ? AND other_id = ? AND status <> 'disputed'", me, withId);
  const paidForMe = await sum("SELECT SUM(share_cents) AS n FROM splits WHERE payer_id = ? AND other_id = ? AND status <> 'disputed'", withId, me);
  const disputed = await sum("SELECT SUM(ABS(share_cents)) AS n FROM splits WHERE status = 'disputed' AND ((payer_id = ? AND other_id = ?) OR (payer_id = ? AND other_id = ?))", me, withId, withId, me);
  const received = await sum('SELECT SUM(amount_cents) AS n FROM settlements WHERE from_id = ? AND to_id = ?', withId, me);
  const paid = await sum('SELECT SUM(amount_cents) AS n FROM settlements WHERE from_id = ? AND to_id = ?', me, withId);
  return { balanceCents: paidForThem - paidForMe - received + paid, paidForThemCents: paidForThem, paidForMeCents: paidForMe, receivedCents: received, paidCents: paid, disputedCents: disputed };
}

/** Records money moving between you: you paid them ('pay') or they paid you ('receive'). */
export async function recordSettlement(db: Db, me: number, input: { otherId: number; direction: 'pay' | 'receive'; amountCents: number; how: string; date: string; note?: string }): Promise<void> {
  await otherProfile(db, me, input.otherId);
  if (!Number.isInteger(input.amountCents) || input.amountCents <= 0) throw new AppError('Enter an amount greater than zero.');
  if (!isIsoDate(input.date)) throw new AppError('Enter a valid date.');
  const [from, to] = input.direction === 'pay' ? [me, input.otherId] : [input.otherId, me];
  await db.prepare('INSERT INTO settlements (from_id, to_id, amount_cents, date, how, note) VALUES (?, ?, ?, ?, ?, ?)').run(from, to, input.amountCents, input.date, input.how.trim().slice(0, 40), (input.note ?? '').trim().slice(0, 300));
}

export interface SettlementItem { id: number; date: string; fromId: number; toId: number; fromName: string; toName: string; amountCents: number; how: string; note: string }

export async function listSettlements(db: Db, me: number, withId: number): Promise<SettlementItem[]> {
  const rows = await db.prepare(
    `SELECT s.*, pf.name AS from_name, pt.name AS to_name FROM settlements s JOIN profiles pf ON pf.id = s.from_id JOIN profiles pt ON pt.id = s.to_id
     WHERE (s.from_id = ? AND s.to_id = ?) OR (s.from_id = ? AND s.to_id = ?) ORDER BY s.date DESC, s.id DESC`,
  ).all(me, withId, withId, me) as Record<string, any>[];
  return rows.map((r) => ({ id: r.id, date: r.date, fromId: r.from_id, toId: r.to_id, fromName: r.from_name, toName: r.to_name, amountCents: r.amount_cents, how: r.how, note: r.note }));
}

/** One shared item, if you are the payer or the other person. */
export async function getSplit(db: Db, me: number, id: number): Promise<SharedItem | undefined> {
  const r = await db.prepare(`${SELECT_ITEM} WHERE s.id = ? AND (s.payer_id = ? OR s.other_id = ?)`).get(id, me, me) as Record<string, any> | undefined;
  return r ? toItem(r) : undefined;
}

/**
 * The person who paid ticks a shared item as paid back (or unticks it). Ticking records a payment from the other
 * person for exactly that share, so the balance and the payment history stay in step; unticking removes it again.
 */
export async function setSplitPaid(db: Db, me: number, splitId: number, paid: boolean, today: string): Promise<void> {
  await db.transaction(async (db) => {
        const sp = await getRaw(db, splitId);
        if (!sp || sp.payer_id !== me) throw notFound();
        const existing = await db.prepare('SELECT id FROM settlements WHERE split_id = ?').get(splitId) as { id: number } | undefined;
        if (!paid) { if (existing) await db.prepare('DELETE FROM settlements WHERE id = ?').run(existing.id); return; }
        if (existing) return;
        if (sp.status === 'disputed') throw new AppError('This item is disputed. Sort that out first.');
        if (sp.share_cents <= 0) throw new AppError('Only an amount someone owes you can be ticked as paid.');
        if (!isIsoDate(today)) throw new AppError('Enter a valid date.');
        await db.prepare('INSERT INTO settlements (from_id, to_id, amount_cents, date, how, note, split_id) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(sp.other_id, me, sp.share_cents, today, 'Ticked as paid', (sp.description || sp.sub_label).slice(0, 120), splitId);
      });
}

export interface BulkSplitResult { split: number; skipped: { alreadySplit: number; sharedWithYou: number; income: number; other: number } }

/**
 * Splits many of your purchases the same way, one split each (so "equal" is applied to every purchase separately).
 * Purchases that can't be split are skipped and counted, not treated as an error: ones already split, ones shared with
 * you, income, and anything that is not yours.
 */
export async function splitMany(db: Db, payerId: number, txIds: number[], input: { otherId: number; method: string; value?: string }): Promise<BulkSplitResult> {
  await otherProfile(db, payerId, input.otherId);
  if (!isSplitMethod(input.method)) throw new AppError('Choose how to split.');
  const result: BulkSplitResult = { split: 0, skipped: { alreadySplit: 0, sharedWithYou: 0, income: 0, other: 0 } };
  await db.transaction(async (db) => {
        for (const id of new Set(txIds)) {
          const tx = await getTransaction(db, payerId, id);
          if (!tx) { result.skipped.other++; continue; }
          if (tx.source === 'shared') { result.skipped.sharedWithYou++; continue; }
          if (tx.splitId !== null) { result.skipped.alreadySplit++; continue; }
          if (tx.grp === 'Income') { result.skipped.income++; continue; }
          try { await createSplit(db, payerId, id, input); result.split++; }
          catch (e) { if (e instanceof AppError) result.skipped.other++; else throw e; }
        }
      });
  if (result.split === 0 && txIds.length > 0) {
    const k = result.skipped;
    throw new AppError(`Nothing was split. ${[k.alreadySplit && `${k.alreadySplit} already split`, k.sharedWithYou && `${k.sharedWithYou} shared with you`, k.income && `${k.income} income`, k.other && `${k.other} couldn’t be split with those settings`].filter(Boolean).join(', ')}.`);
  }
  return result;
}

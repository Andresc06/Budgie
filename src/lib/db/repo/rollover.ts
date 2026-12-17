import type { Db } from '@/lib/db/client';
import { AppError } from '@/lib/errors';
import { addMonths, monthBounds } from '@/lib/dates';

export interface Opening { cents: number; month: string }

export interface Rollover {
  /** What you carry into the month (opening balance plus every earlier month's leftover). */
  inCents: number;
  /** The month's own leftover: income minus expenses, bills, savings, investments and debts. */
  monthCents: number;
  /** What you carry out: in + month. */
  outCents: number;
  openingMonth: string;
}

export async function getOpening(db: Db, profileId: number): Promise<Opening | null> {
  const r = await db.prepare('SELECT opening_balance_cents AS c, opening_month AS m FROM profiles WHERE id = ?').get(profileId) as { c: number | null; m: string | null } | undefined;
  return r && r.c !== null && r.m ? { cents: r.c, month: r.m } : null;
}

export async function setOpening(db: Db, profileId: number, cents: number, month: string): Promise<void> {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new AppError('Choose a month for the opening balance.');
  await db.prepare('UPDATE profiles SET opening_balance_cents = ?, opening_month = ? WHERE id = ?').run(cents, month, profileId);
}

/** Used by the spreadsheet import: never replaces a balance you set yourself. Returns true when it set one. */
export async function setOpeningIfUnset(db: Db, profileId: number, cents: number, month: string): Promise<boolean> {
  if (await getOpening(db, profileId)) return false;
  await setOpening(db, profileId, cents, month);
  return true;
}

export async function clearOpening(db: Db, profileId: number): Promise<void> {
  await db.prepare('UPDATE profiles SET opening_balance_cents = NULL, opening_month = NULL WHERE id = ?').run(profileId);
}

/** Leftover per month, counting only your own share of split purchases, like the rest of the app. */
async function leftovers(db: Db, profileId: number, fromMonth: string, toMonth: string): Promise<Map<string, number>> {
  const [from] = monthBounds(fromMonth);
  const [, to] = monthBounds(toMonth);
  const rows = await db
    .prepare('SELECT substr(date, 1, 7) AS m, grp, SUM(amount_cents - other_share_cents) AS total FROM transactions WHERE profile_id = ? AND date >= ? AND date < ? AND grp IS NOT NULL GROUP BY m, grp')
    .all(profileId, from, to) as { m: string; grp: string; total: number }[];
  const out = new Map<string, number>();
  for (const r of rows) out.set(r.m, (out.get(r.m) ?? 0) + (r.grp === 'Income' ? r.total : -r.total));
  return out;
}

/** The rollover for a month, or null when no opening balance is set or the month is before it. */
export async function rolloverFor(db: Db, profileId: number, month: string): Promise<Rollover | null> {
  const opening = await getOpening(db, profileId);
  if (!opening || month < opening.month) return null;
  const by = await leftovers(db, profileId, opening.month, month);
  let carried = opening.cents;
  for (let m = opening.month; m < month; m = addMonths(m, 1)) carried += by.get(m) ?? 0;
  const own = by.get(month) ?? 0;
  return { inCents: carried, monthCents: own, outCents: carried + own, openingMonth: opening.month };
}

/** Rollover in and out for every month of a year (months before the opening month are null). Two queries in all. */
export async function rolloverYear(db: Db, profileId: number, year: number): Promise<{ month: string; roll: Rollover | null }[]> {
  const months = Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  const opening = await getOpening(db, profileId);
  if (!opening || months[11] < opening.month) return months.map((month) => ({ month, roll: null }));
  const by = await leftovers(db, profileId, opening.month, months[11]);
  return months.map((month) => {
    if (month < opening.month) return { month, roll: null };
    let carried = opening.cents;
    for (let m = opening.month; m < month; m = addMonths(m, 1)) carried += by.get(m) ?? 0;
    const own = by.get(month) ?? 0;
    return { month, roll: { inCents: carried, monthCents: own, outCents: carried + own, openingMonth: opening.month } };
  });
}

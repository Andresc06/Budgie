import type { Db } from '@/lib/db/client';
import { AppError } from '@/lib/errors';
import { addMonths, daysInMonth, isIsoDate } from '@/lib/dates';
import { getAccount } from '@/lib/db/repo/accounts';
import type { AccountType } from '@/lib/constants';

/** Records what an account held (or, for a credit card, what you owed) on a day. A second entry for the same day replaces the first. */
export async function setBalance(db: Db, profileId: number, accountId: number, date: string, cents: number, source = 'manual'): Promise<void> {
  if (!await getAccount(db, profileId, accountId)) throw new AppError('Account not found.');
  if (!isIsoDate(date)) throw new AppError('Enter a valid date.');
  if (!Number.isInteger(cents)) throw new AppError('Enter an amount.');
  await db.prepare(
    `INSERT INTO balances (profile_id, account_id, date, balance_cents, source) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (account_id, date) DO UPDATE SET balance_cents = excluded.balance_cents, source = excluded.source`,
  ).run(profileId, accountId, date, cents, source);
}

export interface BalanceItem {
  accountId: number;
  name: string;
  type: AccountType;
  balanceCents: number;
  date: string;
}

export interface NetWorth {
  assetsCents: number;
  liabilitiesCents: number;
  netCents: number;
  items: BalanceItem[];
  /** Accounts with no balance recorded yet. */
  missing: string[];
}

/** What you own minus what you owe on cards, using each account's latest balance on or before `asOf`. */
export async function netWorthAt(db: Db, profileId: number, asOf: string): Promise<NetWorth> {
  // one query: each account with its latest balance on or before the date (a hosted database charges a trip per query)
  const rows = await db.prepare(
    `SELECT a.id, a.name, a.type,
            (SELECT b.balance_cents FROM balances b WHERE b.account_id = a.id AND b.profile_id = a.profile_id AND b.date <= ? ORDER BY b.date DESC LIMIT 1) AS balance_cents,
            (SELECT b.date FROM balances b WHERE b.account_id = a.id AND b.profile_id = a.profile_id AND b.date <= ? ORDER BY b.date DESC LIMIT 1) AS date
       FROM accounts a WHERE a.profile_id = ? AND a.archived = 0 ORDER BY a.sort, a.id`,
  ).all(asOf, asOf, profileId) as { id: number; name: string; type: NetWorth['items'][number]['type']; balance_cents: number | null; date: string | null }[];
  const out: NetWorth = { assetsCents: 0, liabilitiesCents: 0, netCents: 0, items: [], missing: [] };
  for (const a of rows) {
    if (a.balance_cents === null || a.date === null) { out.missing.push(a.name); continue; }
    out.items.push({ accountId: a.id, name: a.name, type: a.type, balanceCents: a.balance_cents, date: a.date });
    if (a.type === 'credit') out.liabilitiesCents += a.balance_cents; else out.assetsCents += a.balance_cents;
  }
  out.netCents = out.assetsCents - out.liabilitiesCents;
  return out;
}

/** Net worth at the end of each of the `count` months ending at `endMonth`. Null before any balance exists. */
export async function netWorthSeries(db: Db, profileId: number, endMonth: string, count: number): Promise<{ month: string; netCents: number | null }[]> {
  const months = Array.from({ length: count }, (_, k) => addMonths(endMonth, -(count - 1 - k)));
  return Promise.all(months.map(async (month) => {
    const w = await netWorthAt(db, profileId, `${month}-${String(daysInMonth(month)).padStart(2, '0')}`);
    return { month, netCents: w.items.length ? w.netCents : null };
  }));
}

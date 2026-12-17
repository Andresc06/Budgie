import type { Db } from '@/lib/db/client';
import { AppError } from '@/lib/errors';
import { addMonths, daysInMonth, monthBounds } from '@/lib/dates';
import { addCategory, renameCategory } from '@/lib/db/repo/setup';
import { detectSubscriptions, subscriptionKey, type DetectedSub } from '@/lib/subscriptions';

export interface Bill {
  id: number;
  name: string;
  cycle: string;
  dueDay: number | null;
  amountCents: number | null;
}

export interface BillInput {
  name: string;
  dueDay: number | null;
  amountCents?: number | null;
  cycle?: string;
}

const toBill = (r: Record<string, any>): Bill => ({ id: r.id, name: r.name, cycle: r.cycle, dueDay: r.due_day ?? null, amountCents: r.amount_cents ?? null });
const getRaw = async (db: Db, profileId: number, id: number) => await db.prepare('SELECT * FROM bills WHERE id = ? AND profile_id = ?').get(id, profileId) as Record<string, any> | undefined;

function clean(i: BillInput) {
  if (!i.name || !i.name.trim()) throw new AppError('Enter a name for the bill.');
  if (i.dueDay !== null && (!Number.isInteger(i.dueDay) || i.dueDay < 1 || i.dueDay > 31)) throw new AppError('Enter a due day from 1 to 31.');
  const amount = i.amountCents ?? null;
  if (amount !== null && (!Number.isInteger(amount) || amount < 0)) throw new AppError('Enter an amount of zero or more.');
  return { name: i.name, dueDay: i.dueDay, amount, cycle: i.cycle?.trim() || 'Monthly' };
}

export async function listBills(db: Db, profileId: number): Promise<Bill[]> {
  return (await db.prepare('SELECT * FROM bills WHERE profile_id = ? ORDER BY COALESCE(due_day, 99), name').all(profileId) as Record<string, any>[]).map(toBill);
}

/** A bill is paid by a Bills transaction whose subcategory has the bill's name, so a matching category is created. */
export async function createBill(db: Db, profileId: number, input: BillInput): Promise<Bill> {
  const c = clean(input);
  return await db.transaction(async (db) => {
      if (await db.prepare('SELECT 1 FROM bills WHERE profile_id = ? AND name = ?').get(profileId, c.name)) throw new AppError('You already have a bill with that name.');
      const info = await db.prepare('INSERT INTO bills (profile_id, name, cycle, due_day, amount_cents) VALUES (?, ?, ?, ?, ?)').run(profileId, c.name, c.cycle, c.dueDay, c.amount);
      await addCategory(db, profileId, 'Bills', c.name);
      return toBill((await getRaw(db, profileId, Number(info.lastInsertRowid)))!);
    });
}

/** Renaming a bill also renames its Bills subcategory, so its past payments stay with it. */
export async function updateBill(db: Db, profileId: number, id: number, input: BillInput): Promise<Bill> {
  const cur = await getRaw(db, profileId, id);
  if (!cur) throw new AppError('Bill not found.');
  const c = clean(input);
  return await db.transaction(async (db) => {
      if (c.name !== cur.name) {
        if (await db.prepare('SELECT 1 FROM bills WHERE profile_id = ? AND name = ? AND id <> ?').get(profileId, c.name, id)) throw new AppError('You already have a bill with that name.');
        if (await db.prepare("SELECT 1 FROM categories WHERE profile_id = ? AND grp = 'Bills' AND name = ?").get(profileId, cur.name)) await renameCategory(db, profileId, 'Bills', cur.name, c.name);
        else await addCategory(db, profileId, 'Bills', c.name);
      }
      await db.prepare('UPDATE bills SET name = ?, cycle = ?, due_day = ?, amount_cents = ? WHERE id = ? AND profile_id = ?').run(c.name, c.cycle, c.dueDay, c.amount, id, profileId);
      return toBill((await getRaw(db, profileId, id))!);
    });
}

export async function deleteBill(db: Db, profileId: number, id: number): Promise<void> {
  if ((await db.prepare('DELETE FROM bills WHERE id = ? AND profile_id = ?').run(id, profileId)).changes === 0) throw new AppError('Bill not found.');
}

export interface BillMonthItem {
  bill: Bill;
  dueDate: string | null;
  paid: { date: string; amountCents: number } | null;
  status: 'paid' | 'late' | 'upcoming' | 'none';
  daysUntil: number | null;
  /** This month's payment is higher than last month's. */
  priceUp: { fromCents: number; toCents: number } | null;
}

const dayNumber = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86400000;

/** Every bill for one month: its due date, whether it was paid, and how it compares with last month. */
export async function billsForMonth(db: Db, profileId: number, month: string, today: string): Promise<BillMonthItem[]> {
  const [from, to] = monthBounds(month);
  const [pFrom, pTo] = monthBounds(addMonths(month, -1));
  const paidIn = db.prepare("SELECT date, amount_cents FROM transactions WHERE profile_id = ? AND grp = 'Bills' AND sub = ? AND date >= ? AND date < ? ORDER BY date, id");
  const currentMonth = today.slice(0, 7);
  return await Promise.all((await listBills(db, profileId)).map(async (bill) => {
    const row = await paidIn.get(profileId, bill.name, from, to) as { date: string; amount_cents: number } | undefined;
    const before = (await paidIn.all(profileId, bill.name, pFrom, pTo) as { amount_cents: number }[]).pop();
    const paid = row ? { date: row.date, amountCents: row.amount_cents } : null;
    const dueDate = bill.dueDay === null ? null : `${month}-${String(Math.min(bill.dueDay, daysInMonth(month))).padStart(2, '0')}`;
    let status: BillMonthItem['status'] = 'none';
    let daysUntil: number | null = null;
    if (paid) status = 'paid';
    else if (dueDate) {
      daysUntil = dayNumber(dueDate) - dayNumber(today);
      if (month < currentMonth || (month === currentMonth && daysUntil < 0)) { status = 'late'; daysUntil = null; } else status = 'upcoming';
    }
    return { bill, dueDate, paid, status, daysUntil, priceUp: paid && before && paid.amountCents > before.amount_cents ? { fromCents: before.amount_cents, toCents: paid.amountCents } : null };
  }));
}

export interface CardDue {
  accountId: number;
  name: string;
  balanceCents: number | null;
  minimumDueCents: number | null;
  dueDate: string | null;
  creditLimitCents: number | null;
  utilizationPct: number | null;
}

/** Each credit card with what its latest statement says. A card with no statement yet shows empty. */
export async function cardsDue(db: Db, profileId: number): Promise<CardDue[]> {
  const cards = await db.prepare("SELECT id, name, credit_limit_cents FROM accounts WHERE profile_id = ? AND type = 'credit' AND archived = 0 ORDER BY sort, id").all(profileId) as { id: number; name: string; credit_limit_cents: number | null }[];
  const latest = db.prepare("SELECT * FROM statements WHERE profile_id = ? AND account_id = ? AND status <> 'discarded' ORDER BY COALESCE(period_end, '') DESC, id DESC LIMIT 1");
  const out = await Promise.all(cards.map(async (c): Promise<CardDue> => {
    const s = await latest.get(profileId, c.id) as Record<string, any> | undefined;
    const limit = s?.credit_limit_cents ?? c.credit_limit_cents ?? null;
    const balance = s?.new_balance_cents ?? null;
    return { accountId: c.id, name: c.name, balanceCents: balance, minimumDueCents: s?.minimum_due_cents ?? null, dueDate: s?.due_date ?? null, creditLimitCents: limit, utilizationPct: balance !== null && limit ? Math.round((balance / limit) * 100) : null };
  }));
  return out.sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
}

export interface DetectedSubscription extends DetectedSub {
  inBills: boolean;
}

/** Repeating charges found in the last ~15 months of your spending, minus the ones you hid. */
export async function detectedSubscriptions(db: Db, profileId: number, today: string): Promise<DetectedSubscription[]> {
  const since = `${addMonths(today.slice(0, 7), -15)}-01`;
  // Bills typed into a spreadsheet often have no description: the Bills subcategory ("Spotify") is the name.
  const rows = await db.prepare("SELECT date, CASE WHEN description <> '' THEN description WHEN grp = 'Bills' THEN sub ELSE '' END AS description, sub, amount_cents FROM transactions WHERE profile_id = ? AND grp IN ('Expenses','Bills') AND date >= ? AND date <= ?").all(profileId, since, today) as { date: string; description: string; sub: string; amount_cents: number }[];
  const hidden = new Set((await db.prepare('SELECT key FROM hidden_subscriptions WHERE profile_id = ?').all(profileId) as { key: string }[]).map((r) => r.key));
  const bills = await listBills(db, profileId);
  return detectSubscriptions(rows.map((r) => ({ date: r.date, description: r.description, sub: r.sub, amountCents: r.amount_cents })), today)
    .filter((s) => !hidden.has(s.key))
    .map((s) => ({ ...s, inBills: bills.some((b) => subscriptionKey(b.name) === s.key || (s.sub !== '' && s.sub === b.name)) }));
}

/** The alerts you dismissed, by key. */
export async function dismissedAlertKeys(db: Db, profileId: number): Promise<Set<string>> {
  return new Set((await db.prepare('SELECT key FROM dismissed_alerts WHERE profile_id = ?').all(profileId) as { key: string }[]).map((r) => r.key));
}

export async function dismissAlerts(db: Db, profileId: number, keys: string[]): Promise<void> {
  await db.transaction(async (db) => {
    const add = db.prepare('INSERT OR IGNORE INTO dismissed_alerts (profile_id, key) VALUES (?, ?)');
    for (const k of keys) if (k && k.length <= 200) await add.run(profileId, k);
  });
}

/** Brings every dismissed alert back. */
export async function restoreAlerts(db: Db, profileId: number): Promise<number> {
  return (await db.prepare('DELETE FROM dismissed_alerts WHERE profile_id = ?').run(profileId)).changes;
}

export async function hideSubscription(db: Db, profileId: number, key: string): Promise<void> {
  await db.prepare('INSERT OR IGNORE INTO hidden_subscriptions (profile_id, key) VALUES (?, ?)').run(profileId, key);
}

/** Adds a found subscription to your bills, due on the day of its last charge. */
export async function addBillFromSubscription(db: Db, profileId: number, key: string, today: string): Promise<Bill> {
  const s = (await detectedSubscriptions(db, profileId, today)).find((x) => x.key === key);
  if (!s) throw new AppError('Subscription not found.');
  return await createBill(db, profileId, { name: s.sub || s.name, dueDay: Number(s.lastDate.slice(8)), amountCents: s.amountCents, cycle: s.every === 'year' ? 'Yearly' : 'Monthly' });
}

export async function getBill(db: Db, profileId: number, id: number): Promise<Bill | undefined> {
  const r = await getRaw(db, profileId, id);
  return r ? toBill(r) : undefined;
}

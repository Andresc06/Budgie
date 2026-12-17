import type { Db } from '@/lib/db/client';
import { addMonths, monthBounds } from '@/lib/dates';
import { plannedFor } from '@/lib/db/repo/budgets';
import { countsUnspentAsSaved } from '@/lib/db/repo/profiles';

export interface CategoryLine {
  grp: 'Expenses' | 'Bills';
  sub: string;
  spentCents: number;
  plannedCents: number | null;
}

export interface MonthSummary {
  month: string;
  transactionCount: number;
  income: number;
  expenses: number;
  bills: number;
  savings: number;
  investments: number;
  debts: number;
  /** Expenses + Bills */
  spent: number;
  /** Savings + Investments transactions only */
  recordedSaved: number;
  /** The money you didn't spend (never below zero), counted as saved when the profile's switch is on */
  unspent: number;
  /** recordedSaved, plus unspent when the switch is on (it is by default) */
  saved: number;
  /** Income minus everything that went out, saved or paid toward debts */
  leftOver: number;
  savingsRatePct: number | null;
  uncategorizedCount: number;
  uncategorizedCents: number;
  categories: CategoryLine[];
  /** Planned Expenses + Bills, or null when nothing is planned */
  plannedSpend: number | null;
}

export async function monthSummary(db: Db, profileId: number, month: string): Promise<MonthSummary> {
  const [from, to] = monthBounds(month);
  // four independent reads, fetched together
  const [groups, planned, spentRows, countsUnspent] = await Promise.all([
    db.prepare('SELECT grp, SUM(amount_cents - other_share_cents) AS total, COUNT(*) AS n FROM transactions WHERE profile_id = ? AND date >= ? AND date < ? GROUP BY grp')
      .all(profileId, from, to) as Promise<{ grp: string | null; total: number; n: number }[]>,
    plannedFor(db, profileId, month),
    db.prepare("SELECT grp, sub, SUM(amount_cents - other_share_cents) AS total FROM transactions WHERE profile_id = ? AND date >= ? AND date < ? AND grp IN ('Expenses','Bills') GROUP BY grp, sub")
      .all(profileId, from, to) as Promise<{ grp: 'Expenses' | 'Bills'; sub: string; total: number }[]>,
    countsUnspentAsSaved(db, profileId),
  ]);
  const sum = (g: string) => groups.find((r) => r.grp === g)?.total ?? 0;
  const none = groups.find((r) => r.grp === null);

  const lines = new Map<string, CategoryLine>();
  for (const r of spentRows) lines.set(`${r.grp}|${r.sub}`, { grp: r.grp, sub: r.sub, spentCents: r.total, plannedCents: planned.get(`${r.grp}|${r.sub}`) ?? null });
  let plannedSpend = 0;
  for (const [key, cents] of planned) {
    const [grp, sub] = [key.slice(0, key.indexOf('|')), key.slice(key.indexOf('|') + 1)];
    if (grp !== 'Expenses' && grp !== 'Bills') continue;
    plannedSpend += cents;
    if (!lines.has(key)) lines.set(key, { grp, sub, spentCents: 0, plannedCents: cents });
  }

  const income = sum('Income'), expenses = sum('Expenses'), bills = sum('Bills');
  const savings = sum('Savings'), investments = sum('Investments'), debts = sum('Debts');
  const spent = expenses + bills;
  const recordedSaved = savings + investments;
  const leftOver = income - spent - recordedSaved - debts;
  const unspent = Math.max(0, leftOver);
  const saved = recordedSaved + (countsUnspent ? unspent : 0);

  return {
    month,
    transactionCount: groups.reduce((s, r) => s + r.n, 0),
    income, expenses, bills, savings, investments, debts, spent, recordedSaved, unspent, saved,
    leftOver,
    savingsRatePct: income > 0 ? Math.round((saved / income) * 100) : null,
    uncategorizedCount: none?.n ?? 0,
    uncategorizedCents: none?.total ?? 0,
    categories: [...lines.values()].sort((x, y) => y.spentCents - x.spentCents || (y.plannedCents ?? 0) - (x.plannedCents ?? 0) || x.sub.localeCompare(y.sub)),
    plannedSpend: plannedSpend > 0 ? plannedSpend : null,
  };
}

/** Expenses + Bills from the 1st up to and including `day`, for "so far this month" comparisons. */
export async function spentThroughDay(db: Db, profileId: number, month: string, day: number): Promise<number> {
  const upTo = `${month}-${String(day).padStart(2, '0')}`;
  const r = await db
    .prepare("SELECT COALESCE(SUM(amount_cents - other_share_cents), 0) AS total FROM transactions WHERE profile_id = ? AND date >= ? AND date <= ? AND grp IN ('Expenses','Bills')")
    .get(profileId, `${month}-01`, upTo) as { total: number };
  return r.total;
}

export async function monthsWithData(db: Db, profileId: number): Promise<{ month: string; count: number }[]> {
  return await db
    .prepare('SELECT substr(date, 1, 7) AS month, COUNT(*) AS count FROM transactions WHERE profile_id = ? GROUP BY month ORDER BY month DESC')
    .all(profileId) as { month: string; count: number }[];
}

export interface MerchantHistory {
  /** Net total for the calendar year of `endMonth` */
  yearTotalCents: number;
  count: number;
  avgCents: number;
  /** The six months ending at `endMonth`, oldest first */
  months: { month: string; totalCents: number }[];
}

/** What you spent at one merchant (matched by description, ignoring capitals and spaces at the ends). */
export async function merchantHistory(db: Db, profileId: number, description: string, endMonth: string): Promise<MerchantHistory | null> {
  const name = description.trim().toLowerCase();
  if (!name) return null;
  const year = endMonth.slice(0, 4);
  const yearRow = await db
    .prepare("SELECT COALESCE(SUM(amount_cents - other_share_cents), 0) AS total, COUNT(*) AS n FROM transactions WHERE profile_id = ? AND LOWER(TRIM(description)) = ? AND date >= ? AND date < ?")
    .get(profileId, name, `${year}-01-01`, `${Number(year) + 1}-01-01`) as { total: number; n: number };
  const months: { month: string; totalCents: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const m = addMonths(endMonth, -i);
    const [from, to] = monthBounds(m);
    const r = await db
      .prepare('SELECT COALESCE(SUM(amount_cents - other_share_cents), 0) AS total FROM transactions WHERE profile_id = ? AND LOWER(TRIM(description)) = ? AND date >= ? AND date < ?')
      .get(profileId, name, from, to) as { total: number };
    months.push({ month: m, totalCents: r.total });
  }
  return { yearTotalCents: yearRow.total, count: yearRow.n, avgCents: yearRow.n ? Math.round(yearRow.total / yearRow.n) : 0, months };
}

export interface YearMonth { month: string; incomeCents: number; savedCents: number; spentCents: number; ratePct: number | null }

/** Income, saved (Savings + Investments, plus what you didn't spend when that switch is on) and spent (Expenses + Bills) for each month of a year, counting only your share of split purchases. */
export async function yearSavings(db: Db, profileId: number, year: number): Promise<{ months: YearMonth[]; incomeCents: number; savedCents: number; ratePct: number | null }> {
  const rows = await db
    .prepare("SELECT substr(date, 1, 7) AS m, grp, SUM(amount_cents - other_share_cents) AS n FROM transactions WHERE profile_id = ? AND date >= ? AND date < ? AND grp IS NOT NULL GROUP BY m, grp")
    .all(profileId, `${year}-01-01`, `${year + 1}-01-01`) as { m: string; grp: string; n: number }[];
  const withUnspent = await countsUnspentAsSaved(db, profileId);
  const months: YearMonth[] = [];
  for (let i = 1; i <= 12; i++) {
    const month = `${year}-${String(i).padStart(2, '0')}`;
    const sum = (...g: string[]) => rows.filter((r) => r.m === month && g.includes(r.grp)).reduce((s, r) => s + r.n, 0);
    const incomeCents = sum('Income');
    const recorded = sum('Savings', 'Investments');
    const unspent = Math.max(0, incomeCents - sum('Expenses', 'Bills') - recorded - sum('Debts'));
    const savedCents = recorded + (withUnspent ? unspent : 0);
    months.push({ month, incomeCents, savedCents, spentCents: sum('Expenses', 'Bills'), ratePct: incomeCents > 0 ? Math.round((savedCents / incomeCents) * 100) : null });
  }
  const incomeCents = months.reduce((s, m) => s + m.incomeCents, 0);
  const savedCents = months.reduce((s, m) => s + m.savedCents, 0);
  return { months, incomeCents, savedCents, ratePct: incomeCents > 0 ? Math.round((savedCents / incomeCents) * 100) : null };
}

/** Your usual monthly spending: the average over the (up to) `count` months before `currentMonth` that have any. */
export async function averageMonthlySpent(db: Db, profileId: number, currentMonth: string, count = 3): Promise<number> {
  const spent: number[] = [];
  for (let i = 1; i <= count; i++) {
    const s = (await monthSummary(db, profileId, addMonths(currentMonth, -i))).spent;
    if (s > 0) spent.push(s);
  }
  return spent.length ? Math.round(spent.reduce((a, b) => a + b, 0) / spent.length) : 0;
}

/** The date of your most recent transaction, so pages can tell when your records are behind. */
export async function latestTransactionDate(db: Db, profileId: number): Promise<string | null> {
  return (await db.prepare('SELECT MAX(date) AS d FROM transactions WHERE profile_id = ?').get(profileId) as { d: string | null }).d;
}

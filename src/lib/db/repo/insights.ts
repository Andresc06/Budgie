import type { Db } from '@/lib/db/client';
import { addMonths, daysInMonth, monthKey } from '@/lib/dates';
import { plannedFor } from '@/lib/db/repo/budgets';
import { insightsFor, type CategoryHistory, type Insight } from '@/lib/forecast';

const HISTORY_MONTHS = 6;

/** Everyday spending only (bills are fixed and scheduled, so they are not forecast). Heads-up messages for the month `today` is in. One query for the history, one for the plan. */
export async function monthInsights(db: Db, profileId: number, today: string): Promise<Insight[]> {
  const month = monthKey(today);
  const first = addMonths(month, -HISTORY_MONTHS);
  const [rows, planned] = await Promise.all([
    db.prepare(
      `SELECT substr(date, 1, 7) AS month, grp, sub, SUM(amount_cents - other_share_cents) AS total FROM transactions
       WHERE profile_id = ? AND date >= ? AND date < ? AND grp = 'Expenses' GROUP BY month, grp, sub`,
    ).all(profileId, `${first}-01`, `${addMonths(month, 1)}-01`) as Promise<{ month: string; grp: string; sub: string; total: number }[]>,
    plannedFor(db, profileId, month),
  ]);
  const previousMonths = Array.from({ length: HISTORY_MONTHS }, (_, i) => addMonths(month, i - HISTORY_MONTHS));
  const byKey = new Map<string, { spent: number; previous: Map<string, number> }>();
  for (const r of rows) {
    const key = `${r.grp}|${r.sub}`;
    const e = byKey.get(key) ?? { spent: 0, previous: new Map() };
    if (r.month === month) e.spent += r.total; else e.previous.set(r.month, r.total);
    byKey.set(key, e);
  }
  const categories: CategoryHistory[] = [];
  for (const [key, e] of byKey) {
    const [grp, sub] = [key.slice(0, key.indexOf('|')), key.slice(key.indexOf('|') + 1)];
    // months before the first one that has any data are not "zero spending", they are simply not recorded yet
    const firstWithData = previousMonths.findIndex((m) => e.previous.has(m));
    const previous = firstWithData < 0 ? [] : previousMonths.slice(firstWithData).map((m) => e.previous.get(m) ?? 0);
    categories.push({ grp, sub, spentCents: e.spent, plannedCents: planned.get(key) ?? null, previous });
  }
  return insightsFor(categories, Number(today.slice(8)), daysInMonth(month));
}

import type { Db } from '@/lib/db/client';
import { addMonths } from '@/lib/dates';
import { getProfile } from '@/lib/db/repo/profiles';
import { monthSummary } from '@/lib/db/repo/reports';
import { goalProgress } from '@/lib/db/repo/goals';
import { listBills } from '@/lib/db/repo/bills';
import { netWorthAt } from '@/lib/db/repo/balances';
import { getBalance } from '@/lib/db/repo/splits';

/**
 * Everything the AI service is allowed to see about you: totals worked out here, in dollars.
 * Never individual transactions, descriptions, account names, profile names or anyone else's data.
 * Merchant names and their totals are added only if you switched that on.
 */
export interface Facts {
  today: string;
  savingsTargetPct: number;
  months: { month: string; income: number; spent: number; saved: number; leftOver: number; savingsRatePct: number | null; categories: { group: string; name: string; spent: number; planned: number | null }[] }[];
  goals: { name: string; saved: number; target: number | null; monthlyPlan: number | null; avgMonthlyLast3: number }[];
  bills: { name: string; dueDay: number | null; amount: number | null }[];
  /** Positive: the other person(s) owe you. Negative: you owe them. */
  sharedBalance: number;
  /** Own accounts minus card balances, or null if no balances are recorded. */
  netWorth: number | null;
  merchants?: { name: string; total: number; visits: number }[];
}

const d = (cents: number) => Math.round(cents) / 100;

export async function buildFacts(db: Db, profileId: number, today: string, opts: { shareMerchants: boolean }): Promise<Facts> {
  const profile = (await getProfile(db, profileId))!;
  const current = today.slice(0, 7);
  const months: Facts['months'] = [];
  for (let i = 11; i >= 0; i--) {
    const m = addMonths(current, -i);
    const s = await monthSummary(db, profileId, m);
    if (s.transactionCount === 0 && s.plannedSpend === null) continue;
    months.push({
      month: m, income: d(s.income), spent: d(s.spent), saved: d(s.recordedSaved), leftOver: d(s.leftOver), savingsRatePct: s.income > 0 ? Math.round((s.recordedSaved / s.income) * 100) : null,
      categories: s.categories.map((c) => ({ group: c.grp, name: c.sub, spent: d(c.spentCents), planned: c.plannedCents === null ? null : d(c.plannedCents) })),
    });
  }
  const others = (await db.prepare('SELECT id FROM profiles WHERE id <> ?').all(profileId) as { id: number }[]);
  const nw = await netWorthAt(db, profileId, today);
  const sharedBalances = await Promise.all(others.map((o) => getBalance(db, profileId, o.id)));
  const facts: Facts = {
    today,
    savingsTargetPct: profile.savingsTargetPct,
    months,
    goals: (await goalProgress(db, profileId, today)).map((g) => ({ name: g.name.trim(), saved: d(g.savedCents), target: g.targetCents === null ? null : d(g.targetCents), monthlyPlan: g.monthlyCents === null ? null : d(g.monthlyCents), avgMonthlyLast3: d(g.avgMonthlyCents) })),
    bills: (await listBills(db, profileId)).map((b) => ({ name: b.name, dueDay: b.dueDay, amount: b.amountCents === null ? null : d(b.amountCents) })),
    sharedBalance: d(sharedBalances.reduce((s, b) => s + b.balanceCents, 0)),
    netWorth: nw.items.length ? d(nw.netCents) : null,
  };
  if (opts.shareMerchants) {
    const rows = await db.prepare(
      `SELECT description AS name, SUM(amount_cents - other_share_cents) AS total, COUNT(*) AS visits FROM transactions
       WHERE profile_id = ? AND grp IN ('Expenses','Bills') AND description <> '' AND date >= ? GROUP BY LOWER(TRIM(description)) ORDER BY total DESC LIMIT 25`,
    ).all(profileId, `${addMonths(current, -11)}-01`) as { name: string; total: number; visits: number }[];
    facts.merchants = rows.map((r) => ({ name: r.name.trim(), total: d(r.total), visits: r.visits }));
  }
  return facts;
}

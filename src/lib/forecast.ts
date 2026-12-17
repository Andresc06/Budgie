/**
 * Heads-up messages worked out on your own computer, from your own history. No AI, no network.
 * Two kinds:
 *  - "overspend": at the pace of a typical month, this category will finish above the amount you planned.
 *  - "unusual": this category has already cost more this month than any normal month for you (mean + 2 standard deviations).
 * All money is whole cents.
 */
export interface CategoryHistory {
  grp: string;
  sub: string;
  /** Spent so far this month (your share). */
  spentCents: number;
  /** Planned for this month, or null. */
  plannedCents: number | null;
  /** Full previous months, oldest first, including zeros for months with no spending. */
  previous: number[];
}

export interface Insight {
  kind: 'overspend' | 'unusual';
  grp: string;
  sub: string;
  spentCents: number;
  /** Where the month is heading (overspend) or a normal month's average (unusual). */
  projectedCents: number;
  plannedCents: number | null;
  /** How far over the plan (overspend), or over the usual amount (unusual). */
  overCents: number;
}

const MIN_DAYS_PASSED = 5;
const MIN_NOTABLE_CENTS = 2000;

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const stdev = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };

/** Where this category will end the month: what is spent plus a typical month's spending for the days left (or the current pace if there is no history). */
export function projectMonthEnd(spentCents: number, previous: number[], day: number, daysInMonth: number): number {
  const left = 1 - day / daysInMonth;
  const usable = previous.filter((x) => x > 0);
  if (usable.length >= 2) return Math.round(spentCents + mean(previous) * left);
  return Math.round(Math.max(spentCents, spentCents / (day / daysInMonth)));
}

export function insightsFor(categories: CategoryHistory[], day: number, daysInMonth: number): Insight[] {
  if (day < MIN_DAYS_PASSED) return [];
  const out: Insight[] = [];
  for (const c of categories) {
    const projected = projectMonthEnd(c.spentCents, c.previous, day, daysInMonth);
    if (c.plannedCents !== null && c.plannedCents > 0 && projected > c.plannedCents * 1.05 && projected - c.plannedCents >= MIN_NOTABLE_CENTS) {
      out.push({ kind: 'overspend', grp: c.grp, sub: c.sub, spentCents: c.spentCents, projectedCents: projected, plannedCents: c.plannedCents, overCents: projected - c.plannedCents });
      continue; // one message per category
    }
    if (c.previous.length >= 3) {
      const m = mean(c.previous);
      const limit = m + 2 * stdev(c.previous);
      if (c.spentCents > limit && c.spentCents > m * 1.3 && c.spentCents - m >= MIN_NOTABLE_CENTS) {
        out.push({ kind: 'unusual', grp: c.grp, sub: c.sub, spentCents: c.spentCents, projectedCents: Math.round(m), plannedCents: c.plannedCents, overCents: Math.round(c.spentCents - m) });
      }
    }
  }
  return out.sort((a, b) => b.overCents - a.overCents);
}

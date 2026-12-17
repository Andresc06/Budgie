import type { Db } from '@/lib/db/client';
import { AppError } from '@/lib/errors';
import { isGroup } from '@/lib/constants';

/**
 * Planned amounts apply from the month they are set until a later month changes them.
 * Setting nothing (null) from a month onward stops carrying the amount forward.
 */
export async function setBudget(db: Db, profileId: number, month: string, grp: string, sub: string, plannedCents: number | null): Promise<void> {
  if (!isGroup(grp)) throw new AppError('Choose a category group.');
  if (!/^\d{4}-\d{2}$/.test(month)) throw new AppError('Choose a month.');
  if (plannedCents !== null && (!Number.isInteger(plannedCents) || plannedCents < 0)) throw new AppError('Enter an amount of zero or more (not a negative amount).');
  await db.prepare(
    `INSERT INTO budgets (profile_id, month, grp, sub, planned_cents) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (profile_id, month, grp, sub) DO UPDATE SET planned_cents = excluded.planned_cents`,
  ).run(profileId, month, grp, sub, plannedCents ?? 0);
}

/** The planned amount in effect for a month, keyed "Group|Subcategory". Zero means no plan. */
export async function plannedFor(db: Db, profileId: number, month: string): Promise<Map<string, number>> {
  const rows = await db
    .prepare(
      `SELECT b.grp, b.sub, b.planned_cents FROM budgets b
       WHERE b.profile_id = ? AND b.month = (
         SELECT MAX(month) FROM budgets WHERE profile_id = b.profile_id AND grp = b.grp AND sub = b.sub AND month <= ?
       )`,
    )
    .all(profileId, month) as { grp: string; sub: string; planned_cents: number }[];
  const out = new Map<string, number>();
  for (const r of rows) if (r.planned_cents > 0) out.set(`${r.grp}|${r.sub}`, r.planned_cents);
  return out;
}

import type { Db } from '@/lib/db/client';
import { monthKey, todayIso } from '@/lib/dates';
import { monthsWithData } from '@/lib/db/repo/reports';

export const isMonth = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

/**
 * Which month to show when none is chosen: this month if it has data, otherwise the most recent month
 * that does, otherwise this month.
 */
export async function defaultMonth(db: Db, profileId: number, requested?: string): Promise<{ month: string; isCurrent: boolean; usedFallback: boolean }> {
  const current = monthKey(todayIso());
  if (isMonth(requested)) return { month: requested, isCurrent: requested === current, usedFallback: false };
  const months = await monthsWithData(db, profileId);
  if (months.some((m) => m.month === current) || months.length === 0) return { month: current, isCurrent: true, usedFallback: false };
  const latest = months.find((m) => m.month <= current) ?? months[0];
  return { month: latest.month, isCurrent: false, usedFallback: true };
}

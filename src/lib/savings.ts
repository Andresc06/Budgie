import { addMonths } from '@/lib/dates';

export interface GoalProjection {
  status: 'no-target' | 'reached' | 'on-track' | 'no-pace';
  /** The month you are expected to reach the target, as YYYY-MM. */
  etaMonth: string | null;
  /** Cents added per month that the estimate is based on. */
  paceCents: number;
  /** True when the estimate uses the amount you planned, because you haven't saved lately. */
  usedPlan: boolean;
}

/** When a savings goal will be reached: at your real recent pace, or else at the monthly amount you planned. */
export function projectGoal(o: { targetCents: number | null; savedCents: number; avgMonthlyCents: number; planMonthlyCents: number | null; currentMonth: string }): GoalProjection {
  if (o.targetCents === null || o.targetCents <= 0) return { status: 'no-target', etaMonth: null, paceCents: 0, usedPlan: false };
  if (o.savedCents >= o.targetCents) return { status: 'reached', etaMonth: null, paceCents: 0, usedPlan: false };
  const usedPlan = o.avgMonthlyCents <= 0 && (o.planMonthlyCents ?? 0) > 0;
  const pace = o.avgMonthlyCents > 0 ? o.avgMonthlyCents : usedPlan ? (o.planMonthlyCents as number) : 0;
  if (pace <= 0) return { status: 'no-pace', etaMonth: null, paceCents: 0, usedPlan: false };
  const months = Math.ceil((o.targetCents - o.savedCents) / pace);
  return { status: 'on-track', etaMonth: addMonths(o.currentMonth, months), paceCents: pace, usedPlan };
}

import type { Db } from '@/lib/db/client';
import { AppError } from '@/lib/errors';
import { addMonths } from '@/lib/dates';
import { projectGoal, type GoalProjection } from '@/lib/savings';
import { addCategory, renameCategory } from '@/lib/db/repo/setup';

export interface Goal {
  id: number;
  name: string;
  targetCents: number | null;
  startingCents: number;
  monthlyCents: number | null;
  notes: string;
}

export interface GoalInput {
  name: string;
  targetCents?: number | null;
  startingCents?: number;
  monthlyCents?: number | null;
  notes?: string;
}

const toGoal = (r: Record<string, any>): Goal => ({ id: r.id, name: r.name, targetCents: r.target_cents ?? null, startingCents: r.starting_cents ?? 0, monthlyCents: r.monthly_cents ?? null, notes: r.notes ?? '' });

function clean(i: GoalInput) {
  if (!i.name || !i.name.trim()) throw new AppError('Enter a name for the goal.');
  const money = (v: number | null | undefined, what: string) => {
    if (v === null || v === undefined) return null;
    if (!Number.isInteger(v) || v < 0) throw new AppError(`Enter ${what} as zero or more.`);
    return v;
  };
  return { name: i.name, target: money(i.targetCents, 'the target'), starting: money(i.startingCents, 'what you already have') ?? 0, monthly: money(i.monthlyCents, 'the monthly amount'), notes: i.notes ?? '' };
}

export async function listGoals(db: Db, profileId: number): Promise<Goal[]> {
  return (await db.prepare('SELECT * FROM goals WHERE profile_id = ? ORDER BY sort, id').all(profileId) as Record<string, any>[]).map(toGoal);
}

const getGoal = async (db: Db, profileId: number, id: number) => await db.prepare('SELECT * FROM goals WHERE id = ? AND profile_id = ?').get(id, profileId) as Record<string, any> | undefined;

/** A goal is a Savings subcategory with a target: deposits into that subcategory count toward it. */
export async function createGoal(db: Db, profileId: number, input: GoalInput): Promise<Goal> {
  const c = clean(input);
  return await db.transaction(async (db) => {
      if (await db.prepare('SELECT 1 FROM goals WHERE profile_id = ? AND name = ?').get(profileId, c.name)) throw new AppError('You already have a goal with that name.');
      const next = (await db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM goals WHERE profile_id = ?').get(profileId) as { n: number }).n;
      const info = await db.prepare('INSERT INTO goals (profile_id, name, target_cents, starting_cents, monthly_cents, notes, sort) VALUES (?, ?, ?, ?, ?, ?, ?)').run(profileId, c.name, c.target, c.starting, c.monthly, c.notes, next);
      await addCategory(db, profileId, 'Savings', c.name);
      return toGoal((await getGoal(db, profileId, Number(info.lastInsertRowid)))!);
    });
}

/** Renaming a goal also renames its Savings subcategory, so past deposits stay with it. */
export async function updateGoal(db: Db, profileId: number, id: number, input: GoalInput): Promise<Goal> {
  const cur = await getGoal(db, profileId, id);
  if (!cur) throw new AppError('Goal not found.');
  const c = clean(input);
  return await db.transaction(async (db) => {
      if (c.name !== cur.name) {
        if (await db.prepare('SELECT 1 FROM goals WHERE profile_id = ? AND name = ? AND id <> ?').get(profileId, c.name, id)) throw new AppError('You already have a goal with that name.');
        if (await db.prepare("SELECT 1 FROM categories WHERE profile_id = ? AND grp = 'Savings' AND name = ?").get(profileId, cur.name)) await renameCategory(db, profileId, 'Savings', cur.name, c.name);
        else await addCategory(db, profileId, 'Savings', c.name);
      }
      await db.prepare('UPDATE goals SET name = ?, target_cents = ?, starting_cents = ?, monthly_cents = ?, notes = ? WHERE id = ? AND profile_id = ?').run(c.name, c.target, c.starting, c.monthly, c.notes, id, profileId);
      return toGoal((await getGoal(db, profileId, id))!);
    });
}

/** Removes the goal. Its Savings transactions stay. */
export async function deleteGoal(db: Db, profileId: number, id: number): Promise<void> {
  if ((await db.prepare('DELETE FROM goals WHERE id = ? AND profile_id = ?').run(id, profileId)).changes === 0) throw new AppError('Goal not found.');
}

export interface GoalProgress extends Goal {
  savedCents: number;
  pct: number;
  /** Average added per month over the 3 months before this one. */
  avgMonthlyCents: number;
  monthsSinceDeposit: number | null;
  /** You planned a monthly amount and money used to go in, but nothing has for 2 or more months. */
  stalled: boolean;
  projection: GoalProjection;
}

const monthsBetween = (from: string, to: string) => (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7));

export async function goalProgress(db: Db, profileId: number, today: string): Promise<GoalProgress[]> {
  const current = today.slice(0, 7);
  const window = [1, 2, 3].map((i) => addMonths(current, -i));
  const totals = new Map((await db.prepare("SELECT sub, SUM(amount_cents - other_share_cents) AS n FROM transactions WHERE profile_id = ? AND grp = 'Savings' GROUP BY sub").all(profileId) as { sub: string; n: number }[]).map((r) => [r.sub, r.n]));
  const byMonth = await db.prepare("SELECT sub, substr(date, 1, 7) AS m, SUM(amount_cents - other_share_cents) AS n FROM transactions WHERE profile_id = ? AND grp = 'Savings' AND substr(date, 1, 7) >= ? AND substr(date, 1, 7) <= ? GROUP BY sub, m").all(profileId, window[2], window[0]) as { sub: string; m: string; n: number }[];
  const lastDep = new Map((await db.prepare("SELECT sub, MAX(substr(date, 1, 7)) AS m FROM transactions WHERE profile_id = ? AND grp = 'Savings' AND amount_cents > 0 AND substr(date, 1, 7) <= ? GROUP BY sub").all(profileId, current) as { sub: string; m: string }[]).map((r) => [r.sub, r.m]));

  return (await listGoals(db, profileId)).map((g) => {
    const saved = g.startingCents + (totals.get(g.name) ?? 0);
    const avg = Math.round(byMonth.filter((r) => r.sub === g.name).reduce((s, r) => s + r.n, 0) / 3);
    const last = lastDep.get(g.name) ?? null;
    const since = last ? monthsBetween(last, current) : null;
    return {
      ...g, savedCents: saved, avgMonthlyCents: avg, monthsSinceDeposit: since,
      pct: g.targetCents ? Math.min(100, Math.round((saved / g.targetCents) * 100)) : 0,
      stalled: (g.monthlyCents ?? 0) > 0 && since !== null && since >= 2,
      projection: projectGoal({ targetCents: g.targetCents, savedCents: saved, avgMonthlyCents: avg, planMonthlyCents: g.monthlyCents, currentMonth: current }),
    };
  });
}

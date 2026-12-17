'use server';

import { revalidatePath } from 'next/cache';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { AppError } from '@/lib/errors';
import { toCents } from '@/lib/money';
import { createGoal, deleteGoal, updateGoal } from '@/lib/db/repo/goals';
import { setBalance } from '@/lib/db/repo/balances';
import { setCountUnspentAsSaved, setSavingsTarget } from '@/lib/db/repo/profiles';
import { clearOpening, setOpening } from '@/lib/db/repo/rollover';
import type { ActionState } from '@/lib/action-state';

const refresh = () => revalidatePath('/', 'layout');
const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');

async function guarded(fn: () => ActionState | Promise<ActionState>): Promise<ActionState> {
  try { return await fn(); } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    console.error(e);
    return { error: 'Something went wrong. Nothing was changed.' };
  }
}

/** An optional dollar amount: empty means "not set". */
function optionalCents(fd: FormData, key: string, label: string): number | null {
  const t = str(fd, key).trim();
  if (t === '') return null;
  const c = toCents(t);
  if (c === null) throw new AppError(`“${t}” is not an amount (${label}).`);
  return c;
}

export async function saveGoalAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    const input = {
      name: str(fd, 'name'),
      targetCents: optionalCents(fd, 'target', 'target'),
      startingCents: optionalCents(fd, 'starting', 'what you already have') ?? 0,
      monthlyCents: optionalCents(fd, 'monthly', 'monthly amount'),
      notes: str(fd, 'notes'),
    };
    const id = str(fd, 'id');
    if (id) await updateGoal(getDb(), me.id, Number(id), input); else await createGoal(getDb(), me.id, input);
    refresh();
    return { ok: true, message: id ? 'Goal saved.' : 'Goal added.' };
  });
}

export async function deleteGoalAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    await deleteGoal(getDb(), me.id, Number(fd.get('id')));
    refresh();
    return { ok: true, message: 'Goal removed.' };
  });
}

/** One balance per account, all on the same day. Empty boxes are left alone. */
export async function saveBalancesAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    const db = getDb();
    const date = str(fd, 'date');
    const ids = str(fd, 'ids').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
    let saved = 0;
    await db.transaction(async (db) => {
            for (const id of ids) {
              const t = str(fd, `b${id}`).trim();
              if (t === '') continue;
              const c = toCents(t);
              if (c === null) throw new AppError(`“${t}” is not an amount.`);
              await setBalance(db, me.id, id, date, c);
              saved++;
            }
          });
    if (saved === 0) throw new AppError('Type at least one balance.');
    refresh();
    return { ok: true, message: `${saved} balance${saved === 1 ? '' : 's'} saved.` };
  });
}

export async function saveTargetAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    await setSavingsTarget(getDb(), me.id, Number(str(fd, 'pct')));
    refresh();
    return { ok: true, message: 'Target saved.' };
  });
}

/** The balance you start carrying from, and the month it starts. Leave the amount empty to turn the rollover off. */
export async function saveOpeningAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    const t = str(fd, 'amount').trim();
    if (t === '') { await clearOpening(getDb(), me.id); refresh(); return { ok: true, message: 'Rollover turned off.' }; }
    const c = toCents(t);
    if (c === null) throw new AppError(`“${t}” is not an amount.`);
    await setOpening(getDb(), me.id, c, str(fd, 'month'));
    refresh();
    return { ok: true, message: 'Opening balance saved.' };
  });
}

export async function saveCountUnspentAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    await setCountUnspentAsSaved(getDb(), me.id, str(fd, 'on') === '1');
    refresh();
    return { ok: true, message: 'Saved.' };
  });
}

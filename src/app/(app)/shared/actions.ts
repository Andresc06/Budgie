'use server';

import { revalidatePath } from 'next/cache';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { AppError } from '@/lib/errors';
import { toCents } from '@/lib/money';
import { todayIso } from '@/lib/dates';
import { createSplit, disputeSplit, markSeen, recordSettlement, removeSplit, resolveSplit, setSplitPaid, updateSplit } from '@/lib/db/repo/splits';
import type { ActionState } from '@/lib/action-state';

const refresh = () => revalidatePath('/', 'layout');
const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');

async function guarded(fn: () => ActionState | Promise<ActionState>): Promise<ActionState> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    console.error(e);
    return { error: 'Something went wrong. Nothing was changed.' };
  }
}

/** Create or change the split on one of your transactions. */
export async function saveSplitAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    const db = getDb();
    const txId = Number(fd.get('txId'));
    const input = { otherId: Number(fd.get('otherId')), method: str(fd, 'method'), value: str(fd, 'value') };
    if (fd.get('existing') === '1') await updateSplit(db, me.id, txId, input);
    else await createSplit(db, me.id, txId, input);
    refresh();
    return { ok: true, message: 'Split saved.' };
  });
}

export async function removeSplitAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    await removeSplit(getDb(), me.id, Number(fd.get('txId')));
    refresh();
    return { ok: true, message: 'Split removed.' };
  });
}

export async function acceptSplitAction(fd: FormData): Promise<void> {
  const me = await requireProfile();
  try { await markSeen(getDb(), me.id, Number(fd.get('id'))); } catch (e) { if (!(e instanceof AppError)) throw e; }
  refresh();
}

export async function disputeSplitAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    await disputeSplit(getDb(), me.id, Number(fd.get('id')), str(fd, 'note'));
    refresh();
    return { ok: true, message: 'Disputed.' };
  });
}

export async function resolveSplitAction(fd: FormData): Promise<void> {
  const me = await requireProfile();
  try { await resolveSplit(getDb(), me.id, Number(fd.get('id'))); } catch (e) { if (!(e instanceof AppError)) throw e; }
  refresh();
}

export async function recordPaymentAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    const cents = toCents(str(fd, 'amount'));
    if (cents === null) throw new AppError('Enter an amount, like 25.00.');
    await recordSettlement(getDb(), me.id, {
      otherId: Number(fd.get('otherId')), direction: str(fd, 'direction') === 'receive' ? 'receive' : 'pay',
      amountCents: cents, how: str(fd, 'how'), date: str(fd, 'date'), note: str(fd, 'note'),
    });
    refresh();
    return { ok: true, message: 'Payment recorded.' };
  });
}

/** The tick box on a shared item: ticked means the other person paid that share back. */
export async function setPaidAction(fd: FormData): Promise<void> {
  const me = await requireProfile();
  try { await setSplitPaid(getDb(), me.id, Number(fd.get('id')), fd.get('paid') === '1', todayIso()); } catch (e) { if (!(e instanceof AppError)) throw e; }
  refresh();
}

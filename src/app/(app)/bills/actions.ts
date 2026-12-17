'use server';

import { revalidatePath } from 'next/cache';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { AppError } from '@/lib/errors';
import { todayIso } from '@/lib/dates';
import { toCents } from '@/lib/money';
import { addBillFromSubscription, createBill, deleteBill, getBill, dismissAlerts, hideSubscription, restoreAlerts, updateBill } from '@/lib/db/repo/bills';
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

export async function saveBillAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    const day = str(fd, 'dueDay').trim();
    const amt = str(fd, 'amount').trim();
    const cents = amt === '' ? null : toCents(amt);
    if (amt !== '' && cents === null) throw new AppError(`“${amt}” is not an amount.`);
    const input = { name: str(fd, 'name'), dueDay: day === '' ? null : Number(day), amountCents: cents, cycle: str(fd, 'cycle') };
    const id = str(fd, 'id');
    if (id) await updateBill(getDb(), me.id, Number(id), input); else await createBill(getDb(), me.id, input);
    refresh();
    return { ok: true, message: id ? 'Bill saved.' : 'Bill added.' };
  });
}

export async function deleteBillAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => { await deleteBill(getDb(), me.id, Number(fd.get('id'))); refresh(); return { ok: true, message: 'Bill removed.' }; });
}

/** "Update bill amount": the bill's planned amount becomes what you actually paid last. */
export async function updateBillAmountAction(fd: FormData): Promise<void> {
  const me = await requireProfile();
  try {
    const bill = await getBill(getDb(), me.id, Number(fd.get('id')));
    const cents = toCents(str(fd, 'amount'));
    if (bill && cents !== null) await updateBill(getDb(), me.id, bill.id, { name: bill.name, dueDay: bill.dueDay, amountCents: cents, cycle: bill.cycle });
  } catch (e) { if (!(e instanceof AppError)) throw e; }
  refresh();
}

export async function addBillFromSubscriptionAction(fd: FormData): Promise<void> {
  const me = await requireProfile();
  try { await addBillFromSubscription(getDb(), me.id, str(fd, 'key'), todayIso()); } catch (e) { if (!(e instanceof AppError)) throw e; }
  refresh();
}

export async function hideSubscriptionAction(fd: FormData): Promise<void> {
  const me = await requireProfile();
  await hideSubscription(getDb(), me.id, str(fd, 'key'));
  refresh();
}

/** Dismisses one or several "Worth a look" alerts. They come back only if the situation changes (a new price, a new due date). */
export async function dismissAlertsAction(fd: FormData): Promise<void> {
  const me = await requireProfile();
  await dismissAlerts(getDb(), me.id, fd.getAll('key').map(String));
  refresh();
}

export async function restoreAlertsAction(): Promise<void> {
  const me = await requireProfile();
  await restoreAlerts(getDb(), me.id);
  refresh();
}

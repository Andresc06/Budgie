'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { AppError } from '@/lib/errors';
import { isGroup, type Group } from '@/lib/constants';
import { toCents } from '@/lib/money';
import { splitMany } from '@/lib/db/repo/splits';
import { createTransaction, deleteTransactions, setCategoryFor, updateTransaction } from '@/lib/db/repo/transactions';

export interface TxState {
  error?: string;
  ok?: boolean;
  message?: string;
}

const refresh = () => revalidatePath('/', 'layout');

function readCategory(fd: FormData): { grp: Group | null; sub: string } {
  const grp = String(fd.get('grp') ?? '');
  return { grp: isGroup(grp) ? grp : null, sub: String(fd.get('sub') ?? '') };
}

function readAccount(fd: FormData): number | null {
  const v = String(fd.get('accountId') ?? '');
  return v === '' ? null : Number(v);
}

async function guarded(fn: () => TxState | Promise<TxState>): Promise<TxState> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    console.error(e);
    return { error: 'Something went wrong. Nothing was changed.' };
  }
}

export async function updateTransactionAction(_prev: TxState, fd: FormData): Promise<TxState> {
  const me = await requireProfile();
  return await guarded(async () => {
    const amount = toCents(String(fd.get('amount') ?? ''));
    if (amount === null) throw new AppError('Enter an amount, like 12.50.');
    const { grp, sub } = readCategory(fd);
    await updateTransaction(getDb(), me.id, Number(fd.get('id')), {
      date: String(fd.get('date') ?? ''),
      amountCents: amount,
      description: String(fd.get('description') ?? ''),
      accountId: readAccount(fd),
      note: String(fd.get('note') ?? ''),
      grp,
      sub,
      ...(fd.get('dismissFlag') === 'on' ? { flag: null } : {}),
    });
    refresh();
    return { ok: true, message: 'Saved.' };
  });
}

export async function createTransactionAction(_prev: TxState, fd: FormData): Promise<TxState> {
  const me = await requireProfile();
  const result = await guarded(async () => {
    const amount = toCents(String(fd.get('amount') ?? ''));
    if (amount === null) throw new AppError('Enter an amount, like 12.50.');
    const { grp, sub } = readCategory(fd);
    const t = await createTransaction(getDb(), me.id, {
      date: String(fd.get('date') ?? ''),
      amountCents: amount,
      description: String(fd.get('description') ?? ''),
      accountId: readAccount(fd),
      note: String(fd.get('note') ?? ''),
      grp,
      sub,
    });
    refresh();
    return { ok: true, message: t.date };
  });
  if (result.ok) redirect(`/transactions?month=${result.message!.slice(0, 7)}`);
  return result;
}

export async function deleteTransactionAction(fd: FormData): Promise<void> {
  const me = await requireProfile();
  await deleteTransactions(getDb(), me.id, [Number(fd.get('id'))]);
  refresh();
  redirect('/transactions');
}

const readIds = (fd: FormData) => String(fd.get('ids') ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);

export async function bulkCategoryAction(_prev: TxState, fd: FormData): Promise<TxState> {
  const me = await requireProfile();
  return await guarded(async () => {
    const { grp, sub } = readCategory(fd);
    if (!grp) throw new AppError('Choose a category first.');
    const n = await setCategoryFor(getDb(), me.id, readIds(fd), grp, sub);
    refresh();
    return { ok: true, message: `${n} transaction${n === 1 ? '' : 's'} updated.` };
  });
}

export async function bulkDeleteAction(_prev: TxState, fd: FormData): Promise<TxState> {
  const me = await requireProfile();
  return await guarded(async () => {
    const n = await deleteTransactions(getDb(), me.id, readIds(fd));
    refresh();
    return { ok: true, message: `${n} transaction${n === 1 ? '' : 's'} deleted.` };
  });
}

/** Splits every selected purchase the same way (for example equally), each one separately. */
export async function bulkSplitAction(_prev: TxState, fd: FormData): Promise<TxState> {
  const me = await requireProfile();
  return await guarded(async () => {
    const r = await splitMany(getDb(), me.id, readIds(fd), { otherId: Number(fd.get('otherId')), method: String(fd.get('method') ?? ''), value: String(fd.get('value') ?? '') });
    refresh();
    const k = r.skipped;
    const skipped = [k.alreadySplit && `${k.alreadySplit} already split`, k.sharedWithYou && `${k.sharedWithYou} shared with you`, k.income && `${k.income} income`, k.other && `${k.other} not possible`].filter(Boolean).join(', ');
    return { ok: true, message: `${r.split} transaction${r.split === 1 ? '' : 's'} split.${skipped ? ` Skipped: ${skipped}.` : ''}` };
  });
}

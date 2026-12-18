'use server';

import { mkdirSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { revalidatePath } from 'next/cache';
import { getDb } from '@/lib/db/client';
import { requireProfile, startSession } from '@/lib/auth/guard';
import { deleteProfileSessions } from '@/lib/auth/session';
import { backupDb, saveBeforeDelete } from '@/lib/db/backup';
import { todayIso } from '@/lib/dates';
import { passwordsRequired } from '@/lib/auth/policy';
import { demoBlocked } from '@/lib/demo-mode';
import { AppError, addPassword, deleteProfileChecked, changePassword, removePassword, setAppearance, setAvatar, verifyLoginThrottled } from '@/lib/db/repo/profiles';
import { addCategory, deleteCategory, renameCategory } from '@/lib/db/repo/setup';
import { archiveAccount, createAccount, updateAccount } from '@/lib/db/repo/accounts';
import { plannedFor, setBudget } from '@/lib/db/repo/budgets';
import { addRule, deleteRule } from '@/lib/db/repo/rules';
import { ACCOUNT_TYPES, type AccountType } from '@/lib/constants';
import { toCents } from '@/lib/money';
import { validatePassword } from '@/lib/auth/password';
import type { ActionState } from '@/lib/action-state';

const refresh = () => revalidatePath('/', 'layout');

async function guarded(fn: () => ActionState | Promise<ActionState>): Promise<ActionState> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    console.error(e);
    return { error: 'Something went wrong. Nothing was changed.' };
  }
}

const str = (fd: FormData, k: string) => String(fd.get(k) ?? '');

// ----- categories
export async function addCategoryAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    const name = str(fd, 'name');
    if (!await addCategory(getDb(), me.id, str(fd, 'grp'), name)) throw new AppError('That category already exists.');
    refresh();
    return { ok: true, message: `Added ${name.trim()}.` };
  });
}

export async function renameCategoryAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    await renameCategory(getDb(), me.id, str(fd, 'grp'), str(fd, 'old'), str(fd, 'name'));
    refresh();
    return { ok: true, message: 'Renamed.' };
  });
}

export async function deleteCategoryAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    await deleteCategory(getDb(), me.id, str(fd, 'grp'), str(fd, 'old'));
    refresh();
    return { ok: true, message: 'Deleted.' };
  });
}

// ----- accounts
export async function saveAccountAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    const type = str(fd, 'type') as AccountType;
    if (!(ACCOUNT_TYPES as readonly string[]).includes(type)) throw new AppError('Choose an account type.');
    const limitText = str(fd, 'limit').trim();
    const limit = limitText === '' ? null : toCents(limitText);
    if (limitText !== '' && limit === null) throw new AppError('Enter the credit limit as a number, like 3000.');
    const input = { name: str(fd, 'name'), type, bank: str(fd, 'bank'), last4: str(fd, 'last4'), creditLimitCents: limit, importPdfs: fd.get('importPdfs') === 'on' };
    const id = str(fd, 'id');
    if (id) await updateAccount(getDb(), me.id, Number(id), input);
    else await createAccount(getDb(), me.id, input);
    refresh();
    return { ok: true, message: id ? 'Changes saved.' : 'Account added.' };
  });
}

export async function archiveAccountAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    await archiveAccount(getDb(), me.id, Number(fd.get('id')));
    refresh();
    return { ok: true, message: 'Archived.' };
  });
}

// ----- planned amounts
export async function saveBudgetAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    const db = getDb();
    const month = str(fd, 'month');
    const current = await plannedFor(db, me.id, month);
    const count = Number(fd.get('count'));
    let changed = 0;
    await db.transaction(async (db) => {
            for (let i = 0; i < count; i++) {
              const grp = str(fd, `g${i}`);
              const sub = str(fd, `s${i}`);
              const text = str(fd, `v${i}`).trim();
              const before = current.get(`${grp}|${sub}`) ?? null;
              const after = text === '' ? null : toCents(text);
              if (text !== '' && after === null) throw new AppError(`“${text}” is not an amount (${sub}).`);
              if ((after ?? null) === before || (after === 0 && before === null)) continue;
              await setBudget(db, me.id, month, grp, sub, after);
              changed++;
            }
          });
    refresh();
    return { ok: true, message: changed ? `Saved ${changed} change${changed === 1 ? '' : 's'}. They apply from this month onward.` : 'Nothing changed.' };
  });
}

// ----- appearance
export async function saveAppearanceAction(fd: FormData): Promise<void> {
  const me = await requireProfile();
  const palette = str(fd, 'palette') || me.palette;
  const mode = str(fd, 'mode') || me.mode;
  try {
    await setAppearance(getDb(), me.id, { palette, mode });
  } catch (e) {
    if (!(e instanceof AppError)) throw e;
  }
  refresh();
}

// ----- password
export async function setAvatarAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    await setAvatar(getDb(), me.id, { symbol: str(fd, 'symbol'), color: str(fd, 'color') });
    refresh();
    return { ok: true, message: 'Picture saved.' };
  });
}

export async function changePasswordAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    demoBlocked('Changing passwords');
    const db = getDb();
    if (!(await verifyLoginThrottled(db, me.id, str(fd, 'current')))) throw new AppError('Your current password is not right.');
    const next = str(fd, 'next');
    if (next !== str(fd, 'again')) throw new AppError('The two new passwords are not the same.');
    const problem = validatePassword(next);
    if (problem) throw new AppError(problem);
    await changePassword(db, me.id, next);
    await deleteProfileSessions(db, me.id); // logs out other devices
    await startSession(me.id);        // but keep this one
    return { ok: true, message: 'Password changed. Other devices were logged out.' };
  });
}

// ----- backup
export async function backupAction(_p: ActionState): Promise<ActionState> {
  await requireProfile();
  return await guarded(async () => {
    demoBlocked('Backups');
    const db = getDb();
    if (!db.isLocalFile) throw new AppError('Backups of the hosted database are kept by whoever runs Budgie. You can download your own data from this page.');
    const file = await backupDb(db);
    const dir = dirname(file);
    const n = readdirSync(dir).filter((f) => f.endsWith('.db')).length;
    return { ok: true, message: `Backed up to ${file} (${n} backup${n === 1 ? '' : 's'} so far).` };
  });
}

// ----- rules
export async function addRuleAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    await addRule(getDb(), me.id, { contains: str(fd, 'contains'), grp: str(fd, 'grp'), sub: str(fd, 'sub'), splitWithId: str(fd, 'splitWith') ? Number(str(fd, 'splitWith')) : null });
    refresh();
    return { ok: true, message: 'Rule added.' };
  });
}

export async function deleteRuleAction(fd: FormData): Promise<void> {
  const me = await requireProfile();
  try { await deleteRule(getDb(), me.id, Number(fd.get('id'))); } catch (e) { if (!(e instanceof AppError)) throw e; }
  refresh();
}

export async function removePasswordAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    demoBlocked('Removing a password');
    if (passwordsRequired(getDb())) throw new AppError('Passwords are required on the hosted site, so this one can’t be removed. You can change it instead.');
    await removePassword(getDb(), me.id, str(fd, 'current'));
    refresh();
    return { ok: true, message: 'Password removed. This profile now opens with one click.' };
  });
}

export async function addPasswordAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    demoBlocked('Adding a password');
    if (str(fd, 'next') !== str(fd, 'again')) throw new AppError('The two passwords are not the same.');
    await addPassword(getDb(), me.id, str(fd, 'next'));
    refresh();
    return { ok: true, message: 'Password added.' };
  });
}

/** Deletes the other profile. A backup of everything is saved first, so a mistake can be undone. */
export async function deleteProfileAction(_p: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireProfile();
  return await guarded(async () => {
    demoBlocked('Deleting profiles');
    const db = getDb();
    let saved = '';
    const targetId = Number(fd.get('id'));
    await deleteProfileChecked(db, me.id, targetId, str(fd, 'confirm'), str(fd, 'password'), async () => { saved = await saveBeforeDelete(db, targetId, todayIso()); });
    refresh();
    return { ok: true, message: `Deleted. ${saved}` };
  });
}

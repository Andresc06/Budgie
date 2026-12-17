'use server';

import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db/client';
import { createProfile, listProfiles, AppError } from '@/lib/db/repo/profiles';
import { startSession } from '@/lib/auth/guard';
import { PASSWORD_REQUIRED_MESSAGE, passwordsRequired } from '@/lib/auth/policy';
import type { FormState } from '@/app/login/actions';

/** Creates the very first profile. Only works while there are no profiles yet. */
export async function createFirstProfileAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const db = getDb();
  if ((await listProfiles(db)).length > 0) redirect('/login');
  const name = String(formData.get('name') ?? '');
  const password = String(formData.get('password') ?? '');
  const again = String(formData.get('again') ?? '');
  if (password !== again) return { error: 'The two passwords are not the same.' };
  if (password === '' && passwordsRequired(db)) return { error: PASSWORD_REQUIRED_MESSAGE };
  let id: number;
  try {
    id = (await createProfile(db, { name, password })).id;
  } catch (e) {
    if (e instanceof AppError) return { error: e.message };
    throw e;
  }
  await startSession(id);
  redirect('/get-started');
}

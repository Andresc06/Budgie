'use server';

import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db/client';
import { getProfile, verifyLogin } from '@/lib/db/repo/profiles';
import { LoginLimiter } from '@/lib/auth/ratelimit';
import { NO_PASSWORD_LOGIN_MESSAGE, passwordsRequired } from '@/lib/auth/policy';
import { endSession, startSession } from '@/lib/auth/guard';

export interface FormState {
  error?: string;
  ok?: boolean;
}

export async function loginAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = Number(formData.get('profileId'));
  const password = String(formData.get('password') ?? '');
  const db = getDb();
  const profile = await getProfile(db, id);
  if (!profile) return { error: 'Choose your profile first.' };
  if (!profile.hasPassword) {
    if (passwordsRequired(db)) return { error: NO_PASSWORD_LOGIN_MESSAGE };
    await startSession(id);
    redirect('/overview');
  }
  if (!password) return { error: 'Enter your password.' };

  const key = String(id);
  const limiter = new LoginLimiter(db);
  const turn = await limiter.attempt(key);
  if (!turn.allowed) {
    const minutes = Math.ceil(turn.retryAfterSeconds / 60);
    return { error: `Too many tries. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.` };
  }
  if (!(await verifyLogin(db, id, password))) return { error: 'That password is not right.' };
  await limiter.succeed(key);
  await startSession(id);
  redirect('/overview');
}

export async function logoutAction(): Promise<void> {
  await endSession();
  redirect('/login');
}

export async function switchProfileAction(formData: FormData): Promise<void> {
  const id = Number(formData.get('profileId'));
  await endSession();
  redirect(`/login?p=${id}`);
}

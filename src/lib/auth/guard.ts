import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db/client';
import { createSession, deleteSession, getSessionProfile } from '@/lib/auth/session';
import type { Profile } from '@/lib/db/repo/profiles';
import { passwordsRequired } from '@/lib/auth/policy';

export const SESSION_COOKIE = 'budget_session';

/** The profile logged in on this device, or null. Looked up once per request. */
export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const db = getDb();
  const profile = token ? await getSessionProfile(db, token) : null;
  // where passwords are required, a profile without one never counts as logged in (even with an old session)
  return profile && !profile.hasPassword && passwordsRequired(db) ? null : profile;
});

/** Use at the top of every private page: sends you to the login screen if nobody is logged in. */
export async function requireProfile(): Promise<Profile> {
  const profile = await getCurrentProfile();
  if (!profile) redirect('/login');
  return profile;
}

export async function startSession(profileId: number): Promise<void> {
  const { token, expiresAt } = await createSession(getDb(), profileId);
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.BUDGET_HTTPS === '1' || !getDb().isLocalFile || (process.env.BUDGIE_DEMO === '1' && process.env.NODE_ENV === 'production' && process.env.BUDGET_HTTPS !== '0'),
    path: '/',
    expires: new Date(expiresAt),
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await deleteSession(getDb(), token);
  jar.delete(SESSION_COOKIE);
}

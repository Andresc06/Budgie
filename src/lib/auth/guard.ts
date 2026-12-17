import { cache } from 'react';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db/client';
import { createSession, deleteSession, getSessionProfile } from '@/lib/auth/session';
import type { Profile } from '@/lib/db/repo/profiles';
import { passwordsRequired } from '@/lib/auth/policy';
import { DEMO_COOKIE, DEMO_PROFILE, isDemo } from '@/lib/demo-mode';
import { ensureDemo } from '@/lib/demo';
import { todayIso } from '@/lib/dates';
import { listProfiles } from '@/lib/db/repo/profiles';

export const SESSION_COOKIE = 'budget_session';

/** The profile logged in on this device, or null. Looked up once per request. */
export const getCurrentProfile = cache(async (): Promise<Profile | null> => {
  const jar = await cookies();
  const db = getDb();
  if (isDemo() && jar.get(DEMO_COOKIE)?.value === '1') {
    // The public demo may run on several server copies that each hold their own made-up data, so its login is just this
    // marker (there is nothing private to protect) instead of a session stored in one copy's database.
    await ensureDemo(db, todayIso());
    const demo = (await listProfiles(db)).find((p) => p.name === DEMO_PROFILE);
    if (demo) return demo;
  }
  const token = jar.get(SESSION_COOKIE)?.value;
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

export async function startDemoSession(): Promise<void> {
  (await cookies()).set(DEMO_COOKIE, '1', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 24 * 3600, secure: process.env.NODE_ENV === 'production' && process.env.BUDGET_HTTPS !== '0' });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  jar.delete(DEMO_COOKIE);
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await deleteSession(getDb(), token);
  jar.delete(SESSION_COOKIE);
}

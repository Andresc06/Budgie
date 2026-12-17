import { createHash, randomBytes } from 'node:crypto';
import type { Db } from '@/lib/db/client';
import { rowToProfile, type Profile } from '@/lib/db/repo/profiles';

export const SESSION_DAYS = 30;
const DAY_MS = 24 * 3600 * 1000;

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** The random token goes in the cookie; only its hash is stored, so a leaked database cannot be used to log in. */
export async function createSession(db: Db, profileId: number, now = Date.now()): Promise<{ token: string; expiresAt: number }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = now + SESSION_DAYS * DAY_MS;
  await db.prepare('INSERT INTO sessions (id, profile_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(hashToken(token), profileId, now, expiresAt);
  return { token, expiresAt };
}

export async function getSessionProfile(db: Db, token: string, now = Date.now()): Promise<Profile | null> {
  if (!token) return null;
  const id = hashToken(token);
  const row = await db
    .prepare('SELECT p.*, s.expires_at AS expires_at FROM sessions s JOIN profiles p ON p.id = s.profile_id WHERE s.id = ?')
    .get(id) as (Record<string, unknown> & { expires_at: number }) | undefined;
  if (!row) return null;
  if (row.expires_at <= now) {
    await db.prepare('DELETE FROM sessions WHERE id = ?').run(id);
    return null;
  }
  return rowToProfile(row);
}

export async function deleteSession(db: Db, token: string): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE id = ?').run(hashToken(token));
}

export async function deleteProfileSessions(db: Db, profileId: number): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE profile_id = ?').run(profileId);
}

export async function purgeExpiredSessions(db: Db, now = Date.now()): Promise<void> {
  await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now);
}

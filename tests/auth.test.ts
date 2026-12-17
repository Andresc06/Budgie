import { describe, it, expect } from 'vitest';
import { hashPassword, verifyPassword, validatePassword } from '@/lib/auth/password';
import { createSession, getSessionProfile, deleteSession } from '@/lib/auth/session';
import { LoginLimiter } from '@/lib/auth/ratelimit';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';

describe('passwords', () => {
  it('verifies the right password and rejects a wrong one', async () => {
    const h = await hashPassword('correct horse');
    expect(await verifyPassword('correct horse', h)).toBe(true);
    expect(await verifyPassword('wrong horse', h)).toBe(false);
  });
  it('never stores the password and salts every hash', async () => {
    const a = await hashPassword('correct horse');
    const b = await hashPassword('correct horse');
    expect(a).not.toContain('correct horse');
    expect(a).not.toBe(b);
  });
  it('rejects a malformed stored hash instead of throwing', async () => {
    expect(await verifyPassword('x', 'not-a-hash')).toBe(false);
  });
  it('asks for at least 8 characters', () => {
    expect(validatePassword('short')).toMatch(/8 characters/);
    expect(validatePassword('long enough')).toBeNull();
  });
});

describe('sessions', () => {
  const setup = async () => {
    const db = openDb(':memory:');
    const p = await createProfile(db, { name: 'Andres', password: 'password123' });
    return { db, p };
  };

  it('identifies the profile from the token and stores only a hash of it', async () => {
    const { db, p } = await setup();
    const { token } = await createSession(db, p.id, 1_000);
    expect((await getSessionProfile(db, token, 2_000))?.id).toBe(p.id);
    expect(await db.prepare('SELECT id FROM sessions WHERE id = ?').get(token)).toBeUndefined();
  });
  it('rejects unknown tokens', async () => {
    const { db } = await setup();
    expect(await getSessionProfile(db, 'nope', 1)).toBeNull();
  });
  it('expires after 30 days', async () => {
    const { db, p } = await setup();
    const { token } = await createSession(db, p.id, 0);
    const day = 24 * 3600 * 1000;
    expect(await getSessionProfile(db, token, 29 * day)).not.toBeNull();
    expect(await getSessionProfile(db, token, 31 * day)).toBeNull();
  });
  it('ends when logging out', async () => {
    const { db, p } = await setup();
    const { token } = await createSession(db, p.id, 0);
    await deleteSession(db, token);
    expect(await getSessionProfile(db, token, 1)).toBeNull();
  });
  it('ends when the profile is deleted', async () => {
    const { db, p } = await setup();
    const { token } = await createSession(db, p.id, 0);
    await db.prepare('DELETE FROM profiles WHERE id = ?').run(p.id);
    expect(await getSessionProfile(db, token, 1)).toBeNull();
  });
});

describe('login attempts', () => {
  const MIN = 60 * 1000;
  it('allows 5 tries, then locks the profile and says how long to wait', async () => {
    const l = new LoginLimiter(openDb(':memory:'));
    for (let i = 0; i < 5; i++) expect((await l.attempt('a', i * 1000)).allowed).toBe(true);
    const sixth = await l.attempt('a', 10 * 1000);
    expect(sixth.allowed).toBe(false);
    expect(sixth.retryAfterSeconds).toBeGreaterThan(0);
    expect(sixth.retryAfterSeconds).toBeLessThanOrEqual(15 * 60);
  });
  it('does not lock one profile because of another', async () => {
    const l = new LoginLimiter(openDb(':memory:'));
    for (let i = 0; i < 6; i++) await l.attempt('a', i);
    expect((await l.attempt('b', 100)).allowed).toBe(true);
  });
  it('lets you in again after 15 minutes', async () => {
    const l = new LoginLimiter(openDb(':memory:'));
    for (let i = 0; i < 6; i++) await l.attempt('a', 0);
    expect((await l.attempt('a', 16 * MIN)).allowed).toBe(true);
  });
  it('forgets the tries after a right password', async () => {
    const l = new LoginLimiter(openDb(':memory:'));
    for (let i = 0; i < 4; i++) await l.attempt('a', i);
    await l.succeed('a');
    for (let i = 0; i < 5; i++) expect((await l.attempt('a', 100 + i)).allowed).toBe(true);
  });
  it('does not extend the lock when someone keeps hammering the login', async () => {
    const l = new LoginLimiter(openDb(':memory:'));
    for (let i = 0; i < 5; i++) await l.attempt('a', 0);
    for (let m = 1; m < 15; m++) expect((await l.attempt('a', m * MIN)).allowed).toBe(false); // turned away every minute
    expect((await l.attempt('a', 15 * MIN + 1000)).allowed).toBe(true); // still frees up exactly 15 minutes after the first tries
  });
  it('holds even when the tries come from separate connections to the same database (separate server copies)', async () => {
    const { mkdtempSync } = await import('node:fs'); const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
    const file = join(mkdtempSync(join(tmpdir(), 'budgie-')), 'rl.db');
    const first = openDb(file); await first.prepare('SELECT 1').get(); // set up the file, then a second connection joins
    const a = new LoginLimiter(first); const b = new LoginLimiter(openDb(file));
    for (let i = 0; i < 3; i++) { await a.attempt('p', i); await b.attempt('p', i); }
    expect((await a.attempt('p', 10)).allowed).toBe(false);
  });
});

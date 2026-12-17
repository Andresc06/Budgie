import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { openDb, type Db } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { passwordsRequired } from '@/lib/auth/policy';

let db: Db;
const started: number[] = [];

vi.mock('@/lib/db/client', async (orig) => ({ ...(await orig<typeof import('@/lib/db/client')>()), getDb: () => db }));
vi.mock('@/lib/auth/guard', () => ({ startSession: async (id: number) => { started.push(id); }, endSession: async () => {} }));
vi.mock('next/navigation', () => ({ redirect: (to: string) => { throw new Error(`REDIRECT ${to}`); } }));

const hosted = (local: Db): Db => Object.create(local, { isLocalFile: { value: false } });
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

beforeEach(() => { started.length = 0; delete process.env.BUDGIE_REQUIRE_PASSWORD; });
afterEach(() => { delete process.env.BUDGIE_REQUIRE_PASSWORD; });

describe('where passwords are required', () => {
  it('is on for a hosted database and off for a local file, unless the setting says otherwise', () => {
    const local = openDb(':memory:');
    expect(passwordsRequired(local)).toBe(false);
    expect(passwordsRequired(hosted(local))).toBe(true);
    process.env.BUDGIE_REQUIRE_PASSWORD = '1'; expect(passwordsRequired(local)).toBe(true);
    process.env.BUDGIE_REQUIRE_PASSWORD = '0'; expect(passwordsRequired(hosted(local))).toBe(false);
  });
});

describe('logging in on a hosted database', () => {
  it('refuses a profile that has no password, and never starts a session for it', async () => {
    const { loginAction } = await import('@/app/login/actions');
    const local = openDb(':memory:'); db = hosted(local);
    const open = await createProfile(db, { name: 'NoPass', password: '' });
    const res = await loginAction({}, form({ profileId: String(open.id), password: '' }));
    expect(res.error).toMatch(/no password/i);
    expect(started).toEqual([]);
  });

  it('still opens a password-less profile on a local file (the old, optional behavior)', async () => {
    const { loginAction } = await import('@/app/login/actions');
    db = openDb(':memory:');
    const open = await createProfile(db, { name: 'NoPass', password: '' });
    await expect(loginAction({}, form({ profileId: String(open.id), password: '' }))).rejects.toThrow(/REDIRECT \/overview/);
    expect(started).toEqual([open.id]);
  });

  it('lets in the right password, and turns the guesser away after 5 wrong ones, even if the 6th is right', async () => {
    const { loginAction } = await import('@/app/login/actions');
    const local = openDb(':memory:'); db = hosted(local);
    const p = await createProfile(db, { name: 'Pass', password: 'correct horse battery' });
    for (let i = 0; i < 5; i++) expect((await loginAction({}, form({ profileId: String(p.id), password: `wrong-guess-${i}` }))).error).toMatch(/not right/i);
    const sixth = await loginAction({}, form({ profileId: String(p.id), password: 'correct horse battery' }));
    expect(sixth.error).toMatch(/too many/i);
    expect(started).toEqual([]);
  });

  it('accepts the right password when the tries have not run out', async () => {
    const { loginAction } = await import('@/app/login/actions');
    const local = openDb(':memory:'); db = hosted(local);
    const p = await createProfile(db, { name: 'Pass', password: 'correct horse battery' });
    await expect(loginAction({}, form({ profileId: String(p.id), password: 'correct horse battery' }))).rejects.toThrow(/REDIRECT \/overview/);
    expect(started).toEqual([p.id]);
  });
});

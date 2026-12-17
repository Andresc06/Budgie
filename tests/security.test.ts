import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile, deleteProfileChecked, removePassword, verifyLoginThrottled } from '@/lib/db/repo/profiles';
import { validatePassword, verifyPassword, hashPassword } from '@/lib/auth/password';
import { hostAllowed } from '@/proxy';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Alex', password: 'correct horse battery' });
  const b = await createProfile(db, { name: 'Sister', password: 'another long secret' });
  return { db, a, b };
};

describe('password guessing is limited everywhere a password is asked for', () => {
  it('deleting another profile cannot be used to guess its password without limit', async () => {
    const { db, a, b } = await setup();
    for (let i = 0; i < 5; i++) await expect(deleteProfileChecked(db, a.id, b.id, 'Sister', `wrong-guess-${i}`)).rejects.toThrow(/not Sister/);
    await expect(deleteProfileChecked(db, a.id, b.id, 'Sister', 'another long secret')).rejects.toThrow(/Too many tries/);
  });
  it('removing a password is limited too, and a right password still works before the limit', async () => {
    const { db, a } = await setup();
    for (let i = 0; i < 5; i++) expect(await verifyLoginThrottled(db, a.id, `nope-${i}`)).toBe(false);
    await expect(removePassword(db, a.id, 'correct horse battery')).rejects.toThrow(/Too many tries/);
  });
  it('a right answer resets the count', async () => {
    const { db, a } = await setup();
    for (let i = 0; i < 4; i++) await verifyLoginThrottled(db, a.id, 'bad');
    expect(await verifyLoginThrottled(db, a.id, 'correct horse battery')).toBe(true);
    expect(await verifyLoginThrottled(db, a.id, 'bad')).toBe(false);
  });
});

describe('password length', () => {
  it('rejects absurdly long passwords instead of hashing them', async () => {
    expect(validatePassword('x'.repeat(300))).toMatch(/at most/);
    const h = await hashPassword('correct horse battery');
    expect(await verifyPassword('x'.repeat(5_000_000), h)).toBe(false);
  });
});

describe('only expected host names are answered (DNS rebinding)', () => {
  it('allows this computer and the home network', () => {
    for (const h of ['localhost:3000', '127.0.0.1:3000', '[::1]:3000', '192.168.1.20:3443', '10.0.0.5', 'my-mac.local:3443']) expect(hostAllowed(h, '', false)).toBe(true);
  });
  it('refuses an attacker domain that points at this computer', () => {
    for (const h of ['evil.example.com', 'evil.example.com:3000', '127.0.0.1.evil.com', 'localhost.evil.com', '8.8.8.8', null]) expect(hostAllowed(h, '', false)).toBe(false);
  });
  it('allows names you list, and any name on a hosted site', () => {
    expect(hostAllowed('budget.example.com', 'budget.example.com', false)).toBe(true);
    expect(hostAllowed('anything.example.com', '', true)).toBe(true);
  });
});

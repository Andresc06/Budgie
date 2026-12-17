import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile, listProfiles, deleteProfile, deleteProfileChecked } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createAccount } from '@/lib/db/repo/accounts';
import { createTransaction, listTransactions, getTransaction } from '@/lib/db/repo/transactions';
import { createSplit, getBalance, recordSettlement } from '@/lib/db/repo/splits';
import { createGoal } from '@/lib/db/repo/goals';
import { createBill } from '@/lib/db/repo/bills';
import { monthSummary } from '@/lib/db/repo/reports';
import { createSession, getSessionProfile } from '@/lib/auth/session';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: '' });
  const s = await createProfile(db, { name: 'Sister', password: '' });
  const c = await createProfile(db, { name: 'Third', password: '' });
  for (const p of [a, s, c]) await addCategory(db, p.id, 'Expenses', 'Clothes');
  return { db, a, s, c };
};
const count = async (db: ReturnType<typeof openDb>, table: string, id: number) => (await db.prepare(`SELECT COUNT(*) n FROM ${table} WHERE profile_id = ?`).get(id) as { n: number }).n;

describe('deleting a profile', () => {
  it('removes everything the profile owns', async () => {
    const { db, a, s } = await setup();
    await createAccount(db, s.id, { name: 'Her card', type: 'credit' });
    await createTransaction(db, s.id, { date: '2026-10-01', grp: 'Expenses', sub: 'Clothes', amountCents: 1000, description: 'x' });
    await createGoal(db, s.id, { name: 'Trip' }); await createBill(db, s.id, { name: 'Gym', dueDay: 1 });
    const token = (await createSession(db, s.id)).token;
    await deleteProfile(db, a.id, s.id, 'Sister');
    for (const t of ['accounts', 'transactions', 'goals', 'bills', 'categories']) expect(await count(db, t, s.id)).toBe(0);
    expect((await listProfiles(db)).map((p) => p.name)).toEqual(['Andres', 'Third']);
    expect(await getSessionProfile(db, token)).toBeNull();
  });
  it('keeps the other person’s budget right: what they paid counts fully again, and what was shared with them stays as a normal entry', async () => {
    const { db, a, s } = await setup();
    const mine = await createTransaction(db, a.id, { date: '2026-10-22', grp: 'Expenses', sub: 'Clothes', amountCents: 8000, description: 'Calvin Klein' });
    await createSplit(db, a.id, mine.id, { otherId: s.id, method: 'amount', value: '25' });
    const hers = await createTransaction(db, s.id, { date: '2026-10-20', grp: 'Expenses', sub: 'Clothes', amountCents: 6000, description: 'Shoes' });
    await createSplit(db, s.id, hers.id, { otherId: a.id, method: 'equal' });
    await recordSettlement(db, s.id, { otherId: a.id, direction: 'pay', amountCents: 500, how: 'Cash', date: '2026-10-25' });
    expect((await monthSummary(db, a.id, '2026-10')).expenses).toBe(5500 + 3000);
    await deleteProfile(db, a.id, s.id, 'Sister');
    // the $80 he paid is fully his again, and her $30 share of the shoes stays in his budget as an ordinary entry
    expect((await monthSummary(db, a.id, '2026-10')).expenses).toBe(8000 + 3000);
    const kept = (await listTransactions(db, a.id, { q: 'shoes' }))[0];
    expect(kept).toMatchObject({ source: 'manual', splitId: null, amountCents: 3000 });
    expect(await getTransaction(db, a.id, mine.id)).toMatchObject({ otherShareCents: 0, splitId: null });
    expect((await db.prepare('SELECT COUNT(*) n FROM splits').get() as { n: number }).n).toBe(0);
    expect((await db.prepare('SELECT COUNT(*) n FROM settlements').get() as { n: number }).n).toBe(0);
  });
  it('does not touch a third profile or its splits with the one who stays', async () => {
    const { db, a, s, c } = await setup();
    const t = await createTransaction(db, a.id, { date: '2026-10-22', grp: 'Expenses', sub: 'Clothes', amountCents: 4000, description: 'x' });
    await createSplit(db, a.id, t.id, { otherId: c.id, method: 'equal' });
    await createTransaction(db, s.id, { date: '2026-10-22', grp: 'Expenses', sub: 'Clothes', amountCents: 100, description: 'y' });
    await deleteProfile(db, a.id, s.id, 'Sister');
    expect((await getBalance(db, a.id, c.id)).balanceCents).toBe(2000);
    expect(await listTransactions(db, c.id, {})).toHaveLength(1);
  });
  it('needs the exact name typed, and refuses to delete yourself or someone who does not exist', async () => {
    const { db, a, s } = await setup();
    await expect(deleteProfile(db, a.id, s.id, 'sis')).rejects.toThrow(/name/i);
    await expect(deleteProfile(db, a.id, s.id, '')).rejects.toThrow(/name/i);
    await expect(deleteProfile(db, a.id, a.id, 'Andres')).rejects.toThrow(/your own/i);
    await expect(deleteProfile(db, a.id, 999, 'x')).rejects.toThrow(/not found/i);
    expect(await listProfiles(db)).toHaveLength(3);
  });
  it('matches the name ignoring capitals and spaces at the ends', async () => {
    const { db, a, s } = await setup();
    await deleteProfile(db, a.id, s.id, '  sister ');
    expect(await listProfiles(db)).toHaveLength(2);
  });
  it('asks for that profile’s password when it has one', async () => {
    const db = openDb(':memory:');
    const a = await createProfile(db, { name: 'Andres', password: '' });
    const s = await createProfile(db, { name: 'Sister', password: 'sister-pass-1' });
    await expect(deleteProfileChecked(db, a.id, s.id, 'Sister', 'wrong')).rejects.toThrow(/password/i);
    await deleteProfileChecked(db, a.id, s.id, 'Sister', 'sister-pass-1');
    expect(await listProfiles(db)).toHaveLength(1);
  });
});

describe('the backup before deleting', () => {
  it('is made only after every check passes, and before anything is removed', async () => {
    const { db, a, s } = await setup();
    let calls = 0; let existedWhenCalled = false;
    await expect(deleteProfileChecked(db, a.id, s.id, 'wrong name', '', async () => { calls++; })).rejects.toThrow();
    expect(calls).toBe(0);
    await deleteProfileChecked(db, a.id, s.id, 'Sister', '', async () => { calls++; existedWhenCalled = (await listProfiles(db)).some((p) => p.id === s.id); });
    expect(calls).toBe(1);
    expect(existedWhenCalled).toBe(true);
    expect((await listProfiles(db)).some((p) => p.id === s.id)).toBe(false);
  });
  it('does not delete if the backup fails', async () => {
    const { db, a, s } = await setup();
    await expect(deleteProfileChecked(db, a.id, s.id, 'Sister', '', async () => { throw new Error('disk full'); })).rejects.toThrow(/disk full/);
    expect((await listProfiles(db)).some((p) => p.id === s.id)).toBe(true);
  });
});

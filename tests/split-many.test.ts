import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createTransaction, getTransaction, listTransactions } from '@/lib/db/repo/transactions';
import { createSplit, getBalance, splitMany } from '@/lib/db/repo/splits';
import { monthSummary } from '@/lib/db/repo/reports';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: '' });
  const s = await createProfile(db, { name: 'Andreina', password: '' });
  const c = await createProfile(db, { name: 'Third', password: '' });
  for (const p of [a, s]) { await addCategory(db, p.id, 'Expenses', 'Groceries'); await addCategory(db, p.id, 'Income', 'Paycheck'); }
  const buy = async (cents: number, d = '2026-11-10') => (await createTransaction(db, a.id, { date: d, grp: 'Expenses', sub: 'Groceries', amountCents: cents, description: `Store ${cents}` })).id;
  return { db, a, s, c, buy };
};

describe('splitMany', () => {
  it('splits every selected purchase equally, each one on its own', async () => {
    const { db, a, s, buy } = await setup();
    const ids = [await buy(1513), await buy(8000), await buy(1001)];
    const r = await splitMany(db, a.id, ids, { otherId: s.id, method: 'equal' });
    expect(r.split).toBe(3);
    expect(await Promise.all(ids.map(async (id) => (await getTransaction(db, a.id, id))!.otherShareCents))).toEqual([756, 4000, 500]); // the odd cent stays with the payer
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(756 + 4000 + 500);
    expect(await listTransactions(db, s.id, {})).toHaveLength(3);
    expect((await monthSummary(db, a.id, '2026-11')).expenses).toBe(757 + 4000 + 501);
  });

  it('supports percent and all-theirs', async () => {
    const { db, a, s, buy } = await setup();
    const [x, y] = [await buy(1000), await buy(2000)];
    await splitMany(db, a.id, [x], { otherId: s.id, method: 'percent', value: '25' });
    await splitMany(db, a.id, [y], { otherId: s.id, method: 'all' });
    expect((await getTransaction(db, a.id, x))!.otherShareCents).toBe(250);
    expect((await getTransaction(db, a.id, y))!.otherShareCents).toBe(2000);
  });

  it('skips what cannot be split and says how many of each, instead of failing', async () => {
    const { db, a, s, buy } = await setup();
    const fresh = await buy(1000);
    const already = await buy(2000);
    await createSplit(db, a.id, already, { otherId: s.id, method: 'equal' });
    const pay = (await createTransaction(db, a.id, { date: '2026-11-01', grp: 'Income', sub: 'Paycheck', amountCents: 300000, description: 'Pay' })).id;
    const received = (await listTransactions(db, s.id, {}))[0].id; // her copy of `already`, shared with her
    const r = await splitMany(db, a.id, [fresh, already, pay, 999999], { otherId: s.id, method: 'equal' });
    expect(r).toEqual({ split: 1, skipped: { alreadySplit: 1, sharedWithYou: 0, income: 1, other: 1 } });
    // she cannot split the share she was given, nor Andres's own purchase
    await expect(splitMany(db, s.id, [received, fresh], { otherId: a.id, method: 'equal' })).rejects.toThrow(/1 shared with you, 1 couldn’t/);
  });

  it('explains when nothing could be split', async () => {
    const { db, a, s, buy } = await setup();
    const id = await buy(1000);
    await createSplit(db, a.id, id, { otherId: s.id, method: 'equal' });
    await expect(splitMany(db, a.id, [id], { otherId: s.id, method: 'equal' })).rejects.toThrow(/Nothing was split.*1 already split/);
  });

  it('rejects bad settings without splitting anything, and cannot use someone else’s purchases or yourself', async () => {
    const { db, a, s, buy } = await setup();
    const id = await buy(1000);
    await expect(splitMany(db, a.id, [id], { otherId: s.id, method: 'percent', value: '150' })).rejects.toThrow();
    expect((await getTransaction(db, a.id, id))!.splitId).toBeNull();
    await expect(splitMany(db, a.id, [id], { otherId: a.id, method: 'equal' })).rejects.toThrow();
    await expect(splitMany(db, a.id, [id], { otherId: s.id, method: 'nope' })).rejects.toThrow();
    const hers = (await createTransaction(db, s.id, { date: '2026-11-10', grp: 'Expenses', sub: 'Groceries', amountCents: 500, description: 'Hers' })).id;
    await expect(splitMany(db, a.id, [hers], { otherId: s.id, method: 'equal' })).rejects.toThrow(/Nothing was split/);
  });
});

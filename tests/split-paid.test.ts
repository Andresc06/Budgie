import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createTransaction, getTransaction, deleteTransactions, updateTransaction } from '@/lib/db/repo/transactions';
import { createSplit, disputeSplit, getBalance, listSettlements, listShared, removeSplit, setSplitPaid, updateSplit } from '@/lib/db/repo/splits';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Alex', password: '' });
  const s = await createProfile(db, { name: 'Jordan', password: '' });
  await addCategory(db, a.id, 'Expenses', 'Groceries');
  const tx = async (cents: number, date: string) => await createTransaction(db, a.id, { date, grp: 'Expenses', sub: 'Groceries', amountCents: cents, description: `Store ${date}` });
  const one = await createSplit(db, a.id, (await tx(1513, '2026-11-30')).id, { otherId: s.id, method: 'equal' });
  const two = await createSplit(db, a.id, (await tx(8000, '2026-11-29')).id, { otherId: s.id, method: 'amount', value: '25' });
  return { db, a, s, one, two, tx };
};

describe('ticking a shared item as paid', () => {
  it('moves it out of what she still owes and reduces the balance by exactly its share', async () => {
    const { db, a, s, one, two } = await setup();
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(one.shareCents + two.shareCents);
    await setSplitPaid(db, a.id, one.id, true, '2026-12-03');
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(two.shareCents);
    const items = (await listShared(db, a.id, s.id)).paidByMe;
    expect(items.find((x) => x.id === one.id)).toMatchObject({ paid: true, paidDate: '2026-12-03' });
    expect(items.find((x) => x.id === two.id)).toMatchObject({ paid: false, paidDate: null });
  });

  it('is recorded as a payment from her to you, so the history shows it', async () => {
    const { db, a, s, one } = await setup();
    await setSplitPaid(db, a.id, one.id, true, '2026-12-03');
    const [p] = await listSettlements(db, a.id, s.id);
    expect(p).toMatchObject({ fromId: s.id, toId: a.id, amountCents: one.shareCents, date: '2026-12-03' });
  });

  it('can be unticked, which puts the amount back', async () => {
    const { db, a, s, one, two } = await setup();
    await setSplitPaid(db, a.id, one.id, true, '2026-12-03');
    await setSplitPaid(db, a.id, one.id, false, '2026-12-04');
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(one.shareCents + two.shareCents);
    expect(await listSettlements(db, a.id, s.id)).toHaveLength(0);
  });

  it('ticking twice does not pay it twice', async () => {
    const { db, a, s, one, two } = await setup();
    await setSplitPaid(db, a.id, one.id, true, '2026-12-03');
    await setSplitPaid(db, a.id, one.id, true, '2026-12-04');
    expect(await listSettlements(db, a.id, s.id)).toHaveLength(1);
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(two.shareCents);
  });

  it('only the person who paid can tick it', async () => {
    const { db, a, s, one } = await setup();
    await expect(setSplitPaid(db, s.id, one.id, true, '2026-12-03')).rejects.toThrow(/not found/i);
    expect(await listSettlements(db, a.id, s.id)).toHaveLength(0);
  });

  it('a disputed item cannot be ticked', async () => {
    const { db, a, s, one } = await setup();
    await disputeSplit(db, s.id, one.id, 'not mine');
    await expect(setSplitPaid(db, a.id, one.id, true, '2026-12-03')).rejects.toThrow(/disputed/i);
  });

  it('the split cannot be changed while it is ticked as paid, but can be after unticking', async () => {
    const { db, a, s, one } = await setup();
    const txId = (await db.prepare('SELECT payer_tx_id AS id FROM splits WHERE id = ?').get(one.id) as { id: number }).id;
    await setSplitPaid(db, a.id, one.id, true, '2026-12-03');
    await expect(updateSplit(db, a.id, txId, { method: 'amount', value: '3' })).rejects.toThrow(/ticked as paid/);
    await setSplitPaid(db, a.id, one.id, false, '2026-12-04');
    expect((await updateSplit(db, a.id, txId, { method: 'amount', value: '3' })).shareCents).toBe(300);
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBeGreaterThan(0);
  });

  it('removing the split or deleting the purchase also removes its payment, so the balance stays right', async () => {
    const { db, a, s, one, two } = await setup();
    await setSplitPaid(db, a.id, one.id, true, '2026-12-03');
    await setSplitPaid(db, a.id, two.id, true, '2026-12-03');
    const txOne = (await db.prepare('SELECT payer_tx_id AS id FROM splits WHERE id = ?').get(one.id) as { id: number }).id;
    const txTwo = (await db.prepare('SELECT payer_tx_id AS id FROM splits WHERE id = ?').get(two.id) as { id: number }).id;
    await removeSplit(db, a.id, txOne);
    await deleteTransactions(db, a.id, [txTwo]);
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(0);
    expect(await listSettlements(db, a.id, s.id)).toHaveLength(0);
    expect((await getTransaction(db, a.id, txOne))?.otherShareCents).toBe(0);
  });

  it('the transaction shows whether its share was paid', async () => {
    const { db, a, one } = await setup();
    const txId = (await db.prepare('SELECT payer_tx_id AS id FROM splits WHERE id = ?').get(one.id) as { id: number }).id;
    expect((await getTransaction(db, a.id, txId))?.split?.paid).toBe(false);
    await setSplitPaid(db, a.id, one.id, true, '2026-12-03');
    expect((await getTransaction(db, a.id, txId))?.split?.paid).toBe(true);
  });

  it('a ticked split cannot have its date or description edited until unticked', async () => {
    const { db, a, one, tx } = await setup();
    const txId = (await tx(1000, '2026-11-20')).id;
    const sp = await createSplit(db, a.id, txId, { otherId: one.otherId, method: 'equal' });
    await setSplitPaid(db, a.id, sp.id, true, '2026-12-03');
    await expect(updateTransaction(db, a.id, txId, { description: 'Changed' })).rejects.toThrow(/ticked as paid/);
    await expect(updateTransaction(db, a.id, txId, { date: '2026-11-01' })).rejects.toThrow(/ticked as paid/);
    await setSplitPaid(db, a.id, sp.id, false, '2026-12-04');
    await expect(updateTransaction(db, a.id, txId, { description: 'Changed' })).resolves.toBeTruthy();
  });

  it('a paid item cannot be disputed', async () => {
    const { db, a, s, one } = await setup();
    await setSplitPaid(db, a.id, one.id, true, '2026-12-03');
    await expect(disputeSplit(db, s.id, one.id, 'nope')).rejects.toThrow(/already paid/);
    expect((await getBalance(db, a.id, s.id)).disputedCents).toBe(0);
  });
});

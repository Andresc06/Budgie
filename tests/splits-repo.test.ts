import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile, AppError } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createTransaction, getTransaction, listTransactions, updateTransaction, deleteTransactions } from '@/lib/db/repo/transactions';
import { monthSummary } from '@/lib/db/repo/reports';
import { createSplit, updateSplit, removeSplit, markSeen, disputeSplit, resolveSplit, listShared, getBalance, recordSettlement, listSettlements, countNewSplits } from '@/lib/db/repo/splits';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: 'password123' });
  const s = await createProfile(db, { name: 'Sister', password: 'password123' });
  const c = await createProfile(db, { name: 'Third', password: 'password123' });
  await addCategory(db, a.id, 'Expenses', 'Clothes'); await addCategory(db, a.id, 'Expenses', 'Groceries');
  await addCategory(db, s.id, 'Expenses', 'Clothes'); // she has Clothes but not Groceries
  const ck = await createTransaction(db, a.id, { date: '2026-10-22', grp: 'Expenses', sub: 'Clothes', amountCents: 8000, description: 'Calvin Klein' });
  return { db, a, s, c, ck };
};

describe('the Calvin Klein example: $80 on your card, $25 is hers', () => {
  it('your budget counts $55 and her budget gets a $25 entry, marked new', async () => {
    const { db, a, s, ck } = await setup();
    const sp = await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    expect(sp).toMatchObject({ shareCents: 2500, totalCents: 8000, status: 'new' });
    // the statement still shows the full $80, but your budget counts your part
    expect(await getTransaction(db, a.id, ck.id)).toMatchObject({ amountCents: 8000, otherShareCents: 2500 });
    expect((await monthSummary(db, a.id, '2026-10')).expenses).toBe(5500);
    // her entry
    const hers = await listTransactions(db, s.id, {});
    expect(hers).toHaveLength(1);
    expect(hers[0]).toMatchObject({ amountCents: 2500, description: 'Calvin Klein', source: 'shared', accountId: null, grp: 'Expenses', sub: 'Clothes', date: '2026-10-22' });
    expect((await monthSummary(db, s.id, '2026-10')).expenses).toBe(2500);
  });
  it('says she owes you $25, and paying it brings the balance to zero', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(2500);
    expect((await getBalance(db, s.id, a.id)).balanceCents).toBe(-2500);
    await recordSettlement(db, s.id, { otherId: a.id, direction: 'pay', amountCents: 2500, how: 'Zelle', date: '2026-10-25' });
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(0);
  });
});

describe('creating a split', () => {
  it('puts her entry in uncategorized when she has no matching category', async () => {
    const { db, a, s } = await setup();
    const t = await createTransaction(db, a.id, { date: '2026-10-05', grp: 'Expenses', sub: 'Groceries', amountCents: 1000, description: 'HEB' });
    await createSplit(db, a.id, t.id, { otherId: s.id, method: 'equal', value: '' });
    expect((await listTransactions(db, s.id, {}))[0]).toMatchObject({ grp: null, sub: '' });
  });
  it('refuses to split with yourself, with someone who does not exist, or twice', async () => {
    const { db, a, s, ck } = await setup();
    await expect(createSplit(db, a.id, ck.id, { otherId: a.id, method: 'equal', value: '' })).rejects.toThrow(/yourself/i);
    await expect(createSplit(db, a.id, ck.id, { otherId: 999, method: 'equal', value: '' })).rejects.toThrow(/profile/i);
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'equal', value: '' });
    await expect(createSplit(db, a.id, ck.id, { otherId: s.id, method: 'equal', value: '' })).rejects.toThrow(/already/i);
  });
  it('refuses to split someone else’s transaction, or one that was shared with you', async () => {
    const { db, a, s, ck } = await setup();
    await expect(createSplit(db, s.id, ck.id, { otherId: a.id, method: 'equal', value: '' })).rejects.toThrow(/not found/i);
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'equal', value: '' });
    const hers = (await listTransactions(db, s.id, {}))[0];
    await expect(createSplit(db, s.id, hers.id, { otherId: a.id, method: 'equal', value: '' })).rejects.toThrow(/shared with you/i);
  });
  it('refuses a split where their part would be zero', async () => {
    const { db, a, s, ck } = await setup();
    await expect(createSplit(db, a.id, ck.id, { otherId: s.id, method: 'percent', value: '0' })).rejects.toThrow(/zero/i);
  });
  it('keeps nothing half-done when something fails', async () => {
    const { db, a, s, ck } = await setup();
    await expect(createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '999' })).rejects.toThrow();
    expect(await listTransactions(db, s.id, {})).toHaveLength(0);
    expect((await getTransaction(db, a.id, ck.id))!.otherShareCents).toBe(0);
  });
  it('lets the whole purchase be theirs', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'all', value: '' });
    expect((await monthSummary(db, a.id, '2026-10')).expenses).toBe(0);
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(8000);
  });
});

describe('a split refund', () => {
  it('gives money back to both of you', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'equal', value: '' });
    const refund = await createTransaction(db, a.id, { date: '2026-10-30', grp: 'Expenses', sub: 'Clothes', amountCents: -2000, description: 'Calvin Klein refund' });
    await createSplit(db, a.id, refund.id, { otherId: s.id, method: 'equal', value: '' });
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(3000);
    expect((await monthSummary(db, a.id, '2026-10')).expenses).toBe(3000);
  });
});

describe('editing a split transaction', () => {
  it('changing the split updates her entry and asks her to look again', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    await markSeen(db, s.id, (await listShared(db, s.id, a.id)).paidByThem[0].id);
    await updateSplit(db, a.id, ck.id, { method: 'amount', value: '30' });
    expect((await listTransactions(db, s.id, {}))[0].amountCents).toBe(3000);
    expect((await listShared(db, a.id, s.id)).paidByMe[0]).toMatchObject({ shareCents: 3000, status: 'new' });
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(3000);
  });
  it('keeps her status when the split did not change', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    await markSeen(db, s.id, (await listShared(db, s.id, a.id)).paidByThem[0].id);
    await updateSplit(db, a.id, ck.id, { method: 'amount', value: '25' });
    expect((await listShared(db, a.id, s.id)).paidByMe[0].status).toBe('seen');
  });
  it('the payer cannot change the amount of a split purchase, but can change its description', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    await expect(updateTransaction(db, a.id, ck.id, { amountCents: 9000 })).rejects.toThrow(/remove the split/i);
    await updateTransaction(db, a.id, ck.id, { description: 'Calvin Klein outlet' });
    expect((await listTransactions(db, s.id, {}))[0].description).toBe('Calvin Klein outlet');
    expect((await listShared(db, a.id, s.id)).paidByMe[0].description).toBe('Calvin Klein outlet');
  });
  it('she can change her category and note, but not the amount, date or description', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    const hers = (await listTransactions(db, s.id, {}))[0];
    await updateTransaction(db, s.id, hers.id, { note: 'my shoes' });
    expect((await getTransaction(db, s.id, hers.id))!.note).toBe('my shoes');
    await expect(updateTransaction(db, s.id, hers.id, { amountCents: 100 })).rejects.toThrow(/dispute/i);
    await expect(updateTransaction(db, s.id, hers.id, { date: '2026-10-01' })).rejects.toThrow(/dispute/i);
    await expect(updateTransaction(db, s.id, hers.id, { description: 'mine' })).rejects.toThrow(/dispute/i);
  });
  it('she cannot delete her shared entry; deleting the payer’s transaction removes both', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    const hers = (await listTransactions(db, s.id, {}))[0];
    await expect(deleteTransactions(db, s.id, [hers.id])).rejects.toThrow(/dispute/i);
    expect(await deleteTransactions(db, a.id, [ck.id])).toBe(1);
    expect(await listTransactions(db, s.id, {})).toHaveLength(0);
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(0);
  });
  it('removing a split puts the whole amount back in your budget and removes her entry', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    await removeSplit(db, a.id, ck.id);
    expect((await monthSummary(db, a.id, '2026-10')).expenses).toBe(8000);
    expect(await listTransactions(db, s.id, {})).toHaveLength(0);
    expect(await getTransaction(db, a.id, ck.id)).toMatchObject({ otherShareCents: 0, splitId: null });
  });
});

describe('disputes', () => {
  it('a disputed item is not counted in the balance until it is resolved', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    const id = (await listShared(db, s.id, a.id)).paidByThem[0].id;
    await disputeSplit(db, s.id, id, 'I never bought that');
    const b = await getBalance(db, a.id, s.id);
    expect(b).toMatchObject({ balanceCents: 0, disputedCents: 2500 });
    expect((await listShared(db, a.id, s.id)).paidByMe[0]).toMatchObject({ status: 'disputed', note: 'I never bought that' });
    await resolveSplit(db, a.id, id);
    expect(await getBalance(db, a.id, s.id)).toMatchObject({ balanceCents: 2500, disputedCents: 0 });
  });
  it('only the other person can look-right or dispute, and only the payer can resolve', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    const id = (await listShared(db, a.id, s.id)).paidByMe[0].id;
    await expect(markSeen(db, a.id, id)).rejects.toThrow(/not found/i);
    await expect(disputeSplit(db, a.id, id, 'x')).rejects.toThrow(/not found/i);
    await expect(resolveSplit(db, s.id, id)).rejects.toThrow(/not found/i);
  });
  it('counts new splits waiting for you', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'equal', value: '' });
    expect(await countNewSplits(db, s.id)).toBe(1);
    expect(await countNewSplits(db, a.id)).toBe(0);
    await markSeen(db, s.id, (await listShared(db, s.id, a.id)).paidByThem[0].id);
    expect(await countNewSplits(db, s.id)).toBe(0);
  });
});

describe('the balance in both directions, with payments', () => {
  it('subtracts what each of you paid for the other, and handles partial payments and overpaying', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });                // she owes 25
    const heb = await createTransaction(db, s.id, { date: '2026-10-20', grp: null, sub: '', amountCents: 6000, description: 'HEB' });
    await createSplit(db, s.id, heb.id, { otherId: a.id, method: 'equal', value: '' });                  // he owes 30
    expect(await getBalance(db, a.id, s.id)).toMatchObject({ balanceCents: -500, paidForThemCents: 2500, paidForMeCents: 3000 });
    await recordSettlement(db, a.id, { otherId: s.id, direction: 'pay', amountCents: 200, how: 'Cash', date: '2026-10-26' });
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(-300);
    await recordSettlement(db, a.id, { otherId: s.id, direction: 'pay', amountCents: 1000, how: 'Cash', date: '2026-10-27' });
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(700); // overpaid, so now she owes him
    expect((await getBalance(db, s.id, a.id)).balanceCents).toBe(-700);
  });
  it('a settlement can be recorded by the person who received the money', async () => {
    const { db, a, s, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    await recordSettlement(db, a.id, { otherId: s.id, direction: 'receive', amountCents: 2500, how: 'Zelle', date: '2026-10-25' });
    expect((await getBalance(db, a.id, s.id)).balanceCents).toBe(0);
    expect((await listSettlements(db, a.id, s.id))[0]).toMatchObject({ fromName: 'Sister', toName: 'Andres', amountCents: 2500, how: 'Zelle' });
  });
  it('refuses a zero or negative payment, paying yourself, or a made-up person', async () => {
    const { db, a, s } = await setup();
    await expect(recordSettlement(db, a.id, { otherId: s.id, direction: 'pay', amountCents: 0, how: 'Cash', date: '2026-10-25' })).rejects.toThrow(/amount/i);
    await expect(recordSettlement(db, a.id, { otherId: a.id, direction: 'pay', amountCents: 100, how: 'Cash', date: '2026-10-25' })).rejects.toThrow(/yourself/i);
    await expect(recordSettlement(db, a.id, { otherId: 999, direction: 'pay', amountCents: 100, how: 'Cash', date: '2026-10-25' })).rejects.toThrow(/profile/i);
    await expect(recordSettlement(db, a.id, { otherId: s.id, direction: 'pay', amountCents: 100, how: 'Cash', date: 'nope' })).rejects.toThrow(/date/i);
  });
  it('keeps balances between different pairs separate', async () => {
    const { db, a, s, c, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    expect((await getBalance(db, a.id, c.id)).balanceCents).toBe(0);
    expect((await getBalance(db, s.id, c.id)).balanceCents).toBe(0);
  });
});

describe('privacy', () => {
  it('a third profile sees nothing of a split between two others', async () => {
    const { db, a, s, c, ck } = await setup();
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    expect(await listShared(db, c.id, a.id)).toEqual({ paidByMe: [], paidByThem: [] });
    expect(await listTransactions(db, c.id, {})).toHaveLength(0);
    expect(await countNewSplits(db, c.id)).toBe(0);
  });
  it('the shared list shows only the details of shared items, not the payer’s other transactions', async () => {
    const { db, a, s, ck } = await setup();
    await createTransaction(db, a.id, { date: '2026-10-23', grp: 'Expenses', sub: 'Groceries', amountCents: 1234, description: 'Private purchase' });
    await createSplit(db, a.id, ck.id, { otherId: s.id, method: 'amount', value: '25' });
    const seen = JSON.stringify(await listShared(db, s.id, a.id));
    expect(seen).toContain('Calvin Klein');
    expect(seen).not.toContain('Private purchase');
  });
});

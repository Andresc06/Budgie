import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile, AppError } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createAccount } from '@/lib/db/repo/accounts';
import { createTransaction, listTransactions, getTransaction, updateTransaction, setCategoryFor, deleteTransactions, countUncategorized } from '@/lib/db/repo/transactions';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: 'password123' });
  const b = await createProfile(db, { name: 'Sister', password: 'password123' });
  for (const p of [a, b]) {
    await addCategory(db, p.id, 'Expenses', 'Groceries');
    await addCategory(db, p.id, 'Expenses', 'Gas');
    await addCategory(db, p.id, 'Income', 'Paycheck');
  }
  return { db, a, b };
};
const tx = async (db: ReturnType<typeof openDb>, profileId: number, over: Partial<Parameters<typeof createTransaction>[2]> = {}) =>
  await createTransaction(db, profileId, { date: '2026-10-05', grp: 'Expenses', sub: 'Groceries', amountCents: 1000, description: 'HEB', ...over });

describe('creating and reading transactions', () => {
  it('creates a manual transaction', async () => {
    const { db, a } = await setup();
    const t = await tx(db, a.id);
    expect(await getTransaction(db, a.id, t.id)).toMatchObject({ date: '2026-10-05', grp: 'Expenses', sub: 'Groceries', amountCents: 1000, description: 'HEB', source: 'manual' });
  });
  it('refuses a bad date, a missing amount, and a subcategory that is not in the list', async () => {
    const { db, a } = await setup();
    await expect(tx(db, a.id, { date: '10/05/2026' })).rejects.toThrow(/date/i);
    await expect(tx(db, a.id, { amountCents: Number.NaN })).rejects.toThrow(/amount/i);
    await expect(tx(db, a.id, { sub: 'Nope' })).rejects.toThrow(/subcategory/i);
  });
  it('allows no category at all (to sort out later)', async () => {
    const { db, a } = await setup();
    expect((await tx(db, a.id, { grp: null, sub: '' })).grp).toBeNull();
    expect(await countUncategorized(db, a.id)).toBe(1);
  });
  it('lists newest first, with the account name', async () => {
    const { db, a } = await setup();
    const acc = await createAccount(db, a.id, { name: 'Amex', type: 'credit' });
    await tx(db, a.id, { date: '2026-10-01', description: 'old' });
    await tx(db, a.id, { date: '2026-10-09', description: 'new', accountId: acc.id });
    const rows = await listTransactions(db, a.id, {});
    expect(rows.map((r) => r.description)).toEqual(['new', 'old']);
    expect(rows[0].accountName).toBe('Amex');
  });
});

describe('filtering', () => {
  it('filters by month, text, category and uncategorized', async () => {
    const { db, a } = await setup();
    await tx(db, a.id, { date: '2026-10-05', description: 'HEB' });
    await tx(db, a.id, { date: '2026-11-02', description: 'Shell', sub: 'Gas' });
    await tx(db, a.id, { date: '2026-10-07', description: 'WGU', grp: null, sub: '' });
    expect((await listTransactions(db, a.id, { month: '2026-10' })).map((r) => r.description).sort()).toEqual(['HEB', 'WGU']);
    expect(await listTransactions(db, a.id, { q: 'shell' })).toHaveLength(1);
    expect(await listTransactions(db, a.id, { grp: 'Expenses', sub: 'Gas' })).toHaveLength(1);
    expect((await listTransactions(db, a.id, { uncategorized: true })).map((r) => r.description)).toEqual(['WGU']);
  });
  it('does not treat % or _ in a search as wildcards', async () => {
    const { db, a } = await setup();
    await tx(db, a.id, { description: '100% juice' });
    await tx(db, a.id, { description: 'plain' });
    expect(await listTransactions(db, a.id, { q: '%' })).toHaveLength(1);
  });
});

describe('editing', () => {
  it('updates fields of one transaction', async () => {
    const { db, a } = await setup();
    const t = await tx(db, a.id);
    await updateTransaction(db, a.id, t.id, { sub: 'Gas', note: 'road trip', description: 'Shell' });
    expect(await getTransaction(db, a.id, t.id)).toMatchObject({ sub: 'Gas', note: 'road trip', description: 'Shell' });
  });
  it('clears the "needs a look" flag once you set a category', async () => {
    const { db, a } = await setup();
    const t = await tx(db, a.id, { grp: null, sub: '', flag: 'Needs a category' });
    await updateTransaction(db, a.id, t.id, { grp: 'Expenses', sub: 'Gas' });
    expect((await getTransaction(db, a.id, t.id))!.flag).toBeNull();
  });
  it('refuses a subcategory from another group', async () => {
    const { db, a } = await setup();
    const t = await tx(db, a.id);
    await expect(updateTransaction(db, a.id, t.id, { grp: 'Income', sub: 'Gas' })).rejects.toThrow(AppError);
  });
  it('sets one category on many rows at once', async () => {
    const { db, a } = await setup();
    const ids = [(await tx(db, a.id, { grp: null, sub: '' })).id, (await tx(db, a.id, { grp: null, sub: '' })).id];
    expect(await setCategoryFor(db, a.id, ids, 'Expenses', 'Gas')).toBe(2);
    expect(await countUncategorized(db, a.id)).toBe(0);
  });
});

describe('deleting', () => {
  it('deletes the chosen rows', async () => {
    const { db, a } = await setup();
    const t = await tx(db, a.id);
    expect(await deleteTransactions(db, a.id, [t.id])).toBe(1);
    expect(await listTransactions(db, a.id, {})).toHaveLength(0);
  });
});

describe('profiles cannot see or change each other’s transactions', () => {
  it('lists, reads, edits, categorizes and deletes only your own', async () => {
    const { db, a, b } = await setup();
    const mine = await tx(db, a.id, { description: 'mine' });
    const hers = await tx(db, b.id, { description: 'hers' });
    expect((await listTransactions(db, a.id, {})).map((r) => r.description)).toEqual(['mine']);
    expect(await getTransaction(db, a.id, hers.id)).toBeUndefined();
    await expect(updateTransaction(db, a.id, hers.id, { note: 'hacked' })).rejects.toThrow(/not found/i);
    expect(await setCategoryFor(db, a.id, [hers.id, mine.id], 'Expenses', 'Gas')).toBe(1);
    expect(await deleteTransactions(db, a.id, [hers.id])).toBe(0);
    expect(await getTransaction(db, b.id, hers.id)).toMatchObject({ description: 'hers', sub: 'Groceries', note: '' });
  });
  it('refuses to link an account that belongs to someone else', async () => {
    const { db, a, b } = await setup();
    const theirs = await createAccount(db, b.id, { name: 'Hers', type: 'credit' });
    await expect(tx(db, a.id, { accountId: theirs.id })).rejects.toThrow(/account/i);
  });
});

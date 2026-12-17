import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile, AppError } from '@/lib/db/repo/profiles';
import { addCategory, listCategories, renameCategory, deleteCategory, categoryUsage } from '@/lib/db/repo/setup';
import { setBudget } from '@/lib/db/repo/budgets';
import { createTransaction, listTransactions } from '@/lib/db/repo/transactions';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: 'password123' });
  const b = await createProfile(db, { name: 'Sister', password: 'password123' });
  for (const p of [a, b]) { await addCategory(db, p.id, 'Expenses', 'Gas'); await addCategory(db, p.id, 'Expenses', 'Groceries'); }
  return { db, a, b };
};
const spend = async (db: ReturnType<typeof openDb>, profileId: number, sub: string) =>
  await createTransaction(db, profileId, { date: '2026-10-01', grp: 'Expenses', sub, amountCents: 100, description: sub });

describe('renaming a subcategory', () => {
  it('renames it everywhere it is used, for this profile only', async () => {
    const { db, a, b } = await setup();
    await spend(db, a.id, 'Gas'); await spend(db, b.id, 'Gas');
    await setBudget(db, a.id, '2026-10', 'Expenses', 'Gas', 16000);
    await renameCategory(db, a.id, 'Expenses', 'Gas', 'Fuel');
    expect((await listCategories(db, a.id)).Expenses).toEqual(['Fuel', 'Groceries']);
    expect((await listTransactions(db, a.id, {}))[0].sub).toBe('Fuel');
    expect(await db.prepare('SELECT sub FROM budgets WHERE profile_id = ?').get(a.id)).toEqual({ sub: 'Fuel' });
    expect((await listCategories(db, b.id)).Expenses).toEqual(['Gas', 'Groceries']);
    expect((await listTransactions(db, b.id, {}))[0].sub).toBe('Gas');
  });
  it('refuses a name that already exists in the group, or an empty name', async () => {
    const { db, a } = await setup();
    await expect(renameCategory(db, a.id, 'Expenses', 'Gas', 'Groceries')).rejects.toThrow(AppError);
    await expect(renameCategory(db, a.id, 'Expenses', 'Gas', '  ')).rejects.toThrow(/name/i);
  });
  it('says so when the subcategory does not exist', async () => {
    const { db, a } = await setup();
    await expect(renameCategory(db, a.id, 'Expenses', 'Nope', 'Fuel')).rejects.toThrow(/not found/i);
  });
});

describe('deleting a subcategory', () => {
  it('removes one that nothing uses, along with its planned amounts', async () => {
    const { db, a } = await setup();
    await setBudget(db, a.id, '2026-10', 'Expenses', 'Gas', 16000);
    await deleteCategory(db, a.id, 'Expenses', 'Gas');
    expect((await listCategories(db, a.id)).Expenses).toEqual(['Groceries']);
    expect(await db.prepare('SELECT COUNT(*) AS n FROM budgets WHERE profile_id = ?').get(a.id)).toEqual({ n: 0 });
  });
  it('refuses to delete one that transactions use, and says how many', async () => {
    const { db, a } = await setup();
    await spend(db, a.id, 'Gas'); await spend(db, a.id, 'Gas');
    await expect(deleteCategory(db, a.id, 'Expenses', 'Gas')).rejects.toThrow(/2 transactions/);
    expect((await listCategories(db, a.id)).Expenses).toContain('Gas');
  });
  it('does not count another profile’s transactions as use', async () => {
    const { db, a, b } = await setup();
    await spend(db, b.id, 'Gas');
    await expect(deleteCategory(db, a.id, 'Expenses', 'Gas')).resolves.not.toThrow();
  });
});

describe('category usage', () => {
  it('counts transactions per subcategory', async () => {
    const { db, a } = await setup();
    await spend(db, a.id, 'Gas'); await spend(db, a.id, 'Gas'); await spend(db, a.id, 'Groceries');
    const u = await categoryUsage(db, a.id);
    expect(u.get('Expenses|Gas')).toBe(2);
    expect(u.get('Expenses|Groceries')).toBe(1);
  });
});

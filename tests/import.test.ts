import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { listCategories } from '@/lib/db/repo/setup';
import { assignFingerprints } from '@/lib/xlsx/fingerprint';
import { importBudget } from '@/lib/xlsx/import';
import { parseWorkbook } from '@/lib/xlsx/parse';
import { makeWorkbook } from './fixtures/workbook';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Alex', password: 'password123' });
  const b = await createProfile(db, { name: 'Sister', password: 'password123' });
  return { db, a, b, parsed: parseWorkbook(makeWorkbook()) };
};
const count = async (db: ReturnType<typeof openDb>, table: string, profileId: number) =>
  (await db.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE profile_id = ?`).get(profileId) as { n: number }).n;

describe('fingerprints', () => {
  const row = { date: '2026-01-03', grp: 'Expenses', sub: 'Groceries', amountCents: 4817, description: "Trader Joe's", account: null };
  it('gives identical purchases different fingerprints, in order', () => {
    const [x, y] = assignFingerprints([row, row]);
    expect(x).not.toBe(y);
  });
  it('is stable: the same rows always give the same fingerprints', () => {
    expect(assignFingerprints([row, row])).toEqual(assignFingerprints([row, row]));
  });
  it('ignores capital letters in the description', () => {
    expect(assignFingerprints([row])[0]).toBe(assignFingerprints([{ ...row, description: "TRADER JOE'S" }])[0]);
  });
  it('changes when the amount changes', () => {
    expect(assignFingerprints([row])[0]).not.toBe(assignFingerprints([{ ...row, amountCents: 4818 }])[0]);
  });
});

describe('importing a Budget workbook', () => {
  it('brings in categories, accounts, bills, goals, debts, planned amounts and transactions', async () => {
    const { db, a, parsed } = await setup();
    const r = await importBudget(db, a.id, parsed);
    expect(r.transactionsAdded).toBe(10);
    expect(await count(db, 'transactions', a.id)).toBe(10);
    expect(await count(db, 'accounts', a.id)).toBe(8);
    expect(await count(db, 'bills', a.id)).toBe(3);
    expect(await count(db, 'goals', a.id)).toBe(2);
    expect(await count(db, 'debts', a.id)).toBe(1);
    expect(await count(db, 'budgets', a.id)).toBe(5);
    expect((await listCategories(db, a.id)).Savings).toEqual(['Emergency', 'Ahorros ']);
  });
  it('adds a subcategory it finds in a transaction but not in the list', async () => {
    const { db, a, parsed } = await setup();
    const r = await importBudget(db, a.id, parsed);
    expect((await listCategories(db, a.id)).Expenses).toContain('Mystery');
    expect(r.categoriesAdded).toBeGreaterThan(0);
  });
  it('links a transaction to its account and leaves it empty when the sheet had none', async () => {
    const { db, a, parsed } = await setup();
    await importBudget(db, a.id, parsed);
    const rows = await db.prepare('SELECT t.description, ac.name AS account FROM transactions t LEFT JOIN accounts ac ON ac.id = t.account_id WHERE t.profile_id = ? ORDER BY t.id').all(a.id) as { description: string; account: string | null }[];
    expect(rows.find((x) => x.description === 'Paycheck')!.account).toBeNull();
    expect(rows.filter((x) => x.account === 'Chase Credito')).toHaveLength(2);
  });
  it('marks rows that need attention and counts uncategorized ones', async () => {
    const { db, a, parsed } = await setup();
    const r = await importBudget(db, a.id, parsed);
    expect(r.uncategorized).toBe(2);
    const flags = await db.prepare('SELECT description, flag FROM transactions WHERE profile_id = ? AND flag IS NOT NULL').all(a.id) as { description: string; flag: string }[];
    expect(flags.map((f) => f.description).sort()).toEqual(['', 'Refund', 'TXU', 'WGU', 'cava'].sort()); // uncategorized and unknown-subcategory rows are flagged too (README)
  });
  it('adds nothing when the same file is imported again', async () => {
    const { db, a, parsed } = await setup();
    await importBudget(db, a.id, parsed);
    const again = await importBudget(db, a.id, parsed);
    expect(again.transactionsAdded).toBe(0);
    expect(again.transactionsSkipped).toBe(10);
    expect(await count(db, 'transactions', a.id)).toBe(10);
    expect(await count(db, 'bills', a.id)).toBe(3);
  });
  it('keeps the changes you made in the app when the file is imported again', async () => {
    const { db, a, parsed } = await setup();
    await importBudget(db, a.id, parsed);
    await db.prepare("UPDATE transactions SET grp = 'Expenses', sub = 'Gas', flag = NULL WHERE profile_id = ? AND description = 'WGU'").run(a.id);
    const again = await importBudget(db, a.id, parsed);
    expect(again.transactionsAdded).toBe(0);
    expect(await db.prepare("SELECT grp, sub FROM transactions WHERE profile_id = ? AND description = 'WGU'").get(a.id)).toEqual({ grp: 'Expenses', sub: 'Gas' });
  });
  it('imports into one profile only, and the same file can go into another profile too', async () => {
    const { db, a, b, parsed } = await setup();
    await importBudget(db, a.id, parsed);
    expect(await count(db, 'transactions', b.id)).toBe(0);
    await importBudget(db, b.id, parsed);
    expect(await count(db, 'transactions', b.id)).toBe(10);
    expect(await count(db, 'transactions', a.id)).toBe(10);
  });
  it('is all or nothing: a failure part-way leaves the profile untouched', async () => {
    const { db, a, parsed } = await setup();
    const broken = { ...parsed, transactions: [...parsed.transactions, { ...parsed.transactions[0], amountCents: Number.NaN }] };
    await expect(importBudget(db, a.id, broken)).rejects.toThrow();
    expect(await count(db, 'transactions', a.id)).toBe(0);
    expect(await count(db, 'categories', a.id)).toBe(0);
  });
  it('passes the parser notes on in the report', async () => {
    const { db, a, parsed } = await setup();
    const r = await importBudget(db, a.id, parsed);
    expect(r.notes.join('\n')).toMatch(/JAN row 74/);
  });
});

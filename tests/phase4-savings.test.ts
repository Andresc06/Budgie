import { setCountUnspentAsSaved } from '@/lib/db/repo/profiles';
import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createAccount, archiveAccount } from '@/lib/db/repo/accounts';
import { createTransaction } from '@/lib/db/repo/transactions';
import { setBalance, netWorthAt, netWorthSeries } from '@/lib/db/repo/balances';
import { createGoal, updateGoal, deleteGoal, listGoals, goalProgress } from '@/lib/db/repo/goals';
import { yearSavings, averageMonthlySpent } from '@/lib/db/repo/reports';
import { createSplit } from '@/lib/db/repo/splits';
import { saveStatement, addStatementToLedger, getStatement } from '@/lib/db/repo/statements';
import { processStatement } from '@/lib/import/process';
import { listCategories } from '@/lib/db/repo/setup';
import type { Extraction } from '@/lib/import/types';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: 'password123' });
  const b = await createProfile(db, { name: 'Sister', password: 'password123' });
  for (const p of [a, b]) for (const [g, s] of [['Income', 'Paycheck'], ['Expenses', 'Groceries'], ['Bills', 'Rent']] as const) await addCategory(db, p.id, g, s);
  return { db, a, b };
};

describe('account balances and net worth', () => {
  it('adds up what you own and subtracts what you owe on cards, using the latest balance at each date', async () => {
    const { db, a } = await setup();
    const sav = await createAccount(db, a.id, { name: 'Savings', type: 'savings' });
    const chk = await createAccount(db, a.id, { name: 'Checking', type: 'checking' });
    const card = await createAccount(db, a.id, { name: 'Amex', type: 'credit' });
    await setBalance(db, a.id, sav.id, '2026-01-15', 100000);
    await setBalance(db, a.id, chk.id, '2026-02-10', 50000);
    await setBalance(db, a.id, card.id, '2026-02-20', 20000);
    await setBalance(db, a.id, chk.id, '2026-03-05', 80000);
    expect(await netWorthAt(db, a.id, '2026-01-31')).toMatchObject({ assetsCents: 100000, liabilitiesCents: 0, netCents: 100000 });
    expect(await netWorthAt(db, a.id, '2026-02-28')).toMatchObject({ assetsCents: 150000, liabilitiesCents: 20000, netCents: 130000 });
    expect(await netWorthAt(db, a.id, '2026-03-31')).toMatchObject({ assetsCents: 180000, netCents: 160000 });
    expect(await netWorthAt(db, a.id, '2025-12-31')).toMatchObject({ netCents: 0, items: [] });
  });
  it('records a new balance for the same day by replacing the old one', async () => {
    const { db, a } = await setup();
    const sav = await createAccount(db, a.id, { name: 'Savings', type: 'savings' });
    await setBalance(db, a.id, sav.id, '2026-01-15', 100000);
    await setBalance(db, a.id, sav.id, '2026-01-15', 90000);
    expect((await netWorthAt(db, a.id, '2026-01-31')).netCents).toBe(90000);
  });
  it('lists the accounts that have no balance yet, and leaves out archived ones', async () => {
    const { db, a } = await setup();
    const sav = await createAccount(db, a.id, { name: 'Savings', type: 'savings' });
    await createAccount(db, a.id, { name: 'Cash', type: 'cash' });
    const old = await createAccount(db, a.id, { name: 'Old', type: 'checking' });
    await setBalance(db, a.id, sav.id, '2026-01-15', 1000);
    await setBalance(db, a.id, old.id, '2026-01-15', 5000);
    await archiveAccount(db, a.id, old.id);
    const w = await netWorthAt(db, a.id, '2026-01-31');
    expect(w.netCents).toBe(1000);
    expect(w.missing).toEqual(['Cash']);
  });
  it('gives a monthly line that is empty before the first balance and carries values forward', async () => {
    const { db, a } = await setup();
    const sav = await createAccount(db, a.id, { name: 'Savings', type: 'savings' });
    await setBalance(db, a.id, sav.id, '2026-02-10', 100000);
    expect(await netWorthSeries(db, a.id, '2026-04', 4)).toEqual([
      { month: '2026-01', netCents: null }, { month: '2026-02', netCents: 100000 }, { month: '2026-03', netCents: 100000 }, { month: '2026-04', netCents: 100000 },
    ]);
  });
  it('refuses another profile’s account, a bad date, and a non-number', async () => {
    const { db, a, b } = await setup();
    const hers = await createAccount(db, b.id, { name: 'Hers', type: 'savings' });
    const mine = await createAccount(db, a.id, { name: 'Mine', type: 'savings' });
    await expect(setBalance(db, a.id, hers.id, '2026-01-15', 100)).rejects.toThrow(/account/i);
    await expect(setBalance(db, a.id, mine.id, '01/15/2026', 100)).rejects.toThrow(/date/i);
    await expect(setBalance(db, a.id, mine.id, '2026-01-15', Number.NaN)).rejects.toThrow(/amount/i);
  });
  it('never mixes in another profile', async () => {
    const { db, a, b } = await setup();
    const hers = await createAccount(db, b.id, { name: 'Hers', type: 'savings' });
    await setBalance(db, b.id, hers.id, '2026-01-15', 999999);
    expect((await netWorthAt(db, a.id, '2026-12-31')).netCents).toBe(0);
  });
  it('records the closing balance of a statement when you add it', async () => {
    const { db, a } = await setup();
    const chase = await createAccount(db, a.id, { name: 'Chase Credito', type: 'credit', bank: 'Chase', importPdfs: true });
    const x: Extraction = { bank: 'Chase', account_last4: null, statement_period: { start: '2026-08-15', end: '2026-09-14' },
      statement_totals: { purchases: null, payments_credits: null, fees: null, interest: null },
      balance: { new_balance: 642.18, minimum_payment_due: 35, payment_due_date: '2026-10-04', credit_limit: 3000 },
      transactions: [{ date: '2026-09-02', raw_description: 'SHELL', description: 'Shell', amount: 38.1, kind: 'purchase', category: 'Expenses', subcategory: 'Groceries', confident: true }] };
    const result = processStatement(x, { categories: await listCategories(db, a.id), rules: [], accounts: [{ ...chase }], knownFingerprints: new Set(), ledgerDateAmounts: new Map() });
    const id = await saveStatement(db, a.id, { fileName: 's.pdf', extraction: x, result });
    await addStatementToLedger(db, a.id, id, (await getStatement(db, a.id, id))!.rows.map((r) => ({ id: r.id, include: true, grp: r.grp, sub: r.sub })));
    expect(await netWorthAt(db, a.id, '2026-09-30')).toMatchObject({ liabilitiesCents: 64218, netCents: -64218 });
  });
});

describe('savings goals', () => {
  const today = '2026-11-21';
  const deposit = async (db: ReturnType<typeof openDb>, p: number, date: string, sub: string, cents: number) =>
    await createTransaction(db, p, { date, grp: 'Savings', sub, amountCents: cents, description: 'transfer' });

  it('creates a goal and makes sure there is a Savings category for it', async () => {
    const { db, a } = await setup();
    await createGoal(db, a.id, { name: 'Emergency', targetCents: 1000000, startingCents: 695736, monthlyCents: 30000 });
    expect(await listGoals(db, a.id)).toEqual([expect.objectContaining({ name: 'Emergency', targetCents: 1000000, startingCents: 695736, monthlyCents: 30000 })]);
    expect((await listCategories(db, a.id)).Savings).toContain('Emergency');
  });
  it('asks for a name, refuses a duplicate, and keeps a trailing space exactly', async () => {
    const { db, a } = await setup();
    await expect(createGoal(db, a.id, { name: '  ' })).rejects.toThrow(/name/i);
    await createGoal(db, a.id, { name: 'Ahorros ' });
    await expect(createGoal(db, a.id, { name: 'Ahorros ' })).rejects.toThrow(/already/i);
    expect((await listGoals(db, a.id))[0].name).toBe('Ahorros ');
  });
  it('shows what is saved: the starting amount plus your Savings deposits for that goal', async () => {
    const { db, a } = await setup();
    await createGoal(db, a.id, { name: 'Emergency', targetCents: 1000000, startingCents: 500000, monthlyCents: 30000 });
    await createGoal(db, a.id, { name: 'Trip', targetCents: 200000 });
    await deposit(db, a.id, '2026-09-01', 'Emergency', 30000);
    await deposit(db, a.id, '2026-10-01', 'Emergency', 28000);
    await deposit(db, a.id, '2026-10-02', 'Trip', 5000);
    const g = await goalProgress(db, a.id, today);
    expect(g.find((x) => x.name === 'Emergency')).toMatchObject({ savedCents: 558000, pct: 56 });
    expect(g.find((x) => x.name === 'Trip')).toMatchObject({ savedCents: 5000, pct: 3 });
  });
  it('counts only your part of a deposit that was split', async () => {
    const { db, a, b } = await setup();
    await createGoal(db, a.id, { name: 'Trip', targetCents: 200000 });
    const t = await deposit(db, a.id, '2026-10-02', 'Trip', 10000);
    await createSplit(db, a.id, t.id, { otherId: b.id, method: 'equal' });
    expect((await goalProgress(db, a.id, today))[0].savedCents).toBe(5000);
  });
  it('averages your deposits over the 3 months before this one, and projects the finish month', async () => {
    const { db, a } = await setup();
    await createGoal(db, a.id, { name: 'Emergency', targetCents: 100000, startingCents: 10000, monthlyCents: 50000 });
    await deposit(db, a.id, '2026-08-05', 'Emergency', 9000);
    await deposit(db, a.id, '2026-09-05', 'Emergency', 9000);
    await deposit(db, a.id, '2026-10-05', 'Emergency', 9000);
    await deposit(db, a.id, '2026-11-05', 'Emergency', 1000); // this month does not count toward the average
    await deposit(db, a.id, '2026-05-05', 'Emergency', 9000); // neither does an older one
    const g = (await goalProgress(db, a.id, today))[0];
    expect(g.avgMonthlyCents).toBe(9000);
    expect(g.savedCents).toBe(10000 + 9000 * 4 + 1000);
    expect(g.projection).toMatchObject({ status: 'on-track', paceCents: 9000, etaMonth: '2027-05' });
  });
  it('warns when you planned to save but nothing went in for 2 or more months', async () => {
    const { db, a } = await setup();
    await createGoal(db, a.id, { name: 'Sinking Fund 2', targetCents: 150000, monthlyCents: 10000 });
    await createGoal(db, a.id, { name: 'Emergency', targetCents: 1000000, monthlyCents: 30000 });
    await createGoal(db, a.id, { name: 'No plan', targetCents: 1000 });
    await deposit(db, a.id, '2026-09-01', 'Sinking Fund 2', 10000);
    await deposit(db, a.id, '2026-10-01', 'Emergency', 30000);
    const g = await goalProgress(db, a.id, today);
    expect(g.find((x) => x.name === 'Sinking Fund 2')).toMatchObject({ stalled: true, monthsSinceDeposit: 2 });
    expect(g.find((x) => x.name === 'Emergency')).toMatchObject({ stalled: false, monthsSinceDeposit: 1 });
    expect(g.find((x) => x.name === 'No plan')!.stalled).toBe(false);
  });
  it('does not warn about a goal that has never had a deposit; it just shows when it would finish', async () => {
    const { db, a } = await setup();
    await createGoal(db, a.id, { name: 'New goal', targetCents: 100000, monthlyCents: 10000 });
    expect((await goalProgress(db, a.id, today))[0]).toMatchObject({ stalled: false, monthsSinceDeposit: null, projection: { status: 'on-track', usedPlan: true } });
  });
  it('edits, renames (so deposits stay with it) and deletes a goal', async () => {
    const { db, a } = await setup();
    const g = await createGoal(db, a.id, { name: 'Trip', targetCents: 200000 });
    await deposit(db, a.id, '2026-10-02', 'Trip', 5000);
    await updateGoal(db, a.id, g.id, { name: 'Japan trip', targetCents: 300000, monthlyCents: 20000 });
    expect((await goalProgress(db, a.id, today))[0]).toMatchObject({ name: 'Japan trip', targetCents: 300000, savedCents: 5000 });
    await deleteGoal(db, a.id, g.id);
    expect(await listGoals(db, a.id)).toHaveLength(0);
  });
  it('keeps goals private to each profile', async () => {
    const { db, a, b } = await setup();
    const g = await createGoal(db, a.id, { name: 'Trip' });
    expect(await listGoals(db, b.id)).toHaveLength(0);
    await expect(updateGoal(db, b.id, g.id, { name: 'x' })).rejects.toThrow(/not found/i);
    await expect(deleteGoal(db, b.id, g.id)).rejects.toThrow(/not found/i);
  });
});

describe('savings through the year', () => {
  it('works out saved, income and the savings rate for each month and for the whole year', async () => {
    const { db, a } = await setup();
    await createGoal(db, a.id, { name: 'Emergency' });
    const add = async (date: string, grp: 'Income' | 'Savings' | 'Expenses', sub: string, cents: number) => await createTransaction(db, a.id, { date, grp, sub, amountCents: cents, description: 'x' });
    await add('2026-01-05', 'Income', 'Paycheck', 200000); await add('2026-01-06', 'Savings', 'Emergency', 30000);
    await add('2026-02-05', 'Income', 'Paycheck', 200000); await add('2026-02-06', 'Savings', 'Emergency', 20000);
    await add('2026-03-05', 'Expenses', 'Groceries', 5000);
    await add('2025-12-05', 'Income', 'Paycheck', 999999);
    await setCountUnspentAsSaved(db, a.id, false); // recorded savings only
    const y = await yearSavings(db, a.id, 2026);
    expect(y.months).toHaveLength(12);
    expect(y.months[0]).toMatchObject({ month: '2026-01', incomeCents: 200000, savedCents: 30000, ratePct: 15 });
    expect(y.months[1]).toMatchObject({ ratePct: 10 });
    expect(y.months[2]).toMatchObject({ incomeCents: 0, ratePct: null });
    expect(y).toMatchObject({ incomeCents: 400000, savedCents: 50000, ratePct: 13 });
  });
  it('with the default switch, each month also counts what you did not spend', async () => {
    const { db, a } = await setup();
    await createGoal(db, a.id, { name: 'Emergency' });
    const add = async (date: string, grp: 'Income' | 'Savings' | 'Expenses', sub: string, cents: number) => await createTransaction(db, a.id, { date, grp, sub, amountCents: cents, description: 'x' });
    await add('2026-01-05', 'Income', 'Paycheck', 200000); await add('2026-01-06', 'Savings', 'Emergency', 30000); await add('2026-01-07', 'Expenses', 'Groceries', 50000);
    await add('2026-02-05', 'Income', 'Paycheck', 100000); await add('2026-02-06', 'Expenses', 'Groceries', 150000); // overspent
    const y = await yearSavings(db, a.id, 2026);
    expect(y.months[0]).toMatchObject({ savedCents: 30000 + 120000, ratePct: 75 });
    expect(y.months[1]).toMatchObject({ savedCents: 0, ratePct: 0 });
    expect(y.savedCents).toBe(150000);
  });
  it('averages your monthly spending over the months before this one (for "covers X months")', async () => {
    const { db, a } = await setup();
    const add = async (date: string, cents: number) => await createTransaction(db, a.id, { date, grp: 'Expenses', sub: 'Groceries', amountCents: cents, description: 'x' });
    await add('2026-08-10', 100000); await add('2026-09-10', 200000); await add('2026-10-10', 300000); await add('2026-11-10', 999999); await add('2026-05-10', 999999);
    expect(await averageMonthlySpent(db, a.id, '2026-11', 3)).toBe(200000);
    expect(await averageMonthlySpent(db, a.id, '2025-01', 3)).toBe(0);
  });
});

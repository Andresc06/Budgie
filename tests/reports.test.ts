import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createTransaction } from '@/lib/db/repo/transactions';
import { setBudget, plannedFor } from '@/lib/db/repo/budgets';
import { monthSummary, spentThroughDay, monthsWithData, merchantHistory } from '@/lib/db/repo/reports';
import { setCountUnspentAsSaved } from '@/lib/db/repo/profiles';
import type { Group } from '@/lib/constants';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: 'password123' });
  const b = await createProfile(db, { name: 'Sister', password: 'password123' });
  for (const p of [a, b]) {
    for (const [g, s] of [['Income', 'Paycheck'], ['Expenses', 'Groceries'], ['Expenses', 'Gas'], ['Bills', 'Rent'], ['Savings', 'Emergency'], ['Investments', 'Stocks'], ['Debts', 'Car loan']] as const) await addCategory(db, p.id, g, s);
  }
  const add = async (profileId: number, date: string, grp: Group | null, sub: string, cents: number) =>
    await createTransaction(db, profileId, { date, grp, sub, amountCents: cents, description: `${sub} ${date}` });
  return { db, a, b, add };
};

describe('monthSummary', () => {
  it('adds up each group and works out spent, saved and what is left over', async () => {
    const { db, a, add } = await setup();
    await add(a.id, '2026-10-01', 'Income', 'Paycheck', 300000);
    await add(a.id, '2026-10-02', 'Expenses', 'Groceries', 20000);
    await add(a.id, '2026-10-03', 'Bills', 'Rent', 100000);
    await add(a.id, '2026-10-04', 'Savings', 'Emergency', 30000);
    await add(a.id, '2026-10-05', 'Investments', 'Stocks', 10000);
    await add(a.id, '2026-10-06', 'Debts', 'Car loan', 15000);
    await setCountUnspentAsSaved(db, a.id, false); // recorded savings only
    const s = await monthSummary(db, a.id, '2026-10');
    expect(s).toMatchObject({ income: 300000, expenses: 20000, bills: 100000, savings: 30000, investments: 10000, debts: 15000 });
    expect(s.spent).toBe(120000);
    expect(s.saved).toBe(40000);
    expect(s.recordedSaved).toBe(40000);
    expect(s.leftOver).toBe(300000 - 120000 - 40000 - 15000);
    expect(s.savingsRatePct).toBe(13);
    expect(s.transactionCount).toBe(6);
  });
  it('by default "saved" also counts the money you did not spend', async () => {
    const { db, a, add } = await setup();
    await add(a.id, '2026-10-01', 'Income', 'Paycheck', 300000);
    await add(a.id, '2026-10-02', 'Expenses', 'Groceries', 20000);
    await add(a.id, '2026-10-03', 'Bills', 'Rent', 100000);
    await add(a.id, '2026-10-04', 'Savings', 'Emergency', 30000);
    const s = await monthSummary(db, a.id, '2026-10');
    expect(s.recordedSaved).toBe(30000);
    expect(s.unspent).toBe(150000);
    expect(s.saved).toBe(180000);
    expect(s.leftOver).toBe(150000);
    expect(s.savingsRatePct).toBe(60);
  });
  it('overspending never makes "saved" smaller than what you recorded', async () => {
    const { db, a, add } = await setup();
    await add(a.id, '2026-10-01', 'Income', 'Paycheck', 100000);
    await add(a.id, '2026-10-02', 'Expenses', 'Groceries', 150000);
    await add(a.id, '2026-10-04', 'Savings', 'Emergency', 10000);
    const s = await monthSummary(db, a.id, '2026-10');
    expect(s.unspent).toBe(0);
    expect(s.saved).toBe(10000);
  });
  it('subtracts refunds from the category they belong to', async () => {
    const { db, a, add } = await setup();
    await add(a.id, '2026-10-02', 'Expenses', 'Groceries', 20000);
    await add(a.id, '2026-10-09', 'Expenses', 'Groceries', -1899);
    expect((await monthSummary(db, a.id, '2026-10')).expenses).toBe(18101);
  });
  it('keeps uncategorized rows out of the totals but reports them', async () => {
    const { db, a, add } = await setup();
    await add(a.id, '2026-10-02', 'Expenses', 'Groceries', 20000);
    await add(a.id, '2026-10-03', null, '', 7000);
    const s = await monthSummary(db, a.id, '2026-10');
    expect(s.expenses).toBe(20000);
    expect(s.uncategorizedCount).toBe(1);
    expect(s.uncategorizedCents).toBe(7000);
  });
  it('only counts the month asked for, including its first and last day', async () => {
    const { db, a, add } = await setup();
    await add(a.id, '2026-09-30', 'Expenses', 'Gas', 1000);
    await add(a.id, '2026-10-01', 'Expenses', 'Gas', 2000);
    await add(a.id, '2026-10-31', 'Expenses', 'Gas', 4000);
    await add(a.id, '2026-11-01', 'Expenses', 'Gas', 8000);
    expect((await monthSummary(db, a.id, '2026-10')).expenses).toBe(6000);
  });
  it('has no savings rate when there is no income', async () => {
    const { db, a, add } = await setup();
    await add(a.id, '2026-10-04', 'Savings', 'Emergency', 30000);
    expect((await monthSummary(db, a.id, '2026-10')).savingsRatePct).toBeNull();
  });
  it('lists Expenses and Bills by subcategory, biggest first, with planned amounts', async () => {
    const { db, a, add } = await setup();
    await add(a.id, '2026-10-02', 'Expenses', 'Groceries', 20000);
    await add(a.id, '2026-10-03', 'Expenses', 'Gas', 5000);
    await add(a.id, '2026-10-03', 'Bills', 'Rent', 100000);
    await setBudget(db, a.id, '2026-10', 'Expenses', 'Groceries', 40000);
    await setBudget(db, a.id, '2026-10', 'Bills', 'Rent', 100000);
    const s = await monthSummary(db, a.id, '2026-10');
    expect(s.categories.map((c) => `${c.grp}/${c.sub}`)).toEqual(['Bills/Rent', 'Expenses/Groceries', 'Expenses/Gas']);
    expect(s.categories.find((c) => c.sub === 'Groceries')).toMatchObject({ spentCents: 20000, plannedCents: 40000 });
    expect(s.categories.find((c) => c.sub === 'Gas')!.plannedCents).toBeNull();
    expect(s.plannedSpend).toBe(140000);
  });
  it('shows a planned amount even when nothing was spent yet', async () => {
    const { db, a } = await setup();
    await setBudget(db, a.id, '2026-10', 'Expenses', 'Gas', 16000);
    expect((await monthSummary(db, a.id, '2026-10')).categories).toEqual([{ grp: 'Expenses', sub: 'Gas', spentCents: 0, plannedCents: 16000 }]);
  });
  it('never mixes in another profile', async () => {
    const { db, a, b, add } = await setup();
    await add(b.id, '2026-10-02', 'Expenses', 'Groceries', 99999);
    expect((await monthSummary(db, a.id, '2026-10')).expenses).toBe(0);
  });
});

describe('planned amounts carry forward', () => {
  it('applies from the month they are set until a later month changes them', async () => {
    const { db, a } = await setup();
    await setBudget(db, a.id, '2026-03', 'Expenses', 'Gas', 10000);
    await setBudget(db, a.id, '2026-06', 'Expenses', 'Gas', 15000);
    expect((await plannedFor(db, a.id, '2026-02')).get('Expenses|Gas')).toBeUndefined();
    expect((await plannedFor(db, a.id, '2026-05')).get('Expenses|Gas')).toBe(10000);
    expect((await plannedFor(db, a.id, '2026-09')).get('Expenses|Gas')).toBe(15000);
  });
  it('can be cleared from a month onward by setting it to nothing', async () => {
    const { db, a } = await setup();
    await setBudget(db, a.id, '2026-03', 'Expenses', 'Gas', 10000);
    await setBudget(db, a.id, '2026-06', 'Expenses', 'Gas', null);
    expect((await plannedFor(db, a.id, '2026-05')).get('Expenses|Gas')).toBe(10000);
    expect((await plannedFor(db, a.id, '2026-06')).has('Expenses|Gas')).toBe(false);
  });
  it('rejects a negative amount', async () => {
    const { db, a } = await setup();
    await expect(setBudget(db, a.id, '2026-03', 'Expenses', 'Gas', -5)).rejects.toThrow(/negative|amount/i);
  });
});

describe('spentThroughDay', () => {
  it('adds Expenses and Bills up to and including that day', async () => {
    const { db, a, add } = await setup();
    await add(a.id, '2026-10-05', 'Expenses', 'Gas', 1000);
    await add(a.id, '2026-10-10', 'Bills', 'Rent', 2000);
    await add(a.id, '2026-10-11', 'Expenses', 'Gas', 4000);
    await add(a.id, '2026-10-05', 'Income', 'Paycheck', 99999);
    expect(await spentThroughDay(db, a.id, '2026-10', 10)).toBe(3000);
  });
});

describe('monthsWithData', () => {
  it('lists months that have transactions, newest first', async () => {
    const { db, a, add } = await setup();
    await add(a.id, '2026-08-05', 'Expenses', 'Gas', 1);
    await add(a.id, '2026-10-05', 'Expenses', 'Gas', 1);
    await add(a.id, '2026-10-06', 'Expenses', 'Gas', 1);
    expect(await monthsWithData(db, a.id)).toEqual([{ month: '2026-10', count: 2 }, { month: '2026-08', count: 1 }]);
  });
});

describe('merchantHistory', () => {
  const named = async (db: ReturnType<typeof openDb>, profileId: number, date: string, desc: string, cents: number) =>
    await createTransaction(db, profileId, { date, grp: 'Expenses', sub: 'Groceries', amountCents: cents, description: desc });

  it('totals this year, counts visits and shows the last six months', async () => {
    const { db, a, b } = await setup();
    await named(db, a.id, '2026-06-05', "Trader Joe's", 5000);
    await named(db, a.id, '2026-10-02', "TRADER JOE'S ", 3000);
    await named(db, a.id, '2026-10-20', "Trader Joe's", 4000);
    await named(db, a.id, '2025-12-01', "Trader Joe's", 9900);   // last year: not in "this year"
    await named(db, a.id, '2026-10-03', 'Costco', 7777);          // another merchant
    await named(db, b.id, '2026-10-04', "Trader Joe's", 123456);  // another profile
    expect(await merchantHistory(db, a.id, "trader joe's", '2026-10')).toEqual({
      yearTotalCents: 12000,
      count: 3,
      avgCents: 4000,
      months: [
        { month: '2026-05', totalCents: 0 }, { month: '2026-06', totalCents: 5000 }, { month: '2026-07', totalCents: 0 },
        { month: '2026-08', totalCents: 0 }, { month: '2026-09', totalCents: 0 }, { month: '2026-10', totalCents: 7000 },
      ],
    });
  });
  it('returns nothing for a transaction with no description', async () => {
    const { db, a } = await setup();
    expect(await merchantHistory(db, a.id, '  ', '2026-10')).toBeNull();
  });
});

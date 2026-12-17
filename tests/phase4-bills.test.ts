import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { addCategory, listCategories } from '@/lib/db/repo/setup';
import { createAccount } from '@/lib/db/repo/accounts';
import { createTransaction } from '@/lib/db/repo/transactions';
import { createBill, updateBill, deleteBill, listBills, billsForMonth, cardsDue, detectedSubscriptions, hideSubscription, addBillFromSubscription } from '@/lib/db/repo/bills';
import { saveStatement } from '@/lib/db/repo/statements';
import { buildAlerts } from '@/lib/bill-alerts';
import { latestTransactionDate } from '@/lib/db/repo/reports';
import type { Extraction } from '@/lib/import/types';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: 'password123' });
  const b = await createProfile(db, { name: 'Sister', password: 'password123' });
  return { db, a, b };
};
const pay = async (db: ReturnType<typeof openDb>, p: number, date: string, sub: string, cents: number, desc = sub) =>
  await createTransaction(db, p, { date, grp: 'Bills', sub, amountCents: cents, description: desc });

describe('managing bills', () => {
  it('creates a bill with a due day and amount, and makes a Bills category so it can be paid', async () => {
    const { db, a } = await setup();
    await createBill(db, a.id, { name: 'Rent', dueDay: 30, amountCents: 115400 });
    expect(await listBills(db, a.id)).toEqual([expect.objectContaining({ name: 'Rent', cycle: 'Monthly', dueDay: 30, amountCents: 115400 })]);
    expect((await listCategories(db, a.id)).Bills).toContain('Rent');
  });
  it('checks the name, the due day (1 to 31) and the amount, and refuses a duplicate', async () => {
    const { db, a } = await setup();
    await expect(createBill(db, a.id, { name: ' ', dueDay: 1 })).rejects.toThrow(/name/i);
    await expect(createBill(db, a.id, { name: 'X', dueDay: 0 })).rejects.toThrow(/day/i);
    await expect(createBill(db, a.id, { name: 'X', dueDay: 32 })).rejects.toThrow(/day/i);
    await expect(createBill(db, a.id, { name: 'X', dueDay: 5, amountCents: -1 })).rejects.toThrow(/amount/i);
    await createBill(db, a.id, { name: 'Gym', dueDay: 1 });
    await expect(createBill(db, a.id, { name: 'Gym', dueDay: 2 })).rejects.toThrow(/already/i);
    await expect(createBill(db, a.id, { name: 'No day', dueDay: null })).resolves.not.toThrow();
  });
  it('edits (renaming keeps its payments) and deletes, only your own', async () => {
    const { db, a, b } = await setup();
    const bill = await createBill(db, a.id, { name: 'Gym', dueDay: 1, amountCents: 2500 });
    await pay(db, a.id, '2026-11-01', 'Gym', 2500);
    await updateBill(db, a.id, bill.id, { name: 'Fitness', dueDay: 3, amountCents: 3000 });
    expect((await listBills(db, a.id))[0]).toMatchObject({ name: 'Fitness', dueDay: 3, amountCents: 3000 });
    expect((await billsForMonth(db, a.id, '2026-11', '2026-11-20'))[0].paid).toMatchObject({ amountCents: 2500 });
    await expect(updateBill(db, b.id, bill.id, { name: 'x', dueDay: 1 })).rejects.toThrow(/not found/i);
    await expect(deleteBill(db, b.id, bill.id)).rejects.toThrow(/not found/i);
    await deleteBill(db, a.id, bill.id);
    expect(await listBills(db, a.id)).toHaveLength(0);
  });
});

describe('what happened to each bill this month', () => {
  const today = '2026-11-24';
  it('is paid when a Bills transaction with the bill’s name is in the month, with its date and amount', async () => {
    const { db, a } = await setup();
    await createBill(db, a.id, { name: 'Rent', dueDay: 30, amountCents: 115400 });
    await pay(db, a.id, '2026-11-02', 'Rent', 115400);
    expect((await billsForMonth(db, a.id, '2026-11', today))[0]).toMatchObject({ status: 'paid', dueDate: '2026-11-30', paid: { date: '2026-11-02', amountCents: 115400 } });
  });
  it('is late when its day has passed and nothing was paid, and upcoming (with days to go) otherwise', async () => {
    const { db, a } = await setup();
    await createBill(db, a.id, { name: 'Electricity', dueDay: 21 });
    await createBill(db, a.id, { name: 'Amazon Prime', dueDay: 27 });
    await createBill(db, a.id, { name: 'Today bill', dueDay: 24 });
    const items = await billsForMonth(db, a.id, '2026-11', today);
    const by = (n: string) => items.find((i) => i.bill.name === n)!;
    expect(by('Electricity')).toMatchObject({ status: 'late' });
    expect(by('Amazon Prime')).toMatchObject({ status: 'upcoming', daysUntil: 3 });
    expect(by('Today bill')).toMatchObject({ status: 'upcoming', daysUntil: 0 });
  });
  it('treats a past month as late and a future month as upcoming', async () => {
    const { db, a } = await setup();
    await createBill(db, a.id, { name: 'Gym', dueDay: 1 });
    expect((await billsForMonth(db, a.id, '2026-10', today))[0].status).toBe('late');
    expect((await billsForMonth(db, a.id, '2026-12', today))[0].status).toBe('upcoming');
  });
  it('uses the last day of a short month, and has no date for a bill without a due day', async () => {
    const { db, a } = await setup();
    await createBill(db, a.id, { name: 'Rent', dueDay: 31 });
    await createBill(db, a.id, { name: 'Whenever', dueDay: null });
    const items = await billsForMonth(db, a.id, '2026-02', '2026-02-01');
    expect(items.find((i) => i.bill.name === 'Rent')!.dueDate).toBe('2026-02-28');
    expect(items.find((i) => i.bill.name === 'Whenever')).toMatchObject({ dueDate: null, status: 'none' });
  });
  it('notices a price increase compared with last month’s payment', async () => {
    const { db, a } = await setup();
    await createBill(db, a.id, { name: 'Spotify', dueDay: 18, amountCents: 1199 });
    await createBill(db, a.id, { name: 'Gym', dueDay: 1, amountCents: 2500 });
    await pay(db, a.id, '2026-10-18', 'Spotify', 1199); await pay(db, a.id, '2026-11-18', 'Spotify', 1299);
    await pay(db, a.id, '2026-10-01', 'Gym', 2500); await pay(db, a.id, '2026-11-01', 'Gym', 2500);
    const items = await billsForMonth(db, a.id, '2026-11', today);
    expect(items.find((i) => i.bill.name === 'Spotify')!.priceUp).toEqual({ fromCents: 1199, toCents: 1299 });
    expect(items.find((i) => i.bill.name === 'Gym')!.priceUp).toBeNull();
  });
  it('only looks at your own transactions', async () => {
    const { db, a, b } = await setup();
    await createBill(db, a.id, { name: 'Rent', dueDay: 30 });
    await addCategory(db, b.id, 'Bills', 'Rent');
    await pay(db, b.id, '2026-11-02', 'Rent', 100000);
    expect((await billsForMonth(db, a.id, '2026-11', today))[0].paid).toBeNull();
  });
});

describe('card payments from your statements', () => {
  const x = (due: string, balance: number, limit: number | null): Extraction => ({
    bank: 'Chase', account_last4: null, statement_period: { start: '2026-08-15', end: due.replace(/-\d\d$/, '-14') },
    statement_totals: { purchases: null, payments_credits: null, fees: null, interest: null },
    balance: { new_balance: balance, minimum_payment_due: 35, payment_due_date: due, credit_limit: limit }, transactions: [] });
  const save = async (db: ReturnType<typeof openDb>, p: number, acct: number, e: Extraction) =>
    await saveStatement(db, p, { fileName: 's.pdf', extraction: e, result: { rows: [], duplicates: 0, payments: 0, warnings: [], accountId: acct } });

  it('shows the latest statement for each card with its due date, minimum and how much of the limit is used', async () => {
    const { db, a } = await setup();
    const chase = await createAccount(db, a.id, { name: 'Chase Credito', type: 'credit', bank: 'Chase', creditLimitCents: 500000 });
    await save(db, a.id, chase.id, x('2026-10-04', 500, 3000));
    await save(db, a.id, chase.id, x('2026-11-04', 642.18, 3000));
    expect(await cardsDue(db, a.id)).toEqual([expect.objectContaining({ name: 'Chase Credito', balanceCents: 64218, minimumDueCents: 3500, dueDate: '2026-11-04', creditLimitCents: 300000, utilizationPct: 21 })]);
  });
  it('falls back to the limit saved on the account, and shows cards with no statement yet without a due date', async () => {
    const { db, a } = await setup();
    const chase = await createAccount(db, a.id, { name: 'Chase Credito', type: 'credit', creditLimitCents: 200000 });
    await createAccount(db, a.id, { name: 'Amex', type: 'credit' });
    await save(db, a.id, chase.id, x('2026-11-04', 100, null));
    const c = await cardsDue(db, a.id);
    expect(c.find((i) => i.name === 'Chase Credito')).toMatchObject({ creditLimitCents: 200000, utilizationPct: 5 });
    expect(c.find((i) => i.name === 'Amex')).toMatchObject({ dueDate: null, balanceCents: null });
  });
  it('ignores discarded statements and other profiles', async () => {
    const { db, a, b } = await setup();
    const chase = await createAccount(db, a.id, { name: 'Chase Credito', type: 'credit' });
    const id = await save(db, a.id, chase.id, x('2026-11-04', 100, 3000));
    await db.prepare("UPDATE statements SET status = 'discarded' WHERE id = ?").run(id);
    expect((await cardsDue(db, a.id))[0].dueDate).toBeNull();
    expect(await cardsDue(db, b.id)).toEqual([]);
  });
});

describe('subscriptions found in your history', () => {
  const today = '2026-11-21';
  const seed = async (db: ReturnType<typeof openDb>, p: number) => {
    await addCategory(db, p, 'Bills', 'Spotify');
    for (const [d, c] of [['2026-07-18', 1199], ['2026-08-18', 1199], ['2026-09-18', 1199], ['2026-10-18', 1199], ['2026-11-18', 1299]] as const) await pay(db, p, d, 'Spotify', c);
    for (const d of ['2026-05-12', '2026-06-12', '2026-07-12', '2026-08-12']) await createTransaction(db, p, { date: d, grp: 'Expenses', sub: '', amountCents: 1549, description: 'Netflix' });
  };
  it('finds them, and marks the ones already in your bills', async () => {
    const { db, a } = await setup();
    await seed(db, a.id);
    await createBill(db, a.id, { name: 'Spotify', dueDay: 18, amountCents: 1199 });
    const subs = await detectedSubscriptions(db, a.id, today);
    expect(subs.map((s) => s.name)).toEqual(['Netflix', 'Spotify'].sort((p, q) => (p === 'Netflix' ? -1 : 1)));
    expect(subs.find((s) => s.name === 'Spotify')).toMatchObject({ inBills: true, priceChange: { fromCents: 1199, toCents: 1299 } });
    expect(subs.find((s) => s.name === 'Netflix')).toMatchObject({ inBills: false, active: false });
  });
  it('lets you hide one, and brings it back never (until you clear it)', async () => {
    const { db, a } = await setup();
    await seed(db, a.id);
    await hideSubscription(db, a.id, 'netflix');
    expect((await detectedSubscriptions(db, a.id, today)).map((s) => s.name)).toEqual(['Spotify']);
  });
  it('turns one into a bill, with the due day of its last charge', async () => {
    const { db, a } = await setup();
    await seed(db, a.id);
    await addBillFromSubscription(db, a.id, 'netflix', today);
    expect(await listBills(db, a.id)).toEqual([expect.objectContaining({ name: 'Netflix', dueDay: 12, amountCents: 1549 })]);
    expect((await detectedSubscriptions(db, a.id, today)).find((s) => s.name === 'Netflix')!.inBills).toBe(true);
    await expect(addBillFromSubscription(db, a.id, 'netflix', today)).rejects.toThrow(/already/i);
    await expect(addBillFromSubscription(db, a.id, 'nope', today)).rejects.toThrow(/not found/i);
  });
  it('uses the Bills subcategory when a payment has no description (like rows typed in a spreadsheet)', async () => {
    const { db, a } = await setup();
    await addCategory(db, a.id, 'Bills', 'Gym');
    for (const d of ['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01']) await createTransaction(db, a.id, { date: d, grp: 'Bills', sub: 'Gym', amountCents: 2500, description: '' });
    expect(await detectedSubscriptions(db, a.id, today)).toEqual([expect.objectContaining({ name: 'Gym', sub: 'Gym', amountCents: 2500, active: true })]);
  });
  it('does not treat a repeated expense category with no description as a merchant', async () => {
    const { db, a } = await setup();
    await addCategory(db, a.id, 'Expenses', 'Groceries');
    for (const d of ['2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01']) await createTransaction(db, a.id, { date: d, grp: 'Expenses', sub: 'Groceries', amountCents: 5000, description: '' });
    expect(await detectedSubscriptions(db, a.id, today)).toEqual([]);
  });
  it('is private to each profile', async () => {
    const { db, a, b } = await setup();
    await seed(db, a.id);
    expect(await detectedSubscriptions(db, b.id, today)).toEqual([]);
  });
});

describe('what is worth a look', () => {
  const today = '2026-11-24';
  const bill = (name: string) => ({ id: 1, name, cycle: 'Monthly', dueDay: 21, amountCents: null });
  it('flags a bill that went up, with the yearly effect', () => {
    const a = buildAlerts({ month: '2026-11', today, items: [{ bill: bill('Spotify'), dueDate: '2026-11-18', paid: { date: '2026-11-18', amountCents: 1299 }, status: 'paid', daysUntil: null, priceUp: { fromCents: 1199, toCents: 1299 } }], subs: [] });
    expect(a).toEqual([expect.objectContaining({ kind: 'price-up', title: 'Spotify went up', text: expect.stringContaining('from $11.99 to $12.99') })]);
    expect(a[0].text).toContain('+$12.00 a year');
  });
  it('flags a bill that has not shown up yet, this month only', () => {
    const late = { bill: bill('Electricity'), dueDate: '2026-11-21', paid: null, status: 'late' as const, daysUntil: null, priceUp: null };
    expect(buildAlerts({ month: '2026-11', today, items: [late], subs: [] })).toEqual([expect.objectContaining({ kind: 'not-seen', title: 'Electricity', billId: 1 })]);
    expect(buildAlerts({ month: '2026-10', today, items: [late], subs: [] })).toEqual([]);
  });
  it('does not repeat a bill as a stopped subscription (the missed-bill alert already covers it)', () => {
    const sub = { key: 'gym', name: 'Gym', sub: 'Gym', every: 'month' as const, amountCents: 2500, lastDate: '2026-09-01', count: 4, perYearCents: 30000, active: false, priceChange: null, inBills: true };
    expect(buildAlerts({ month: '2026-11', today, items: [], subs: [sub] })).toEqual([]);
  });
  it('flags a subscription that stopped charging recently, but not ancient ones, and not a price change twice', () => {
    const sub = (over: object) => ({ key: 'netflix', name: 'Netflix', sub: '', every: 'month' as const, amountCents: 1549, lastDate: '2026-08-12', count: 4, perYearCents: 18588, active: false, priceChange: null, inBills: false, ...over });
    expect(buildAlerts({ month: '2026-11', today, items: [], subs: [sub({})] })).toEqual([expect.objectContaining({ kind: 'stale', subKey: 'netflix', text: expect.stringContaining('Aug 12') })]);
    expect(buildAlerts({ month: '2026-11', today, items: [], subs: [sub({ lastDate: '2025-01-01' })] })).toEqual([]);
    const up = sub({ key: 'spotify', name: 'Spotify', active: true, lastDate: '2026-11-18', priceChange: { fromCents: 1199, toCents: 1299 } });
    const items = [{ bill: bill('Spotify'), dueDate: '2026-11-18', paid: { date: '2026-11-18', amountCents: 1299 }, status: 'paid' as const, daysUntil: null, priceUp: { fromCents: 1199, toCents: 1299 } }];
    expect(buildAlerts({ month: '2026-11', today, items, subs: [{ ...up, inBills: true }] })).toHaveLength(1);
    expect(buildAlerts({ month: '2026-11', today, items: [], subs: [up] })).toEqual([expect.objectContaining({ kind: 'price-up' })]);
  });
});

describe('how recent your data is', () => {
  it('finds your latest transaction date, or null when there are none', async () => {
    const { db, a } = await setup();
    expect(await latestTransactionDate(db, a.id)).toBeNull();
    await addCategory(db, a.id, 'Expenses', 'Gas');
    await createTransaction(db, a.id, { date: '2026-10-30', grp: 'Expenses', sub: 'Gas', amountCents: 100, description: 'x' });
    await createTransaction(db, a.id, { date: '2026-09-01', grp: 'Expenses', sub: 'Gas', amountCents: 100, description: 'y' });
    expect(await latestTransactionDate(db, a.id)).toBe('2026-10-30');
  });
});

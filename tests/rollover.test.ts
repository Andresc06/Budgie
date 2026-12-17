import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createTransaction } from '@/lib/db/repo/transactions';
import { clearOpening, getOpening, rolloverFor, rolloverYear, setOpening, setOpeningIfUnset } from '@/lib/db/repo/rollover';
import { monthSummary } from '@/lib/db/repo/reports';
import type { Group } from '@/lib/constants';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: 'password123' });
  const b = await createProfile(db, { name: 'Sister', password: 'password123' });
  for (const p of [a, b]) for (const [g, s] of [['Income', 'Paycheck'], ['Expenses', 'Food'], ['Bills', 'Rent'], ['Savings', 'Emergency']] as const) await addCategory(db, p.id, g, s);
  const add = async (pid: number, date: string, grp: Group | null, sub: string, cents: number) => await createTransaction(db, pid, { date, grp, sub, amountCents: cents, description: `${sub} ${date}` });
  return { db, a, b, add };
};

describe('rollover', () => {
  it('is not available until an opening balance is set', async () => {
    const { db, a } = await setup();
    expect(await rolloverFor(db, a.id, '2026-01')).toBeNull();
  });

  it('carries each month\'s leftover into the next, starting from the opening balance', async () => {
    const { db, a, add } = await setup();
    await setOpening(db, a.id, 695736, '2026-01');
    await add(a.id, '2026-01-05', 'Income', 'Paycheck', 300000);
    await add(a.id, '2026-01-06', 'Expenses', 'Food', 100000);
    await add(a.id, '2026-01-07', 'Bills', 'Rent', 50000); // Jan leftover 150,000
    await add(a.id, '2026-02-05', 'Income', 'Paycheck', 100000);
    await add(a.id, '2026-02-06', 'Savings', 'Emergency', 20000); // Feb leftover 80,000 (saving also leaves the pot, like the sheet)
    expect(await rolloverFor(db, a.id, '2026-01')).toEqual({ inCents: 695736, monthCents: 150000, outCents: 845736, openingMonth: '2026-01' });
    expect(await rolloverFor(db, a.id, '2026-02')).toMatchObject({ inCents: 845736, monthCents: 80000, outCents: 925736 });
    expect(await rolloverFor(db, a.id, '2026-03')).toMatchObject({ inCents: 925736, monthCents: 0, outCents: 925736 });
  });

  it('the month\'s part equals the Overview "left over"', async () => {
    const { db, a, add } = await setup();
    await setOpening(db, a.id, 0, '2026-01');
    await add(a.id, '2026-01-05', 'Income', 'Paycheck', 123456);
    await add(a.id, '2026-01-06', 'Expenses', 'Food', 7890);
    expect((await rolloverFor(db, a.id, '2026-01'))!.monthCents).toBe((await monthSummary(db, a.id, '2026-01')).leftOver);
  });

  it('ignores uncategorized rows, other profiles and months before the opening month', async () => {
    const { db, a, b, add } = await setup();
    await setOpening(db, a.id, 1000, '2026-02');
    await add(a.id, '2026-01-05', 'Income', 'Paycheck', 999999); // before the opening month
    await add(a.id, '2026-02-05', null, '', 5555); // uncategorized
    await add(b.id, '2026-02-05', 'Income', 'Paycheck', 777777); // someone else
    expect(await rolloverFor(db, a.id, '2026-01')).toBeNull();
    expect(await rolloverFor(db, a.id, '2026-03')).toMatchObject({ inCents: 1000, outCents: 1000 });
  });

  it('counts only your own share of a split purchase', async () => {
    const { db, a, add } = await setup();
    await setOpening(db, a.id, 0, '2026-01');
    const t = await add(a.id, '2026-01-05', 'Expenses', 'Food', 8000);
    await db.prepare('UPDATE transactions SET other_share_cents = 2500 WHERE id = ?').run(t.id);
    expect((await rolloverFor(db, a.id, '2026-01'))!.monthCents).toBe(-5500);
  });

  it('the import does not replace a balance you set yourself', async () => {
    const { db, a } = await setup();
    expect(await setOpeningIfUnset(db, a.id, 500, '2026-01')).toBe(true);
    expect(await setOpeningIfUnset(db, a.id, 999, '2026-03')).toBe(false);
    expect(await getOpening(db, a.id)).toEqual({ cents: 500, month: '2026-01' });
    await clearOpening(db, a.id);
    expect(await getOpening(db, a.id)).toBeNull();
  });

  it('lists every month of a year, empty before the opening month', async () => {
    const { db, a } = await setup();
    await setOpening(db, a.id, 100, '2026-03');
    const y = await rolloverYear(db, a.id, 2026);
    expect(y).toHaveLength(12);
    expect(y[1].roll).toBeNull();
    expect(y[2].roll?.inCents).toBe(100);
  });

  it('rejects a bad month', async () => {
    const { db, a } = await setup();
    await expect(setOpening(db, a.id, 1, '2026-13')).rejects.toThrow();
  });
});

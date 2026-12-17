import { describe, it, expect } from 'vitest';
import { insightsFor, projectMonthEnd } from '@/lib/forecast';

const cat = (o: Partial<Parameters<typeof insightsFor>[0][number]> = {}) => ({ grp: 'Expenses', sub: 'Eating Out', spentCents: 0, plannedCents: null, previous: [], ...o });

describe('projectMonthEnd', () => {
  it('adds a typical month for the days left when there is history', () => {
    // half way through a 30-day month, $200 spent, usually $400/month -> 200 + 200
    expect(projectMonthEnd(20000, [40000, 40000, 40000], 15, 30)).toBe(40000);
  });
  it('uses the current pace when there is not enough history', () => {
    expect(projectMonthEnd(10000, [], 10, 30)).toBe(30000);
  });
  it('never projects less than what is already spent', () => {
    expect(projectMonthEnd(90000, [1000, 1000, 1000], 15, 30)).toBeGreaterThanOrEqual(90000);
  });
});

describe('insightsFor', () => {
  it('says nothing in the first days of the month (too early to tell)', () => {
    expect(insightsFor([cat({ spentCents: 50000, plannedCents: 10000 })], 3, 30)).toEqual([]);
  });
  it('flags a category on pace to pass its plan, with the amount over', () => {
    const [i] = insightsFor([cat({ spentCents: 30000, plannedCents: 40000, previous: [40000, 42000, 45000] })], 15, 30);
    expect(i).toMatchObject({ kind: 'overspend', sub: 'Eating Out', plannedCents: 40000 });
    expect(i.overCents).toBeGreaterThan(0);
  });
  it('does not flag a category that will finish within its plan', () => {
    expect(insightsFor([cat({ spentCents: 10000, plannedCents: 40000, previous: [30000, 31000, 29000] })], 15, 30)).toEqual([]);
  });
  it('flags a spending spike far above a normal month, even without a plan', () => {
    const [i] = insightsFor([cat({ spentCents: 60000, previous: [20000, 22000, 21000, 19000] })], 20, 30);
    expect(i).toMatchObject({ kind: 'unusual', overCents: 60000 - 20500 });
  });
  it('is not fooled by one ordinary-looking month', () => {
    expect(insightsFor([cat({ spentCents: 23000, previous: [20000, 22000, 21000, 19000] })], 20, 30)).toEqual([]);
  });
  it('needs at least 3 months before calling something unusual', () => {
    expect(insightsFor([cat({ spentCents: 90000, previous: [20000, 21000] })], 20, 30)).toEqual([]);
  });
  it('lists the biggest problem first', () => {
    const r = insightsFor([
      cat({ sub: 'A', spentCents: 30000, plannedCents: 30000, previous: [30000, 30000, 30000] }),
      cat({ sub: 'B', spentCents: 90000, plannedCents: 30000, previous: [30000, 30000, 30000] }),
    ], 15, 30);
    expect(r.map((x) => x.sub)).toEqual(['B', 'A']);
  });
});

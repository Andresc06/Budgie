import { describe, it, expect } from 'vitest';
import { projectGoal } from '@/lib/savings';
import { detectSubscriptions, subscriptionKey, type SubTx } from '@/lib/subscriptions';

describe('projecting a savings goal', () => {
  const base = { currentMonth: '2026-11', planMonthlyCents: 30000 };
  it('has no projection without a target', () => {
    expect(projectGoal({ ...base, targetCents: null, savedCents: 1000, avgMonthlyCents: 100 })).toMatchObject({ status: 'no-target', etaMonth: null });
  });
  it('is reached once you have saved the target', () => {
    expect(projectGoal({ ...base, targetCents: 1000000, savedCents: 1000000, avgMonthlyCents: 0 }).status).toBe('reached');
    expect(projectGoal({ ...base, targetCents: 1000000, savedCents: 1200000, avgMonthlyCents: 0 }).status).toBe('reached');
  });
  it('uses your real pace first: $2,550 left at $290 a month is 9 months', () => {
    const p = projectGoal({ ...base, targetCents: 1000000, savedCents: 745000, avgMonthlyCents: 29000 });
    expect(p).toMatchObject({ status: 'on-track', etaMonth: '2027-08', paceCents: 29000, usedPlan: false });
  });
  it('falls back to the monthly amount you planned when you have not saved lately', () => {
    const p = projectGoal({ ...base, targetCents: 150000, savedCents: 64000, avgMonthlyCents: 0, planMonthlyCents: 10000 });
    expect(p).toMatchObject({ status: 'on-track', etaMonth: '2027-08', usedPlan: true });
  });
  it('has no projection when there is no pace and no plan', () => {
    expect(projectGoal({ currentMonth: '2026-11', planMonthlyCents: null, targetCents: 100000, savedCents: 0, avgMonthlyCents: 0 }).status).toBe('no-pace');
  });
  it('rounds up to whole months', () => {
    expect(projectGoal({ ...base, targetCents: 10001, savedCents: 0, avgMonthlyCents: 10000 }).etaMonth).toBe('2027-01');
  });
});

describe('subscription keys', () => {
  it('ignore capitals, digits, symbols and extra spaces', () => {
    expect(subscriptionKey('  SPOTIFY  USA #8123 ')).toBe('spotify usa');
    expect(subscriptionKey('Spotify')).toBe('spotify');
  });
});

describe('finding subscriptions in your history', () => {
  const today = '2026-11-21';
  const monthly = (desc: string, cents: number[], firstDate: string, sub = ''): SubTx[] =>
    cents.map((c, i) => {
      const d = new Date(Date.UTC(Number(firstDate.slice(0, 4)), Number(firstDate.slice(5, 7)) - 1 + i, Number(firstDate.slice(8))));
      return { date: d.toISOString().slice(0, 10), description: desc, sub, amountCents: c };
    });

  it('finds a monthly charge and its yearly cost', () => {
    const found = detectSubscriptions(monthly('Gym', [2500, 2500, 2500, 2500, 2500], '2026-07-01'), today);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ name: 'Gym', every: 'month', amountCents: 2500, count: 5, perYearCents: 30000, active: true, lastDate: '2026-11-01', priceChange: null });
  });
  it('notices a price increase on the latest charge', () => {
    const txs = monthly('Spotify', [1199, 1199, 1199, 1199, 1299], '2026-07-18');
    expect(detectSubscriptions(txs, today)[0]).toMatchObject({ amountCents: 1299, priceChange: { fromCents: 1199, toCents: 1299 } });
  });
  it('marks one that stopped charging as not active', () => {
    const f = detectSubscriptions(monthly('Netflix', [1549, 1549, 1549, 1549], '2026-05-12'), today)[0];
    expect(f).toMatchObject({ active: false, lastDate: '2026-08-12' });
  });
  it('finds a yearly charge from just two payments a year apart', () => {
    const f = detectSubscriptions([
      { date: '2025-02-03', description: 'Duolingo', sub: '', amountCents: 5999 },
      { date: '2026-02-03', description: 'Duolingo', sub: '', amountCents: 5999 },
    ], today)[0];
    expect(f).toMatchObject({ every: 'year', perYearCents: 5999, active: true });
  });
  it('ignores things that are not regular: shopping with changing amounts, two charges in a row, one-offs', () => {
    const amazon = monthly('Amazon', [6400, 12000, 3800, 7100, 5500], '2026-07-05');
    const two = monthly('Hulu', [799, 799], '2026-10-01');
    const once = [{ date: '2026-10-01', description: 'Costco', sub: '', amountCents: 9000 }];
    expect(detectSubscriptions([...amazon, ...two, ...once], today)).toEqual([]);
  });
  it('ignores refunds and treats capital letters and reference numbers as the same merchant', () => {
    const txs = [
      { date: '2026-08-18', description: 'Spotify', sub: '', amountCents: 1299 },
      { date: '2026-09-18', description: 'SPOTIFY 123', sub: '', amountCents: 1299 },
      { date: '2026-10-18', description: 'Spotify', sub: '', amountCents: 1299 },
      { date: '2026-10-20', description: 'Spotify', sub: '', amountCents: -1299 },
    ];
    const f = detectSubscriptions(txs, today);
    expect(f).toHaveLength(1);
    expect(f[0].count).toBe(3);
  });
  it('sorts by yearly cost, biggest first, and remembers the Bills subcategory used', () => {
    const f = detectSubscriptions([...monthly('Gym', [2500, 2500, 2500], '2026-08-01'), ...monthly('iCloud', [299, 299, 299], '2026-08-15', 'iCloud')], today);
    expect(f.map((x) => x.name)).toEqual(['Gym', 'iCloud']);
    expect(f[1].sub).toBe('iCloud');
  });
});

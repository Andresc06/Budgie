import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { dismissAlerts, dismissedAlertKeys, restoreAlerts } from '@/lib/db/repo/bills';
import { buildAlerts } from '@/lib/bill-alerts';

const bill = (name: string) => ({ id: 1, name, cycle: 'Monthly' as const, dueDay: 18, amountCents: 1199, notes: '', goal: '', splitWithId: null }) as never;
const rise = (toCents: number) => buildAlerts({ month: '2026-11', today: '2026-11-20', items: [{ bill: bill('Spotify'), dueDate: '2026-11-18', paid: { date: '2026-11-18', amountCents: toCents }, status: 'paid', daysUntil: null, priceUp: { fromCents: 1199, toCents } } as never], subs: [] });

describe('dismissing alerts', () => {
  it('each alert has a key that includes what it is about', () => {
    expect(rise(1299)[0].key).toBe('bill-1-price:1299');
    expect(rise(1499)[0].key).toBe('bill-1-price:1499');
  });

  it('a dismissed alert stays dismissed, but the same bill rising again is a new alert', async () => {
    const db = openDb(':memory:');
    const a = await createProfile(db, { name: 'Andres', password: '' });
    await dismissAlerts(db, a.id, [rise(1299)[0].key]);
    const hidden = await dismissedAlertKeys(db, a.id);
    expect(rise(1299).filter((x) => !hidden.has(x.key))).toHaveLength(0);
    expect(rise(1499).filter((x) => !hidden.has(x.key))).toHaveLength(1);
  });

  it('dismisses several at once, ignores duplicates and silly keys, and can bring them all back', async () => {
    const db = openDb(':memory:');
    const a = await createProfile(db, { name: 'Andres', password: '' });
    await dismissAlerts(db, a.id, ['a:1', 'b:2', 'a:1', '', 'x'.repeat(300)]);
    expect([...await dismissedAlertKeys(db, a.id)].sort()).toEqual(['a:1', 'b:2']);
    expect(await restoreAlerts(db, a.id)).toBe(2);
    expect((await dismissedAlertKeys(db, a.id)).size).toBe(0);
  });

  it('is per profile', async () => {
    const db = openDb(':memory:');
    const a = await createProfile(db, { name: 'Andres', password: '' });
    const b = await createProfile(db, { name: 'Sister', password: '' });
    await dismissAlerts(db, a.id, ['a:1']);
    expect((await dismissedAlertKeys(db, b.id)).size).toBe(0);
  });
});

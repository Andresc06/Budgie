import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { copyAll } from '@/lib/db/copy';
import { createProfile } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createTransaction } from '@/lib/db/repo/transactions';
import { createSplit, getBalance } from '@/lib/db/repo/splits';

describe('copying one database into another', () => {
  it('copies everything, including a split purchase (transactions and splits point at each other), and the balance matches', async () => {
    const from = openDb(':memory:');
    const a = await createProfile(from, { name: 'Ana', password: '' });
    const b = await createProfile(from, { name: 'Bea', password: '' });
    await addCategory(from, a.id, 'Expenses', 'Gas');
    const t = await createTransaction(from, a.id, { date: '2026-10-05', grp: 'Expenses', sub: 'Gas', amountCents: 1001, description: 'Shell' });
    await createSplit(from, a.id, t.id, { otherId: b.id, method: 'equal', value: '' });

    const to = openDb(':memory:');
    const total = await copyAll(from, to);
    expect(total).toBeGreaterThan(5);
    expect(await to.prepare('SELECT COUNT(*) AS n FROM transactions').get()).toEqual({ n: 2 }); // her share is a transaction too
    expect((await getBalance(to, a.id, b.id)).balanceCents).toBe((await getBalance(from, a.id, b.id)).balanceCents);
    const linked = (await to.prepare('SELECT COUNT(*) AS n FROM transactions WHERE split_id IS NOT NULL').get()) as { n: number };
    expect(linked.n).toBe(((await from.prepare('SELECT COUNT(*) AS n FROM transactions WHERE split_id IS NOT NULL').get()) as { n: number }).n);
  });

  it('refuses to copy into a database that already has data', async () => {
    const from = openDb(':memory:'); await createProfile(from, { name: 'Ana', password: '' });
    const to = openDb(':memory:'); await createProfile(to, { name: 'Someone', password: '' });
    await expect(copyAll(from, to)).rejects.toThrow(/already has profiles/i);
  });
});

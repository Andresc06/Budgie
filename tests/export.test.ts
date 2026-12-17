import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createTransaction } from '@/lib/db/repo/transactions';
import { createSplit } from '@/lib/db/repo/splits';
import { exportProfileData } from '@/lib/db/repo/export';

describe('exporting your own data', () => {
  it('has your transactions and shared items, but no password and nothing from the other profile’s own budget', async () => {
    const db = openDb(':memory:');
    const a = await createProfile(db, { name: 'Ana', password: 'secret-pass-1' });
    const b = await createProfile(db, { name: 'Bea', password: '' });
    await addCategory(db, a.id, 'Expenses', 'Gas'); await addCategory(db, b.id, 'Expenses', 'Secret');
    const t = await createTransaction(db, a.id, { date: '2026-10-05', grp: 'Expenses', sub: 'Gas', amountCents: 1000, description: 'Shell' });
    await createTransaction(db, b.id, { date: '2026-10-06', grp: 'Expenses', sub: 'Secret', amountCents: 5555, description: 'Bea private purchase' });
    await createSplit(db, a.id, t.id, { otherId: b.id, method: 'equal', value: '' });

    const out = await exportProfileData(db, a.id, '2026-12-17');
    const text = JSON.stringify(out);
    expect(text).not.toContain('password_hash');
    expect(text).not.toContain('secret-pass');
    expect(text).not.toContain('Bea private purchase');
    expect(text).not.toContain('Secret');
    expect(text).toContain('Shell');
    expect(out.sessions).toBeUndefined();
    expect((out.splits as unknown[]).length).toBe(1);
    expect((out.profile as { name: string }).name).toBe('Ana');
  });
});

describe('archiving a profile before it is deleted on a hosted database', () => {
  it('keeps a copy inside the database that survives the deletion', async () => {
    const { saveBeforeDelete } = await import('@/lib/db/backup');
    const { deleteProfileChecked } = await import('@/lib/db/repo/profiles');
    const local = openDb(':memory:');
    const db = Object.create(local, { isLocalFile: { value: false } }); // pretend it is hosted
    const a = await createProfile(db, { name: 'Ana', password: '' });
    const b = await createProfile(db, { name: 'Bea', password: '' });
    await addCategory(db, b.id, 'Expenses', 'Gas');
    await createTransaction(db, b.id, { date: '2026-10-05', grp: 'Expenses', sub: 'Gas', amountCents: 4242, description: 'Bea fuel' });

    let said = '';
    await deleteProfileChecked(db, a.id, b.id, 'Bea', '', async () => { said = await saveBeforeDelete(db, b.id, '2026-12-17'); });
    expect(said).toMatch(/archived/i);
    expect(await local.prepare('SELECT COUNT(*) AS n FROM profiles WHERE name = ?').get('Bea')).toEqual({ n: 0 });
    const kept = (await local.prepare('SELECT profile_name, data FROM profile_archives').all()) as { profile_name: string; data: string }[];
    expect(kept).toHaveLength(1);
    expect(kept[0].profile_name).toBe('Bea');
    expect(kept[0].data).toContain('Bea fuel');
    expect(kept[0].data).not.toContain('password_hash');
  });
});

import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile, AppError } from '@/lib/db/repo/profiles';
import { createAccount, listAccounts, updateAccount, archiveAccount } from '@/lib/db/repo/accounts';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: 'password123' });
  const b = await createProfile(db, { name: 'Sister', password: 'password123' });
  return { db, a, b };
};

describe('accounts', () => {
  it('adds an account with its details', async () => {
    const { db, a } = await setup();
    const acc = await createAccount(db, a.id, { name: 'Discover It', type: 'credit', bank: 'Discover', last4: '1234', creditLimitCents: 180000, importPdfs: true });
    expect(await listAccounts(db, a.id)).toEqual([expect.objectContaining({ id: acc.id, name: 'Discover It', type: 'credit', bank: 'Discover', last4: '1234', creditLimitCents: 180000, importPdfs: true, archived: false })]);
  });
  it('asks for a name and refuses a duplicate name in the same profile only', async () => {
    const { db, a, b } = await setup();
    await createAccount(db, a.id, { name: 'Amex', type: 'credit' });
    await expect(createAccount(db, a.id, { name: '  ', type: 'credit' })).rejects.toThrow(/name/i);
    await expect(createAccount(db, a.id, { name: 'Amex', type: 'credit' })).rejects.toThrow(AppError);
    await expect(createAccount(db, b.id, { name: 'Amex', type: 'credit' })).resolves.not.toThrow();
  });
  it('checks the last 4 digits', async () => {
    const { db, a } = await setup();
    await expect(createAccount(db, a.id, { name: 'X', type: 'credit', last4: '12' })).rejects.toThrow(/4 digits/);
    await expect(createAccount(db, a.id, { name: 'Y', type: 'credit', last4: '' })).resolves.not.toThrow();
  });
  it('renames an account and keeps its transactions linked', async () => {
    const { db, a } = await setup();
    const acc = await createAccount(db, a.id, { name: 'Amex', type: 'credit' });
    await db.prepare("INSERT INTO transactions (profile_id, date, amount_cents, account_id) VALUES (?, '2026-01-01', 100, ?)").run(a.id, acc.id);
    await updateAccount(db, a.id, acc.id, { name: 'Amex Gold', type: 'credit' });
    expect(await db.prepare('SELECT ac.name FROM transactions t JOIN accounts ac ON ac.id = t.account_id').get()).toEqual({ name: 'Amex Gold' });
  });
  it('archives an account: hidden from the list, history kept', async () => {
    const { db, a } = await setup();
    const acc = await createAccount(db, a.id, { name: 'Old card', type: 'credit' });
    await db.prepare("INSERT INTO transactions (profile_id, date, amount_cents, account_id) VALUES (?, '2026-01-01', 100, ?)").run(a.id, acc.id);
    await archiveAccount(db, a.id, acc.id);
    expect(await listAccounts(db, a.id)).toHaveLength(0);
    expect(await listAccounts(db, a.id, { includeArchived: true })).toHaveLength(1);
    expect(await db.prepare('SELECT COUNT(*) AS n FROM transactions WHERE account_id = ?').get(acc.id)).toEqual({ n: 1 });
  });
  it('cannot touch another profile’s account', async () => {
    const { db, a, b } = await setup();
    const theirs = await createAccount(db, b.id, { name: 'Hers', type: 'credit' });
    await expect(updateAccount(db, a.id, theirs.id, { name: 'Mine now', type: 'credit' })).rejects.toThrow(/not found/i);
    await expect(archiveAccount(db, a.id, theirs.id)).rejects.toThrow(/not found/i);
    expect((await listAccounts(db, b.id))[0].name).toBe('Hers');
  });
});

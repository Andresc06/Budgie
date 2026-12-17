import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile, listProfiles, verifyLogin, setAppearance, changePassword, setSavingsTarget, removePassword, addPassword, AppError } from '@/lib/db/repo/profiles';
import { listCategories, addCategory, seedDefaultCategories, copySetup } from '@/lib/db/repo/setup';

const make = async (db: ReturnType<typeof openDb>, name: string) => await createProfile(db, { name, password: 'password123' });

describe('profiles', () => {
  it('creates a profile with a derived initial and default appearance', async () => {
    const db = openDb(':memory:');
    const p = await make(db, 'andres');
    expect(p.initial).toBe('A');
    expect(p.palette).toBe('budgie');
    expect(p.mode).toBe('auto');
  });
  it('never exposes the password hash', async () => {
    const db = openDb(':memory:');
    await make(db, 'Andres');
    expect(JSON.stringify(await listProfiles(db))).not.toMatch(/scrypt|password_hash|passwordHash/);
  });
  it('rejects a duplicate name regardless of case', async () => {
    const db = openDb(':memory:');
    await make(db, 'Andres');
    await expect(make(db, 'andres')).rejects.toThrow(AppError);
  });
  it('rejects an empty name and a short password with a clear message', async () => {
    const db = openDb(':memory:');
    await expect(createProfile(db, { name: '  ', password: 'password123' })).rejects.toThrow(/name/i);
    await expect(createProfile(db, { name: 'Sam', password: 'abc' })).rejects.toThrow(/8 characters/);
  });
  it('logs in only with the right password, and can change it', async () => {
    const db = openDb(':memory:');
    const p = await make(db, 'Andres');
    expect(await verifyLogin(db, p.id, 'password123')).toBe(true);
    expect(await verifyLogin(db, p.id, 'nope nope nope')).toBe(false);
    await changePassword(db, p.id, 'a brand new one');
    expect(await verifyLogin(db, p.id, 'password123')).toBe(false);
    expect(await verifyLogin(db, p.id, 'a brand new one')).toBe(true);
  });
  it('saves palette and mode, and refuses unknown values', async () => {
    const db = openDb(':memory:');
    const p = await make(db, 'Andres');
    await setAppearance(db, p.id, { palette: 'berry', mode: 'dark' });
    expect((await listProfiles(db))[0]).toMatchObject({ palette: 'berry', mode: 'dark' });
    await expect(setAppearance(db, p.id, { palette: 'neon', mode: 'dark' })).rejects.toThrow(AppError);
  });
});

describe('categories are private to each profile', () => {
  it('keeps each profile’s own list', async () => {
    const db = openDb(':memory:');
    const a = await make(db, 'Andres');
    const b = await make(db, 'Sister');
    await addCategory(db, a.id, 'Expenses', 'Groceries');
    await addCategory(db, b.id, 'Expenses', 'Shoes');
    expect((await listCategories(db, a.id)).Expenses).toEqual(['Groceries']);
    expect((await listCategories(db, b.id)).Expenses).toEqual(['Shoes']);
  });
  it('lists all six groups even when empty, in the fixed order', async () => {
    const db = openDb(':memory:');
    const a = await make(db, 'Andres');
    expect(Object.keys(await listCategories(db, a.id))).toEqual(['Income', 'Expenses', 'Bills', 'Savings', 'Investments', 'Debts']);
  });
  it('keeps a trailing space in a name exactly as typed (the sheet has "Ahorros ")', async () => {
    const db = openDb(':memory:');
    const a = await make(db, 'Andres');
    await addCategory(db, a.id, 'Savings', 'Ahorros ');
    expect((await listCategories(db, a.id)).Savings).toEqual(['Ahorros ']);
  });
  it('ignores adding the same subcategory twice', async () => {
    const db = openDb(':memory:');
    const a = await make(db, 'Andres');
    await addCategory(db, a.id, 'Expenses', 'Gas');
    await addCategory(db, a.id, 'Expenses', 'Gas');
    expect((await listCategories(db, a.id)).Expenses).toEqual(['Gas']);
  });
  it('can start a new profile from sensible defaults', async () => {
    const db = openDb(':memory:');
    const a = await make(db, 'Andres');
    await seedDefaultCategories(db, a.id);
    expect((await listCategories(db, a.id)).Expenses).toContain('Groceries');
    expect((await listCategories(db, a.id)).Bills).toContain('Rent');
  });
  it('can copy the setup of another profile without touching the original', async () => {
    const db = openDb(':memory:');
    const a = await make(db, 'Andres');
    const b = await make(db, 'Sister');
    await addCategory(db, a.id, 'Expenses', 'Gas');
    await db.prepare("INSERT INTO bills (profile_id, name, due_day, amount_cents) VALUES (?, 'Rent', 30, 115400)").run(a.id);
    await copySetup(db, a.id, b.id, { categories: true, bills: true, goals: false });
    expect((await listCategories(db, b.id)).Expenses).toEqual(['Gas']);
    expect(await db.prepare('SELECT name, amount_cents FROM bills WHERE profile_id = ?').all(b.id)).toEqual([{ name: 'Rent', amount_cents: 115400 }]);
    await addCategory(db, b.id, 'Expenses', 'Shoes');
    expect((await listCategories(db, a.id)).Expenses).toEqual(['Gas']);
  });
});

describe('savings target', () => {
  it('defaults to 15% and can be changed to a whole percent from 1 to 90', async () => {
    const db = openDb(':memory:');
    const p = await make(db, 'Andres');
    expect(p.savingsTargetPct).toBe(15);
    await setSavingsTarget(db, p.id, 20);
    expect((await listProfiles(db))[0].savingsTargetPct).toBe(20);
    await expect(setSavingsTarget(db, p.id, 0)).rejects.toThrow(AppError);
    await expect(setSavingsTarget(db, p.id, 91)).rejects.toThrow(AppError);
    await expect(setSavingsTarget(db, p.id, 12.5)).rejects.toThrow(AppError);
  });
});

describe('profiles without a password', () => {
  it('can be created with an empty password, and report that they have none', async () => {
    const db = openDb(':memory:');
    const p = await createProfile(db, { name: 'Sister', password: '' });
    expect(p.hasPassword).toBe(false);
    expect((await listProfiles(db))[0].hasPassword).toBe(false);
    expect(await verifyLogin(db, p.id, '')).toBe(false); // nothing can "log in with" an empty password; the login screen opens it directly
  });
  it('still insists a real password is at least 8 characters', async () => {
    const db = openDb(':memory:');
    await expect(createProfile(db, { name: 'Sam', password: 'abc' })).rejects.toThrow(/8 characters/);
  });
  it('removing a password needs the current one, then the profile has none', async () => {
    const db = openDb(':memory:');
    const p = await make(db, 'Andres');
    await expect(removePassword(db, p.id, 'wrong password')).rejects.toThrow(/not right/);
    await removePassword(db, p.id, 'password123');
    expect((await listProfiles(db))[0].hasPassword).toBe(false);
  });
  it('a password can be added later, but not over an existing one', async () => {
    const db = openDb(':memory:');
    const p = await createProfile(db, { name: 'Sister', password: '' });
    await addPassword(db, p.id, 'a new secret');
    expect(await verifyLogin(db, p.id, 'a new secret')).toBe(true);
    expect((await listProfiles(db))[0].hasPassword).toBe(true);
    await expect(addPassword(db, p.id, 'another one!')).rejects.toThrow(/already/);
  });
});

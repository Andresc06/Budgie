import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile, AppError } from '@/lib/db/repo/profiles';
import { addCategory, listCategories } from '@/lib/db/repo/setup';
import { createAccount } from '@/lib/db/repo/accounts';
import { createTransaction, listTransactions } from '@/lib/db/repo/transactions';
import { addRule, deleteRule, listRules } from '@/lib/db/repo/rules';
import { saveStatement, getStatement, listStatements, addStatementToLedger, discardStatement, knownFingerprints, ledgerDateAmounts } from '@/lib/db/repo/statements';
import { processStatement } from '@/lib/import/process';
import type { Extraction, ExtractedTx } from '@/lib/import/types';

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: 'password123' });
  const b = await createProfile(db, { name: 'Sister', password: 'password123' });
  for (const p of [a, b]) for (const [g, s] of [['Expenses', 'Groceries'], ['Expenses', 'Gas'], ['Expenses', 'Others'], ['Bills', 'Spotify']] as const) await addCategory(db, p.id, g, s);
  const chase = await createAccount(db, a.id, { name: 'Chase Credito', type: 'credit', bank: 'Chase', importPdfs: true });
  return { db, a, b, chase };
};

const tx = (over: Partial<ExtractedTx>): ExtractedTx => ({ date: '2026-09-02', raw_description: 'SHELL OIL', description: 'Shell', amount: 38.1, kind: 'purchase', category: 'Expenses', subcategory: 'Gas', confident: true, ...over });
const extraction = (transactions: ExtractedTx[]): Extraction => ({
  bank: 'Chase', account_last4: '1234', statement_period: { start: '2026-08-15', end: '2026-09-14' },
  statement_totals: { purchases: null, payments_credits: null, fees: null, interest: null },
  balance: { new_balance: 642.18, minimum_payment_due: 35, payment_due_date: '2026-10-04', credit_limit: 3000 }, transactions,
});

/** Processes an extraction the way the importer does, then saves it for review. */
const save = async (db: ReturnType<typeof openDb>, profileId: number, transactions: ExtractedTx[], fileName = 'sep.pdf') => {
  const x = extraction(transactions);
  const result = processStatement(x, {
    categories: await listCategories(db, profileId), rules: await listRules(db, profileId), accounts: await db.prepare('SELECT 1').get() ? [{ id: 1, name: 'Chase Credito', type: 'credit', bank: 'Chase', last4: null, creditLimitCents: null, importPdfs: true, archived: false }] : [],
    knownFingerprints: await knownFingerprints(db, profileId), ledgerDateAmounts: new Map(),
  });
  return await saveStatement(db, profileId, { fileName, extraction: x, result, usage: { inputTokens: 1000, outputTokens: 500 } });
};

describe('saving a statement for review', () => {
  it('stores the summary, the due date and balances in cents, and the rows', async () => {
    const { db, a } = await setup();
    const id = await save(db, a.id, [tx({}), tx({ date: '2026-09-03', raw_description: 'SPOTIFY', description: 'Spotify', amount: 10.28, category: 'Bills', subcategory: 'Spotify' })]);
    const s = (await getStatement(db, a.id, id))!;
    expect(s).toMatchObject({ fileName: 'sep.pdf', bank: 'Chase', periodStart: '2026-08-15', periodEnd: '2026-09-14', status: 'review', newBalanceCents: 64218, minimumDueCents: 3500, dueDate: '2026-10-04', creditLimitCents: 300000, inputTokens: 1000, outputTokens: 500 });
    expect(s.rows).toHaveLength(2);
    expect(s.rows[0]).toMatchObject({ description: 'Shell', amountCents: 3810, grp: 'Expenses', sub: 'Gas' });
  });
  it('lists statements newest first, and only the ones waiting when asked', async () => {
    const { db, a } = await setup();
    const one = await save(db, a.id, [tx({})], 'one.pdf');
    const two = await save(db, a.id, [tx({ amount: 5, raw_description: 'X' })], 'two.pdf');
    await addStatementToLedger(db, a.id, one, []);
    expect((await listStatements(db, a.id)).map((s) => s.fileName)).toEqual(['two.pdf', 'one.pdf']);
    expect((await listStatements(db, a.id, { status: 'review' })).map((s) => s.id)).toEqual([two]);
  });
});

describe('adding a statement to your transactions', () => {
  it('adds the ticked rows with their account, source and fingerprint, and clears the review rows', async () => {
    const { db, a, chase } = await setup();
    const id = await save(db, a.id, [tx({}), tx({ date: '2026-09-04', raw_description: 'COSTCO', description: 'Costco', amount: 90, category: 'Expenses', subcategory: 'Groceries' })]);
    const s = (await getStatement(db, a.id, id))!;
    const r = await addStatementToLedger(db, a.id, id, [{ id: s.rows[0].id, include: false, grp: s.rows[0].grp, sub: s.rows[0].sub }, { id: s.rows[1].id, include: true, grp: 'Expenses', sub: 'Groceries' }]);
    expect(r).toEqual({ added: 1, skippedDuplicates: 0, excluded: 1 });
    const rows = await listTransactions(db, a.id, {});
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ description: 'Costco', amountCents: 9000, source: 'pdf', accountId: chase.id });
    expect(await db.prepare('SELECT statement_id, fingerprint FROM transactions').get()).toEqual({ statement_id: id, fingerprint: expect.stringMatching(/^pdf:/) });
    expect(await getStatement(db, a.id, id)).toMatchObject({ status: 'added', rowsAdded: 1, rows: [] });
  });
  it('uses the category you changed in review', async () => {
    const { db, a } = await setup();
    const id = await save(db, a.id, [tx({})]);
    const row = (await getStatement(db, a.id, id))!.rows[0];
    await addStatementToLedger(db, a.id, id, [{ id: row.id, include: true, grp: 'Bills', sub: 'Spotify' }]);
    expect((await listTransactions(db, a.id, {}))[0]).toMatchObject({ grp: 'Bills', sub: 'Spotify' });
  });
  it('is all or nothing: a category that is not in your list adds nothing', async () => {
    const { db, a } = await setup();
    const id = await save(db, a.id, [tx({}), tx({ raw_description: 'B', amount: 1 })]);
    const rows = (await getStatement(db, a.id, id))!.rows;
    await expect(addStatementToLedger(db, a.id, id, [{ id: rows[0].id, include: true, grp: 'Expenses', sub: 'Gas' }, { id: rows[1].id, include: true, grp: 'Expenses', sub: 'Nope' }])).rejects.toThrow(AppError);
    expect(await listTransactions(db, a.id, {})).toHaveLength(0);
    expect((await getStatement(db, a.id, id))!.status).toBe('review');
  });
  it('lets a row go in without a category, to sort out later', async () => {
    const { db, a } = await setup();
    const id = await save(db, a.id, [tx({})]);
    const row = (await getStatement(db, a.id, id))!.rows[0];
    await addStatementToLedger(db, a.id, id, [{ id: row.id, include: true, grp: null, sub: '' }]);
    expect((await listTransactions(db, a.id, {}))[0].grp).toBeNull();
  });
  it('skips a row you already have (same date, category, subcategory, amount and description), one for one', async () => {
    const { db, a } = await setup();
    await createTransaction(db, a.id, { date: '2026-09-06', grp: 'Expenses', sub: 'Others', amountCents: 1245, description: 'chipotle' });
    const same = { date: '2026-09-06', raw_description: 'CHIPOTLE 2231', description: 'Chipotle', amount: 12.45, category: 'Expenses' as const, subcategory: 'Others' };
    const id = await save(db, a.id, [tx(same), tx(same)]);
    const rows = (await getStatement(db, a.id, id))!.rows;
    const r = await addStatementToLedger(db, a.id, id, rows.map((x) => ({ id: x.id, include: true, grp: x.grp, sub: x.sub })));
    expect(r).toMatchObject({ added: 1, skippedDuplicates: 1 });
    expect(await listTransactions(db, a.id, { q: 'chipotle' })).toHaveLength(2);
  });
  it('cannot be added twice', async () => {
    const { db, a } = await setup();
    const id = await save(db, a.id, [tx({})]);
    await addStatementToLedger(db, a.id, id, []);
    await expect(addStatementToLedger(db, a.id, id, [])).rejects.toThrow(/already/);
  });
});

describe('discarding', () => {
  it('removes the rows and lets the same PDF be imported again', async () => {
    const { db, a } = await setup();
    const id = await save(db, a.id, [tx({})]);
    expect((await knownFingerprints(db, a.id)).size).toBe(1);
    await discardStatement(db, a.id, id);
    expect(await getStatement(db, a.id, id)).toMatchObject({ status: 'discarded', rows: [] });
    expect((await knownFingerprints(db, a.id)).size).toBe(0);
  });
});

describe('remembering what was imported', () => {
  it('knows fingerprints from your transactions and from statements waiting in review', async () => {
    const { db, a } = await setup();
    const one = await save(db, a.id, [tx({})]);
    await addStatementToLedger(db, a.id, one, []);
    await save(db, a.id, [tx({ raw_description: 'OTHER', amount: 7 })]);
    expect((await knownFingerprints(db, a.id)).size).toBe(2);
  });
  it('maps date and amount to a description for the possible-duplicate hint', async () => {
    const { db, a } = await setup();
    await createTransaction(db, a.id, { date: '2026-09-02', grp: 'Expenses', sub: 'Gas', amountCents: 3810, description: 'Shell' });
    expect((await ledgerDateAmounts(db, a.id, '2026-08-01', '2026-09-30')).get('2026-09-02|3810')).toBe('Shell');
  });
});

describe('profiles cannot touch each other’s statements', () => {
  it('hides, refuses to add and refuses to discard another profile’s statement', async () => {
    const { db, a, b } = await setup();
    const id = await save(db, a.id, [tx({})]);
    expect(await getStatement(db, b.id, id)).toBeUndefined();
    expect(await listStatements(db, b.id)).toHaveLength(0);
    await expect(addStatementToLedger(db, b.id, id, [])).rejects.toThrow(/not found/i);
    await expect(discardStatement(db, b.id, id)).rejects.toThrow(/not found/i);
    expect((await knownFingerprints(db, b.id)).size).toBe(0);
  });
});

describe('rules', () => {
  it('adds, lists and deletes a rule, for one profile only', async () => {
    const { db, a, b } = await setup();
    await addRule(db, a.id, { contains: ' SPOTIFY ', grp: 'Bills', sub: 'Spotify' });
    expect(await listRules(db, a.id)).toEqual([expect.objectContaining({ contains: 'SPOTIFY', grp: 'Bills', sub: 'Spotify' })]);
    expect(await listRules(db, b.id)).toHaveLength(0);
    await expect(deleteRule(db, b.id, (await listRules(db, a.id))[0].id)).rejects.toThrow(/not found/i);
    await deleteRule(db, a.id, (await listRules(db, a.id))[0].id);
    expect(await listRules(db, a.id)).toHaveLength(0);
  });
  it('asks for text, a category from your list, and refuses a duplicate', async () => {
    const { db, a } = await setup();
    await expect(addRule(db, a.id, { contains: '  ', grp: 'Bills', sub: 'Spotify' })).rejects.toThrow(/text/i);
    await expect(addRule(db, a.id, { contains: 'x', grp: 'Bills', sub: 'Nope' })).rejects.toThrow(/subcategory/i);
    await addRule(db, a.id, { contains: 'Spotify', grp: 'Bills', sub: 'Spotify' });
    await expect(addRule(db, a.id, { contains: 'SPOTIFY', grp: 'Bills', sub: 'Spotify' })).rejects.toThrow(AppError);
  });
});

describe('rules and imports that split automatically', () => {
  it('a rule can say "split equally with" someone, and it is checked to be a real other profile', async () => {
    const { db, a, b } = await setup();
    await addRule(db, a.id, { contains: 'NETFLIX', grp: 'Bills', sub: 'Spotify', splitWithId: b.id });
    expect((await listRules(db, a.id))[0]).toMatchObject({ contains: 'NETFLIX', splitWithId: b.id });
    await expect(addRule(db, a.id, { contains: 'X', grp: 'Bills', sub: 'Spotify', splitWithId: a.id })).rejects.toThrow(/yourself/i);
    await expect(addRule(db, a.id, { contains: 'Y', grp: 'Bills', sub: 'Spotify', splitWithId: 999 })).rejects.toThrow(/profile/i);
  });
  it('a statement row that matches such a rule is suggested as split, and adding it creates the split', async () => {
    const { db, a, b } = await setup();
    await addRule(db, a.id, { contains: 'spotify', grp: 'Bills', sub: 'Spotify', splitWithId: b.id });
    const id = await save(db, a.id, [tx({ raw_description: 'SPOTIFY USA', description: 'Spotify', amount: 12.99, category: 'Bills', subcategory: 'Spotify' })]);
    const row = (await getStatement(db, a.id, id))!.rows[0];
    expect(row.splitWithId).toBe(b.id);
    await addStatementToLedger(db, a.id, id, [{ id: row.id, include: true, grp: row.grp, sub: row.sub, splitWithId: row.splitWithId }]);
    const mine = (await listTransactions(db, a.id, {}))[0];
    expect(mine).toMatchObject({ amountCents: 1299, otherShareCents: 649 });
    expect((await listTransactions(db, b.id, {}))[0]).toMatchObject({ amountCents: 649, source: 'shared' });
  });
  it('you can untick the split in review, or split a row that had no rule', async () => {
    const { db, a, b } = await setup();
    await addRule(db, a.id, { contains: 'spotify', grp: 'Bills', sub: 'Spotify', splitWithId: b.id });
    const id = await save(db, a.id, [tx({ raw_description: 'SPOTIFY USA', description: 'Spotify', amount: 12.99, category: 'Bills', subcategory: 'Spotify' }), tx({})]);
    const rows = (await getStatement(db, a.id, id))!.rows;
    await addStatementToLedger(db, a.id, id, [{ id: rows[0].id, include: true, grp: rows[0].grp, sub: rows[0].sub, splitWithId: null }, { id: rows[1].id, include: true, grp: rows[1].grp, sub: rows[1].sub, splitWithId: b.id }]);
    const all = await listTransactions(db, a.id, {});
    expect(all.find((t) => t.description === 'Spotify')!.otherShareCents).toBe(0);
    expect(all.find((t) => t.description === 'Shell')!.otherShareCents).toBe(1905);
  });
  it('a row skipped as a duplicate is not split', async () => {
    const { db, a, b } = await setup();
    await createTransaction(db, a.id, { date: '2026-09-02', grp: 'Expenses', sub: 'Gas', amountCents: 3810, description: 'shell' });
    const id = await save(db, a.id, [tx({})]);
    const row = (await getStatement(db, a.id, id))!.rows[0];
    await addStatementToLedger(db, a.id, id, [{ id: row.id, include: true, grp: row.grp, sub: row.sub, splitWithId: b.id }]);
    expect(await listTransactions(db, b.id, {})).toHaveLength(0);
  });
});

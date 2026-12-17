import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createAccount, getAccount } from '@/lib/db/repo/accounts';
import { addRule } from '@/lib/db/repo/rules';
import { createTransaction, listTransactions } from '@/lib/db/repo/transactions';
import { addStatementToLedger, getStatement } from '@/lib/db/repo/statements';
import { classify, runCsvImport } from '@/lib/import/csv-pipeline';

const FILE = `Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit
2026-11-29,2026-11-30,1234,AMAZON PRIME*AB1,Other Services,7.57,
2026-11-28,2026-11-30,1234,TARGET T-2409,Merchandise,33.09,
2026-11-27,2026-11-28,1234,CAPITAL ONE MOBILE PYMT,Payment/Credit,,100.00
2026-11-26,2026-11-27,1234,RETURN TARGET,Merchandise,,12.50
2026-11-25,2026-11-26,1234,PURCHASE INTEREST CHARGE,Fee,2.10,
`;

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: '' });
  const b = await createProfile(db, { name: 'Sister', password: '' });
  for (const [g, s] of [['Expenses', 'Shopping'], ['Expenses', 'Others'], ['Expenses', 'Subscriptions']] as const) await addCategory(db, a.id, g, s);
  const acct = await createAccount(db, a.id, { name: 'Capital One Credit', type: 'credit', bank: 'Capital One', last4: '1234' });
  return { db, a, b, acct };
};

describe('classify', () => {
  it('recognizes card payments, refunds, interest and fees', () => {
    expect(classify('AUTOPAY PAYMENT - THANK YOU', -58269)).toBe('payment');
    expect(classify('CAPITAL ONE MOBILE PYMT', -10000)).toBe('payment');
    expect(classify('RETURN TARGET', -1250)).toBe('refund');
    expect(classify('PURCHASE INTEREST CHARGE', 210)).toBe('interest');
    expect(classify('LATE FEE', 3500)).toBe('fee');
    expect(classify('TARGET', 3309)).toBe('purchase');
    expect(classify('PAYMENT PROCESSING CAFE', 800)).toBe('purchase'); // a charge is never a card payment
  });
});

describe('runCsvImport', () => {
  it('reads a file into the review step for the chosen account, leaving payments unticked-able and refunds negative', async () => {
    const { db, a, acct } = await setup();
    const [r] = await runCsvImport(db, a.id, acct.id, [{ name: 'a.csv', text: FILE }]);
    expect(r).toMatchObject({ ok: true, rows: 5, duplicates: 0, payments: 1, costUsd: 0 });
    const st = (await getStatement(db, a.id, (r as { statementId: number }).statementId))!;
    expect(st).toMatchObject({ source: 'csv', accountId: acct.id, status: 'review', periodStart: '2026-11-26', periodEnd: '2026-11-30' });
    expect(st.rows.map((x) => [x.kind, x.amountCents])).toEqual([['purchase', 757], ['purchase', 3309], ['payment', -10000], ['refund', -1250], ['interest', 210]]);
    expect(st.rows[4]).toMatchObject({ grp: 'Expenses', sub: 'Others' }); // interest goes to the fee category
    expect(st.rows[0].note).toMatch(/Pick a category/);
  });

  it('fills categories from your rules and from merchants you categorized before', async () => {
    const { db, a, acct } = await setup();
    await addRule(db, a.id, { contains: 'amazon prime', grp: 'Expenses', sub: 'Subscriptions' });
    await createTransaction(db, a.id, { date: '2026-10-01', grp: 'Expenses', sub: 'Shopping', amountCents: 1000, description: 'TARGET T-2409', rawDescription: 'TARGET T-2409' });
    const [r] = await runCsvImport(db, a.id, acct.id, [{ name: 'a.csv', text: FILE }]);
    const st = (await getStatement(db, a.id, (r as { statementId: number }).statementId))!;
    expect(st.rows[0]).toMatchObject({ grp: 'Expenses', sub: 'Subscriptions' });
    expect(st.rows[1]).toMatchObject({ grp: 'Expenses', sub: 'Shopping' });
  });

  it('adds the ticked rows as transactions in the account, marked as from a bank file; importing again adds nothing', async () => {
    const { db, a, acct } = await setup();
    const [r] = await runCsvImport(db, a.id, acct.id, [{ name: 'a.csv', text: FILE }]);
    const id = (r as { statementId: number }).statementId;
    const st = (await getStatement(db, a.id, id))!;
    const edits = st.rows.map((x) => ({ id: x.id, include: x.kind !== 'payment', grp: x.grp ?? ('Expenses' as const), sub: x.grp ? x.sub : 'Shopping', splitWithId: null }));
    expect(await addStatementToLedger(db, a.id, id, edits)).toMatchObject({ added: 4, excluded: 1 });
    const tx = await listTransactions(db, a.id, {});
    expect(tx).toHaveLength(4);
    expect(tx.every((t) => t.source === 'csv' && t.accountId === acct.id)).toBe(true);
    const [again] = await runCsvImport(db, a.id, acct.id, [{ name: 'a.csv', text: FILE }]);
    // only the payment (never added) is still new; everything you added is recognized
    expect(again).toMatchObject({ ok: true, rows: 1, duplicates: 4 });
  });

  it('an overlapping download only brings the new rows', async () => {
    const { db, a, acct } = await setup();
    const [r] = await runCsvImport(db, a.id, acct.id, [{ name: 'a.csv', text: FILE }]);
    const id = (r as { statementId: number }).statementId;
    const st = (await getStatement(db, a.id, id))!;
    await addStatementToLedger(db, a.id, id, st.rows.map((x) => ({ id: x.id, include: true, grp: x.grp ?? 'Expenses', sub: x.grp ? x.sub : 'Shopping', splitWithId: null })));
    const more = FILE + '2026-11-30,2026-12-01,1234,NEW STORE,Merchandise,9.99,\n';
    expect((await runCsvImport(db, a.id, acct.id, [{ name: 'b.csv', text: more }]))[0]).toMatchObject({ ok: true, rows: 1, duplicates: 5 });
  });

  it('warns when the file is for a different card than the account', async () => {
    const { db, a, acct } = await setup();
    const [r] = await runCsvImport(db, a.id, acct.id, [{ name: 'a.csv', text: FILE.replaceAll(',1234,', ',9999,') }]);
    expect((r as { warnings: string[] }).warnings.join(' ')).toMatch(/ending 9999.*ends in 1234/);
  });

  it('explains an unrecognized file, and remembers a mapping you choose for that account', async () => {
    const { db, a, acct } = await setup();
    const odd = 'When,What,How much\n2026-11-01,TEA,3.00\n2026-11-02,COFFEE,4.00\n';
    const [bad] = await runCsvImport(db, a.id, acct.id, [{ name: 'odd.csv', text: odd }]);
    expect(bad).toMatchObject({ ok: false });
    expect((bad as { error: string }).error).toMatch(/When, What, How much/);
    const mapping = { date: 'When', description: 'What', amount: 'How much' };
    expect((await runCsvImport(db, a.id, acct.id, [{ name: 'odd.csv', text: odd }], { mapping }))[0]).toMatchObject({ ok: true, rows: 2 });
    expect((await getAccount(db, a.id, acct.id))!.csvMapping).toEqual(mapping);
    // next time no choice is needed (a later file with the same columns)
    expect((await runCsvImport(db, a.id, acct.id, [{ name: 'odd2.csv', text: odd + '2026-11-03,JUICE,2.00\n' }]))[0]).toMatchObject({ ok: true, rows: 1, duplicates: 2 });
  });

  it('refuses an account that is not yours', async () => {
    const { db, a, b } = await setup();
    const hers = await createAccount(db, b.id, { name: 'Hers', type: 'credit' });
    await expect(runCsvImport(db, a.id, hers.id, [{ name: 'a.csv', text: FILE }])).rejects.toThrow();
  });
});

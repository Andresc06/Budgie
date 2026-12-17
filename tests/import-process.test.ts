import { describe, it, expect } from 'vitest';
import { processStatement, matchRule, type ProcessContext } from '@/lib/import/process';
import type { Extraction, ExtractedTx } from '@/lib/import/types';
import type { CategoryMap } from '@/lib/db/repo/setup';
import type { Account } from '@/lib/db/repo/accounts';

const categories: CategoryMap = {
  Income: ['Paycheck'],
  Expenses: ['Groceries', 'Eating Out', 'Amazon', 'Gas', 'Others'],
  Bills: ['Spotify'],
  Savings: [], Investments: [], Debts: [],
};
const acct = (id: number, name: string, bank: string | null, last4: string | null = null, importPdfs = true): Account =>
  ({ id, name, type: 'credit', bank, last4, creditLimitCents: null, importPdfs, archived: false });

const tx = (over: Partial<ExtractedTx>): ExtractedTx => ({
  date: '2026-09-02', raw_description: 'SHELL OIL 5744', description: 'Shell', amount: 38.1, kind: 'purchase',
  category: 'Expenses', subcategory: 'Gas', confident: true, ...over,
});
const statement = (transactions: ExtractedTx[], over: Partial<Extraction> = {}): Extraction => ({
  bank: 'Chase', account_last4: null, statement_period: { start: '2026-08-15', end: '2026-09-14' },
  statement_totals: { purchases: null, payments_credits: null, fees: null, interest: null },
  balance: { new_balance: null, minimum_payment_due: null, payment_due_date: null, credit_limit: null },
  transactions, ...over,
});
const ctx = (over: Partial<ProcessContext> = {}): ProcessContext => ({
  categories, rules: [], accounts: [acct(1, 'Chase Credito', 'Chase')], knownFingerprints: new Set(), ledgerDateAmounts: new Map(), ...over,
});

describe('which rows are kept', () => {
  it('skips card payments and counts them', () => {
    const r = processStatement(statement([tx({}), tx({ kind: 'payment', amount: -400, raw_description: 'AUTOPAY' })]), ctx());
    expect(r.rows).toHaveLength(1);
    expect(r.payments).toBe(1);
  });
  it('makes refunds negative, under the original category', () => {
    const r = processStatement(statement([tx({ kind: 'refund', amount: 31.99, category: 'Expenses', subcategory: 'Amazon' })]), ctx());
    expect(r.rows[0]).toMatchObject({ amountCents: -3199, grp: 'Expenses', sub: 'Amazon' });
  });
  it('flags a credit that is not a refund (rewards, statement credits)', () => {
    const r = processStatement(statement([tx({ kind: 'other_credit', amount: 5.2 })]), ctx());
    expect(r.rows[0].amountCents).toBe(-520);
    expect(r.rows[0].note).toMatch(/credit or reward/);
  });
  it('flags a negative purchase', () => {
    expect(processStatement(statement([tx({ amount: -5 })]), ctx()).rows[0].note).toMatch(/negative purchase/);
  });
  it('rounds amounts to whole cents', () => {
    expect(processStatement(statement([tx({ amount: 12.449999999 })]), ctx()).rows[0].amountCents).toBe(1245);
  });
});

describe('categories', () => {
  it('sends fees and interest to Expenses / Others, even if Claude chose differently', () => {
    const r = processStatement(statement([tx({ kind: 'interest', category: 'Expenses', subcategory: 'Groceries', confident: false })]), ctx());
    expect(r.rows[0]).toMatchObject({ grp: 'Expenses', sub: 'Others' });
    expect(r.rows[0].note).toBe('');
  });
  it('lets your own rule beat Claude, matching capitals and spacing loosely', () => {
    const r = processStatement(statement([tx({ raw_description: 'SPOTIFY  USA', description: 'Spotify', category: 'Expenses', subcategory: 'Others' })]),
      ctx({ rules: [{ id: 1, contains: 'spotify usa', grp: 'Bills', sub: 'Spotify' }] }));
    expect(r.rows[0]).toMatchObject({ grp: 'Bills', sub: 'Spotify', note: '' });
  });
  it('prefers the longest matching rule', () => {
    const rules = [{ id: 1, contains: 'amazon', grp: 'Expenses' as const, sub: 'Amazon' }, { id: 2, contains: 'amazon prime', grp: 'Expenses' as const, sub: 'Others' }];
    expect(matchRule(rules, 'AMAZON PRIME*2B7')?.sub).toBe('Others');
    expect(matchRule(rules, 'AMAZON MKTPLACE')?.sub).toBe('Amazon');
    expect(matchRule(rules, 'COSTCO')).toBeNull();
  });
  it('notes when Claude was unsure', () => {
    expect(processStatement(statement([tx({ confident: false })]), ctx()).rows[0].note).toMatch(/unsure/);
  });
  it('leaves a category that is not in your list empty and says so', () => {
    const r = processStatement(statement([tx({ category: 'Expenses', subcategory: 'Pets' })]), ctx());
    expect(r.rows[0]).toMatchObject({ grp: null, sub: '' });
    expect(r.rows[0].note).toMatch(/not in your list/);
  });
});

describe('duplicates', () => {
  const two = [tx({ date: '2026-09-06', raw_description: 'CHIPOTLE 2231', amount: 12.45 }), tx({ date: '2026-09-06', raw_description: 'CHIPOTLE 2231', amount: 12.45 })];
  it('keeps two identical charges on the same day', () => {
    const r = processStatement(statement(two), ctx());
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0].fingerprint).not.toBe(r.rows[1].fingerprint);
  });
  it('adds nothing when the same statement is processed again', () => {
    const c = ctx();
    processStatement(statement(two), c);
    const again = processStatement(statement(two), c);
    expect(again.rows).toHaveLength(0);
    expect(again.duplicates).toBe(2);
  });
  it('skips rows whose fingerprint is already known from the ledger', () => {
    const first = processStatement(statement([tx({})]), ctx());
    const known = new Set([first.rows[0].fingerprint]);
    expect(processStatement(statement([tx({})]), ctx({ knownFingerprints: known })).duplicates).toBe(1);
  });
  it('notes a possible duplicate when you already typed a charge with the same date and amount', () => {
    const r = processStatement(statement([tx({ date: '2026-09-02', amount: 38.1 })]), ctx({ ledgerDateAmounts: new Map([['2026-09-02|3810', 'Shell']]) }));
    expect(r.rows[0].note).toMatch(/possible duplicate of “Shell”/);
  });
});

describe('the account', () => {
  it('uses the one account that matches the bank', () => {
    expect(processStatement(statement([tx({})]), ctx()).accountId).toBe(1);
  });
  it('uses the last 4 digits to choose between two cards from the same bank', () => {
    const accounts = [acct(1, 'Chase Credito', 'Chase', '1111'), acct(2, 'Chase Freedom', 'Chase', '2222')];
    expect(processStatement(statement([tx({})], { account_last4: '2222' }), ctx({ accounts })).accountId).toBe(2);
  });
  it('leaves the account empty and warns when it cannot tell which card', () => {
    const accounts = [acct(1, 'Chase Credito', 'Chase', '1111'), acct(2, 'Chase Freedom', 'Chase', '2222')];
    const r = processStatement(statement([tx({})]), ctx({ accounts }));
    expect(r.accountId).toBeNull();
    expect(r.warnings.join(' ')).toMatch(/which Chase account/);
  });
  it('warns when there is no account for that bank', () => {
    const r = processStatement(statement([tx({})], { bank: 'Capital One' }), ctx());
    expect(r.accountId).toBeNull();
    expect(r.warnings.join(' ')).toMatch(/No account is set up for Capital One/);
  });
  it('ignores accounts that do not import PDFs or are archived', () => {
    const accounts = [acct(1, 'Debito Chase', 'Chase', null, false)];
    expect(processStatement(statement([tx({})]), ctx({ accounts })).accountId).toBeNull();
  });
});

describe('checking against the statement’s own totals', () => {
  const sample = statement(
    [tx({ amount: 190.95 - 12.34 }), tx({ kind: 'interest', amount: 12.34 }), tx({ kind: 'payment', amount: -400 }), tx({ kind: 'refund', amount: -31.99 })],
    { statement_totals: { purchases: 190.95 - 12.34 + 0, payments_credits: 431.99, fees: null, interest: 12.34 } },
  );
  it('has no warning when the rows add up', () => {
    expect(processStatement(sample, ctx()).warnings).toEqual([]);
  });
  it('warns when charges do not add up', () => {
    const r = processStatement({ ...sample, statement_totals: { ...sample.statement_totals, purchases: 500 } }, ctx());
    expect(r.warnings.join(' ')).toMatch(/Charges: the statement shows 512\.34 but the rows add up to 190\.95/);
  });
  it('warns when payments and credits do not add up', () => {
    const r = processStatement({ ...sample, statement_totals: { ...sample.statement_totals, payments_credits: 10 } }, ctx());
    expect(r.warnings.join(' ')).toMatch(/Payments\/credits/);
  });
});

describe('tidying and dates', () => {
  it('cleans the description and falls back to the printed text', () => {
    expect(processStatement(statement([tx({ description: '  Whole   Foods  ' })]), ctx()).rows[0].description).toBe('Whole Foods');
    expect(processStatement(statement([tx({ description: '', raw_description: 'RAW TEXT' })]), ctx()).rows[0].description).toBe('RAW TEXT');
  });
  it('uses the end of the statement period when a date cannot be read, and flags it', () => {
    const r = processStatement(statement([tx({ date: 'Sept 2' })]), ctx());
    expect(r.rows[0].date).toBe('2026-09-14');
    expect(r.rows[0].note).toMatch(/date/i);
  });
});

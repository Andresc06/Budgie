import { describe, it, expect } from 'vitest';
import { parseWorkbook } from '@/lib/xlsx/parse';
import { makeWorkbook } from './fixtures/workbook';

const parsed = parseWorkbook(makeWorkbook());
const tx = (tab: string, row: number) => parsed.transactions.find((t) => t.tab === tab && t.row === row)!;

describe('reading a Budget workbook: setup', () => {
  it('reads the budget year', () => {
    expect(parsed.year).toBe(2026);
  });
  it('reads categories exactly as written, including a trailing space', () => {
    const c = Object.fromEntries(parsed.categories.map((g) => [g.grp, g.subs]));
    expect(c.Income).toEqual(['Bonus', 'Paycheck 1']);
    expect(c.Savings).toEqual(['Emergency', 'Ahorros ']);
    expect(c.Investments).toEqual([]);
    expect(c.Debts).toEqual([]);
  });
  it('turns the payment methods into accounts with a guessed type and bank', () => {
    const a = Object.fromEntries(parsed.accounts.map((x) => [x.name, x]));
    expect(parsed.accounts).toHaveLength(8);
    expect(a['Cash']).toMatchObject({ type: 'cash' });
    expect(a['Quicksilver']).toMatchObject({ type: 'credit', bank: 'Capital One', importPdfs: true });
    expect(a['Amex']).toMatchObject({ type: 'credit', bank: 'American Express', importPdfs: true });
    expect(a['Chase Credito']).toMatchObject({ type: 'credit', bank: 'Chase' });
    expect(a['Debito BofA']).toMatchObject({ type: 'checking', bank: 'Bank of America', importPdfs: false });
  });
  it('reads bills with due day and amount, and skips empty template rows', () => {
    expect(parsed.bills).toEqual([
      { name: 'Rent', cycle: 'Monthly', dueDay: 30, amountCents: 115400 },
      { name: 'Spotify', cycle: 'Monthly', dueDay: 21, amountCents: 1000 },
      { name: 'Gym', cycle: 'Monthly', dueDay: 1, amountCents: null },
    ]);
  });
  it('reads savings goals with their goal, starting amount and monthly amount', () => {
    expect(parsed.goals[0]).toEqual({ name: 'Emergency', targetCents: 1000000, startingCents: 695736, monthlyCents: 30000, notes: '' });
    expect(parsed.goals[1]).toMatchObject({ name: 'Ahorros ', targetCents: null, startingCents: 0 });
  });
  it('reads debts', () => {
    expect(parsed.debts).toEqual([{ name: 'Car loan', balanceCents: 500000, dueDay: 12, minPaymentCents: 15000, interest: '5%', notes: 'Honda' }]);
  });
  it('reads planned amounts from the six blocks of a month tab, including names that are formulas', () => {
    const jan = parsed.budgets.filter((b) => b.month === '2026-01');
    expect(jan).toContainEqual({ month: '2026-01', grp: 'Income', sub: 'Paycheck 1', plannedCents: 200000 });
    expect(jan).toContainEqual({ month: '2026-01', grp: 'Expenses', sub: 'Groceries', plannedCents: 40000 });
    expect(jan).toContainEqual({ month: '2026-01', grp: 'Expenses', sub: 'Gas', plannedCents: 15000 });
    expect(jan).toContainEqual({ month: '2026-01', grp: 'Bills', sub: 'Rent', plannedCents: 115400 });
    expect(jan).toContainEqual({ month: '2026-01', grp: 'Savings', sub: 'Emergency', plannedCents: 30000 });
    expect(jan).toHaveLength(5);
  });
});

describe('reading a Budget workbook: transactions', () => {
  it('reads a normal row', () => {
    expect(tx('JAN', 72)).toMatchObject({ date: '2026-01-03', grp: 'Expenses', sub: 'Groceries', amountCents: 4817, description: "Trader Joe's", account: 'Chase Credito', issues: [] });
  });
  it('keeps two identical purchases as two rows', () => {
    expect(tx('JAN', 72).amountCents).toBe(tx('JAN', 73).amountCents);
    expect(parsed.transactions.filter((t) => t.description === "Trader Joe's")).toHaveLength(2);
  });
  it('skips rows that hold no data, such as leftover formulas', () => {
    expect(parsed.transactions.find((t) => t.row === 78)).toBeUndefined();
  });
  it('keeps a row with no date by placing it on the 1st of its tab and flagging it', () => {
    expect(tx('JAN', 74)).toMatchObject({ date: '2026-01-01', amountCents: 18937, issues: expect.arrayContaining(['missing-date', 'uncategorized']) });
  });
  it('keeps a row with no category as uncategorized', () => {
    expect(tx('JAN', 75)).toMatchObject({ grp: null, sub: '', description: 'WGU', issues: ['uncategorized'] });
  });
  it('keeps the date as typed when it falls in a different month than its tab, and flags it', () => {
    expect(tx('JAN', 76)).toMatchObject({ date: '2026-02-01', description: 'cava', issues: ['off-tab'] });
  });
  it('keeps a Bills row with no subcategory and flags it', () => {
    expect(tx('JAN', 77)).toMatchObject({ grp: 'Bills', sub: '', issues: ['missing-sub'] });
  });
  it('keeps refunds negative', () => {
    expect(tx('JAN', 79).amountCents).toBe(-1899);
  });
  it('flags a subcategory that is not in the list', () => {
    expect(tx('JAN', 79).issues).toContain('unknown-sub');
  });
  it('matches a subcategory that only differs by a trailing space to the real one', () => {
    expect(tx('JAN', 80)).toMatchObject({ sub: 'Ahorros ', issues: [] });
  });
  it('reads rows from every month tab, in tab order then row order', () => {
    expect(parsed.transactions.map((t) => `${t.tab}${t.row}`)).toEqual(['JAN71', 'JAN72', 'JAN73', 'JAN74', 'JAN75', 'JAN76', 'JAN77', 'JAN79', 'JAN80', 'FEB71']);
  });
  it('writes a plain-language note for each problem so nothing is silently changed', () => {
    const notes = parsed.notes.join('\n');
    expect(notes).toMatch(/JAN row 74.*no date/i);
    expect(notes).toMatch(/JAN row 76.*February/i);
    expect(notes).toMatch(/JAN row 77.*subcategory/i);
    expect(notes).toMatch(/JAN row 79.*Mystery/);
  });
});

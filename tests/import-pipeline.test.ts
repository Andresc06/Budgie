import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createAccount } from '@/lib/db/repo/accounts';
import { listTransactions } from '@/lib/db/repo/transactions';
import { getStatement, addStatementToLedger, listStatements } from '@/lib/db/repo/statements';
import { runImport } from '@/lib/import/pipeline';
import { ClaudeApiError, type ClaudeClient, type ClaudeMessage } from '@/lib/import/claude';
import type { Extraction } from '@/lib/import/types';

const SAMPLE: Extraction = {
  bank: 'Chase', account_last4: null, statement_period: { start: '2026-08-15', end: '2026-09-14' },
  statement_totals: { purchases: 190.95, payments_credits: 431.99, fees: null, interest: 12.34 },
  balance: { new_balance: 642.18, minimum_payment_due: 35, payment_due_date: '2026-10-04', credit_limit: 3000 },
  transactions: [
    { date: '2026-08-17', raw_description: 'WHOLEFDS MKT', description: 'Whole Foods', amount: 54.23, kind: 'purchase', category: 'Expenses', subcategory: 'Groceries', confident: true },
    { date: '2026-08-19', raw_description: 'SPOTIFY USA', description: 'Spotify', amount: 10.28, kind: 'purchase', category: 'Bills', subcategory: 'Spotify', confident: true },
    { date: '2026-08-22', raw_description: 'CHIPOTLE 2231', description: 'Chipotle', amount: 12.45, kind: 'purchase', category: 'Expenses', subcategory: 'Eating Out', confident: true },
    { date: '2026-08-25', raw_description: 'AMAZON', description: 'Amazon', amount: 31.99, kind: 'purchase', category: 'Expenses', subcategory: 'Amazon', confident: true },
    { date: '2026-08-28', raw_description: 'AMAZON', description: 'Amazon', amount: -31.99, kind: 'refund', category: 'Expenses', subcategory: 'Amazon', confident: true },
    { date: '2026-09-02', raw_description: 'SHELL OIL 5744', description: 'Shell', amount: 38.1, kind: 'purchase', category: 'Expenses', subcategory: 'Gas', confident: true },
    { date: '2026-09-03', raw_description: 'UNKNOWN LLC', description: 'Unknown LLC', amount: 19, kind: 'purchase', category: 'Expenses', subcategory: 'Others', confident: false },
    { date: '2026-09-05', raw_description: 'AUTOMATIC PAYMENT - THANK YOU', description: 'Payment', amount: -400, kind: 'payment', category: 'Expenses', subcategory: 'Others', confident: true },
    { date: '2026-09-06', raw_description: 'CHIPOTLE 2231', description: 'Chipotle', amount: 12.45, kind: 'purchase', category: 'Expenses', subcategory: 'Eating Out', confident: true },
    { date: '2026-09-06', raw_description: 'CHIPOTLE 2231', description: 'Chipotle', amount: 12.45, kind: 'purchase', category: 'Expenses', subcategory: 'Eating Out', confident: true },
    { date: '2026-09-14', raw_description: 'PURCHASE INTEREST CHARGE', description: 'Interest', amount: 12.34, kind: 'interest', category: 'Expenses', subcategory: 'Groceries', confident: true },
  ],
};

const message = (x: Extraction = SAMPLE): ClaudeMessage => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(x) }], usage: { input_tokens: 25000, output_tokens: 4000 } });

/** A pretend Claude that records what it was sent and answers from a list. */
const fake = (answers: (ClaudeMessage | Error)[]) => {
  const sent: Record<string, any>[] = [];
  let i = 0;
  const client: ClaudeClient = {
    async send(body) {
      sent.push(body as Record<string, any>);
      const a = answers[Math.min(i++, answers.length - 1)];
      if (a instanceof Error) throw a;
      return a;
    },
  };
  return { client, sent };
};
const pdf = (text = 'x') => new TextEncoder().encode(`%PDF-1.7\n${text}`);
const noSleep = async () => {};

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: 'password123' });
  for (const [g, s] of [['Expenses', 'Groceries'], ['Expenses', 'Eating Out'], ['Expenses', 'Amazon'], ['Expenses', 'Gas'], ['Expenses', 'Others'], ['Bills', 'Spotify']] as const) await addCategory(db, a.id, g, s);
  const chase = await createAccount(db, a.id, { name: 'Chase Credito', type: 'credit', bank: 'Chase', importPdfs: true });
  return { db, a, chase };
};

describe('importing statement PDFs', () => {
  it('reads a statement and saves it for review, with the Chase account, due date and cost', async () => {
    const { db, a, chase } = await setup();
    const { client } = fake([message()]);
    const out = await runImport(db, a.id, [{ name: 'chase-sep.pdf', bytes: pdf() }], { client, sleep: noSleep });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ ok: true, fileName: 'chase-sep.pdf', rows: 10, payments: 1, duplicates: 0, warnings: [] });
    const r = out[0];
    if (!r.ok) throw new Error('expected ok');
    expect(r.costUsd).toBeCloseTo(0.18, 2);
    const s = (await getStatement(db, a.id, r.statementId!))!;
    expect(s).toMatchObject({ accountId: chase.id, dueDate: '2026-10-04', status: 'review' });
    expect(s.rows.find((x) => x.description === 'Interest')).toMatchObject({ grp: 'Expenses', sub: 'Others' });
    expect(s.rows.find((x) => x.description === 'Unknown LLC')!.note).toMatch(/unsure/);
  });
  it('sends the PDF and this profile’s own categories to Claude', async () => {
    const { db, a } = await setup();
    const { client, sent } = fake([message()]);
    await runImport(db, a.id, [{ name: 'a.pdf', bytes: pdf('hello') }], { client, sleep: noSleep });
    const [doc] = sent[0].messages[0].content;
    expect(Buffer.from(doc.source.data, 'base64').toString()).toContain('hello');
    const exp = sent[0].output_config.format.schema.properties.transactions.items.anyOf.find((b: any) => b.properties.category.enum[0] === 'Expenses');
    expect(exp.properties.subcategory.enum).toContain('Eating Out');
  });
  it('adds nothing new when the same statement is imported again, before or after adding it', async () => {
    const { db, a } = await setup();
    const { client } = fake([message()]);
    const first = await runImport(db, a.id, [{ name: 'a.pdf', bytes: pdf() }], { client, sleep: noSleep });
    const waiting = await runImport(db, a.id, [{ name: 'a-again.pdf', bytes: pdf() }], { client, sleep: noSleep });
    expect(waiting[0]).toMatchObject({ ok: true, rows: 0, duplicates: 10, statementId: null });
    const f = first[0]; if (!f.ok) throw new Error('x');
    const rows = (await getStatement(db, a.id, f.statementId!))!.rows;
    await addStatementToLedger(db, a.id, f.statementId!, rows.map((r) => ({ id: r.id, include: true, grp: r.grp, sub: r.sub })));
    const after = await runImport(db, a.id, [{ name: 'a-third.pdf', bytes: pdf() }], { client, sleep: noSleep });
    expect(after[0]).toMatchObject({ ok: true, rows: 0, duplicates: 10 });
    expect(await listTransactions(db, a.id, {})).toHaveLength(10);
    expect(await listStatements(db, a.id)).toHaveLength(1);
  });
  it('keeps two identical charges on one day as two rows', async () => {
    const { db, a } = await setup();
    const out = await runImport(db, a.id, [{ name: 'a.pdf', bytes: pdf() }], { client: fake([message()]).client, sleep: noSleep });
    const r = out[0]; if (!r.ok) throw new Error('x');
    expect((await getStatement(db, a.id, r.statementId!))!.rows.filter((x) => x.description === 'Chipotle')).toHaveLength(3);
  });
  it('rejects a file that is not a PDF, and one that is too big, without calling Claude', async () => {
    const { db, a } = await setup();
    const { client, sent } = fake([message()]);
    const out = await runImport(db, a.id, [{ name: 'notes.txt', bytes: new TextEncoder().encode('hello') }, { name: 'huge.pdf', bytes: Object.assign(new Uint8Array(21 * 1024 * 1024), { 0: 37, 1: 80, 2: 68, 3: 70, 4: 45 }) }], { client, sleep: noSleep });
    expect(out[0]).toMatchObject({ ok: false, error: expect.stringMatching(/not a PDF/i) });
    expect(out[1]).toMatchObject({ ok: false, error: expect.stringMatching(/too big/i) });
    expect(sent).toHaveLength(0);
  });
  it('reports a Claude failure in plain words and saves nothing', async () => {
    const { db, a } = await setup();
    const out = await runImport(db, a.id, [{ name: 'a.pdf', bytes: pdf() }], { client: fake([new ClaudeApiError('Your Anthropic account has no credit left.', false)]).client, sleep: noSleep });
    expect(out[0]).toMatchObject({ ok: false, error: expect.stringMatching(/no credit left/) });
    expect(await listStatements(db, a.id)).toHaveLength(0);
  });
  it('tries once more after a temporary problem, with a pause', async () => {
    const { db, a } = await setup();
    let slept = 0;
    const { client, sent } = fake([new ClaudeApiError('Claude is busy', true), message()]);
    const out = await runImport(db, a.id, [{ name: 'a.pdf', bytes: pdf() }], { client, sleep: async () => { slept++; } });
    expect(out[0].ok).toBe(true);
    expect(sent).toHaveLength(2);
    expect(slept).toBe(1);
  });
  it('handles several files, and one failing does not stop the others', async () => {
    const { db, a } = await setup();
    const other: Extraction = { ...SAMPLE, transactions: [{ ...SAMPLE.transactions[0], raw_description: 'DIFFERENT', amount: 7 }], statement_totals: { purchases: null, payments_credits: null, fees: null, interest: null } };
    const { client } = fake([message(), new ClaudeApiError('Claude is busy', false), message(other)]);
    const out = await runImport(db, a.id, [{ name: '1.pdf', bytes: pdf('1') }, { name: '2.pdf', bytes: pdf('2') }, { name: '3.pdf', bytes: pdf('3') }], { client, sleep: noSleep });
    expect(out.map((r) => r.ok)).toEqual([true, false, true]);
    expect(await listStatements(db, a.id)).toHaveLength(2);
  });
});

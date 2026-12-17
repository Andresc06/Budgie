import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createAccount } from '@/lib/db/repo/accounts';
import { createTransaction } from '@/lib/db/repo/transactions';
import { createGoal } from '@/lib/db/repo/goals';
import { createBill } from '@/lib/db/repo/bills';
import { setBalance } from '@/lib/db/repo/balances';
import { setBudget } from '@/lib/db/repo/budgets';
import { createSplit } from '@/lib/db/repo/splits';
import { setShareMerchants, getSummary, saveSummary } from '@/lib/db/repo/summaries';
import { buildFacts } from '@/lib/ai/facts';
import { buildQuestionPrompt, buildSummaryPrompt, askGemini, explainGeminiError, GeminiApiError, type GeminiClient } from '@/lib/ai/gemini';
import { AnswerLimiter } from '@/lib/ai/limiter';

const today = '2026-11-21';
const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: '' });
  const s = await createProfile(db, { name: 'Sister', password: '' });
  for (const p of [a, s]) for (const [g, sub] of [['Income', 'Paycheck'], ['Expenses', 'Groceries'], ['Expenses', 'Eating Out']] as const) await addCategory(db, p.id, g, sub);
  const chase = await createAccount(db, a.id, { name: 'Chase Credito', type: 'credit' });
  const add = async (date: string, grp: 'Income' | 'Expenses', sub: string, cents: number, description: string) =>
    await createTransaction(db, a.id, { date, grp, sub, amountCents: cents, description, accountId: chase.id });
  await add('2026-10-01', 'Income', 'Paycheck', 300000, 'ACME PAYROLL');
  await add('2026-10-05', 'Expenses', 'Eating Out', 24000, 'Chipotle Secret Burrito Place');
  await add('2026-10-06', 'Expenses', 'Groceries', 31000, "Trader Joe's");
  await add('2026-09-05', 'Expenses', 'Eating Out', 20000, 'Chipotle Secret Burrito Place');
  const hers = await createTransaction(db, s.id, { date: '2026-10-07', grp: 'Expenses', sub: 'Groceries', amountCents: 99999, description: 'HER PRIVATE PURCHASE' });
  void hers;
  await createGoal(db, a.id, { name: 'Emergency', targetCents: 1000000, startingCents: 500000, monthlyCents: 30000 });
  await createBill(db, a.id, { name: 'Rent', dueDay: 30, amountCents: 115400 });
  await setBalance(db, a.id, chase.id, '2026-10-30', 64218);
  await setBudget(db, a.id, '2026-10', 'Expenses', 'Eating Out', 20000);
  return { db, a, s };
};

describe('what is sent to Gemini', () => {
  it('has monthly totals, category totals, planned amounts, goals and the savings target', async () => {
    const { db, a } = await setup();
    const f = await buildFacts(db, a.id, today, { shareMerchants: false });
    const oct = f.months.find((m) => m.month === '2026-10')!;
    expect(oct).toMatchObject({ income: 3000, spent: 550, saved: 0 });
    expect(oct.categories).toContainEqual({ group: 'Expenses', name: 'Eating Out', spent: 240, planned: 200 });
    expect(f.goals).toContainEqual(expect.objectContaining({ name: 'Emergency', saved: 5000, target: 10000 }));
    expect(f.savingsTargetPct).toBe(15);
    expect(f.today).toBe(today);
  });
  it('never contains descriptions, merchant names, account names, profile names or the other profile’s data', async () => {
    const { db, a } = await setup();
    const json = JSON.stringify(await buildFacts(db, a.id, today, { shareMerchants: false }));
    for (const secret of ['Chipotle', "Trader Joe", 'ACME', 'Chase Credito', 'Andres', 'Sister', 'HER PRIVATE', '999.99']) expect(json).not.toContain(secret);
  });
  it('adds merchant totals only when you turn that on, and only your own', async () => {
    const { db, a } = await setup();
    const on = await buildFacts(db, a.id, today, { shareMerchants: true });
    expect(JSON.stringify(on)).toContain('Chipotle Secret Burrito Place');
    expect(JSON.stringify(on)).not.toContain('HER PRIVATE');
    expect(on.merchants!.find((m) => m.name === 'Chipotle Secret Burrito Place')).toMatchObject({ total: 440, visits: 2 });
    expect((await buildFacts(db, a.id, today, { shareMerchants: false })).merchants).toBeUndefined();
  });
  it('shows only a total for shared money and net worth, without names', async () => {
    const { db, a, s } = await setup();
    const t = await createTransaction(db, a.id, { date: '2026-10-20', grp: 'Expenses', sub: 'Groceries', amountCents: 5000, description: 'Costco' });
    await createSplit(db, a.id, t.id, { otherId: s.id, method: 'equal' });
    const f = await buildFacts(db, a.id, today, { shareMerchants: false });
    expect(f.sharedBalance).toBe(25);
    expect(f.netWorth).toBe(-642.18);
    expect(JSON.stringify(f)).not.toContain('Costco');
  });
  it('counts only your part of a split purchase', async () => {
    const { db, a, s } = await setup();
    const t = await createTransaction(db, a.id, { date: '2026-10-20', grp: 'Expenses', sub: 'Groceries', amountCents: 10000, description: 'x' });
    await createSplit(db, a.id, t.id, { otherId: s.id, method: 'amount', value: '40' });
    expect((await buildFacts(db, a.id, today, { shareMerchants: false })).months.find((m) => m.month === '2026-10')!.spent).toBe(550 + 60);
  });
});

describe('the prompts', () => {
  const facts = { today, savingsTargetPct: 15, months: [], goals: [], bills: [], sharedBalance: 0, netWorth: null } as never;
  it('tell Gemini to answer only from the figures and to say when they are not enough', () => {
    const p = buildQuestionPrompt(facts, 'How much on eating out?');
    expect(p).toMatch(/only/i);
    expect(p).toContain('How much on eating out?');
    expect(p).toContain(today);
  });
  it('ask for 5 short bullets for the month summary', () => {
    expect(buildSummaryPrompt(facts, '2026-11')).toMatch(/5 .*bullet/i);
  });
});

describe('asking Gemini', () => {
  const ok = (text: string): GeminiClient => ({ async generate() { return text; } });
  it('returns the answer text, trimmed', async () => {
    expect(await askGemini(ok('  Hello  '), 'prompt')).toEqual({ ok: true, text: 'Hello' });
  });
  it('turns a failure into a message in plain words', async () => {
    const bad: GeminiClient = { async generate() { throw new GeminiApiError('Gemini is busy.', true); } };
    expect(await askGemini(bad, 'p', { retries: 0 })).toEqual({ ok: false, error: 'Gemini is busy.' });
  });
  it('tries again once after a temporary problem', async () => {
    let n = 0;
    const flaky: GeminiClient = { async generate() { if (n++ === 0) throw new GeminiApiError('busy', true); return 'fine'; } };
    expect(await askGemini(flaky, 'p', { sleep: async () => {} })).toEqual({ ok: true, text: 'fine' });
    expect(n).toBe(2);
  });
  it('explains the common errors', () => {
    expect(explainGeminiError(429, 'quota').message).toMatch(/free limit|limit/i);
    expect(explainGeminiError(400, 'API key not valid').message).toMatch(/key/i);
    expect(explainGeminiError(403, 'denied').message).toMatch(/key|allowed/i);
    expect(explainGeminiError(503, 'overloaded').retryable).toBe(true);
    expect(explainGeminiError(404, 'model not found').message).toMatch(/GEMINI_MODEL/);
  });
  it('limits how many questions one person can ask per hour', () => {
    const l = new AnswerLimiter(3);
    for (let i = 0; i < 3; i++) expect(l.take('a', 0)).toBe(true);
    expect(l.take('a', 1000)).toBe(false);
    expect(l.take('b', 1000)).toBe(true);
    expect(l.take('a', 61 * 60 * 1000)).toBe(true);
  });
});

describe('saved summaries and the merchant switch', () => {
  it('keeps one summary per month, replaced when refreshed, private to each profile', async () => {
    const { db, a, s } = await setup();
    expect(await getSummary(db, a.id, '2026-10')).toBeNull();
    await saveSummary(db, a.id, '2026-10', 'first');
    await saveSummary(db, a.id, '2026-10', 'second');
    expect(await getSummary(db, a.id, '2026-10')).toMatchObject({ text: 'second' });
    expect(await getSummary(db, s.id, '2026-10')).toBeNull();
  });
  it('remembers whether merchant names may be shared (off by default)', async () => {
    const { db, a } = await setup();
    const row = async () => await db.prepare('SELECT ai_share_merchants AS v FROM profiles WHERE id = ?').get(a.id) as { v: number };
    expect((await row()).v).toBe(0);
    await setShareMerchants(db, a.id, true);
    expect((await row()).v).toBe(1);
  });
});

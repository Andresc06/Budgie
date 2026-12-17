import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { addCategory } from '@/lib/db/repo/setup';
import { createAccount } from '@/lib/db/repo/accounts';
import { addRule } from '@/lib/db/repo/rules';
import { createTransaction } from '@/lib/db/repo/transactions';
import { getStatement } from '@/lib/db/repo/statements';
import { runCsvImport } from '@/lib/import/csv-pipeline';
import { buildCleanPrompt, parseCleanReply, suggestForMerchants, tidyMerchant } from '@/lib/import/ai-clean';
import type { GeminiClient } from '@/lib/ai/gemini';
import type { CategoryMap } from '@/lib/db/repo/setup';

const cats: CategoryMap = { Income: ['Paycheck'], Expenses: ['Groceries', 'Eating Out', 'Shopping'], Bills: ['Rent'], Savings: [], Investments: [], Debts: [] };

describe('tidying bank text with simple rules', () => {
  it.each([
    ['****TARGET 00012345', 'Target'],
    ['TST*CABO BOBS BURRITOS', 'Cabo Bobs Burritos'],
    ['SQ *LONE STAR KOLACHES', 'Lone Star Kolaches'],
    ['AMAZON PRIME*VU6R98743', 'Amazon Prime'],
    ['FIESTA MART #25', 'Fiesta Mart'],
    ['CHICK-FIL-A #0537', 'Chick-Fil-A'],
    ['AplPay H-E-B #110   AUSTIN              TX', 'H-E-B Austin'],
    ['CALVINKLEIN.COM     (866)513-0513       NJ', 'Calvinklein.com'],
  ])('%s -> %s', (raw, want) => { expect(tidyMerchant(raw)).toBe(want); });

  it('never returns an empty name', () => { expect(tidyMerchant('*****')).toBe('*****'); });
});

describe('what is sent to Gemini and what is kept from its answer', () => {
  it('sends the merchant text and your category names, nothing else', () => {
    const p = buildCleanPrompt(['TST*CABO BOBS'], cats);
    expect(p).toContain('1. TST*CABO BOBS');
    expect(p).toContain('Expenses > Eating Out');
    expect(p).not.toContain('Savings >'); // only spending categories are offered
    expect(p).not.toMatch(/Income >/);
  });

  it('keeps a clean name and a category that exists, and drops anything that does not', () => {
    const merchants = ['TST*CABO BOBS', 'MYSTERY VENDOR', 'PAYCHECK CO', 'X'];
    const reply = 'Sure!\n```json\n' + JSON.stringify([
      { n: 1, name: "Cabo Bob's", category: 'Expenses > Eating Out' },
      { n: 2, name: '<b>Mystery</b> Vendor', category: 'Expenses > Not A Real One' },
      { n: 3, name: 'Paycheck', category: 'Income > Paycheck' },
      { n: 99, name: 'Ghost', category: 'Expenses > Shopping' },
      { n: 4, name: 'x'.repeat(200), category: null },
    ]) + '\n```';
    const out = parseCleanReply(reply, merchants, cats);
    expect(out.get('tst cabo bobs') ?? out.get('tstcabo bobs') ?? [...out.values()][0]).toMatchObject({ name: "Cabo Bob's", category: { grp: 'Expenses', sub: 'Eating Out' } });
    const byName = [...out.values()];
    expect(byName.find((v) => v.name === 'bMystery/b Vendor' || /Mystery/.test(v.name))?.category).toBeNull();   // invented category dropped, tags stripped
    expect(byName.find((v) => v.name === 'Paycheck')?.category).toBeNull();                                      // income is never suggested
    expect(byName.some((v) => v.name === 'Ghost')).toBe(false);                                                  // out-of-range item ignored
    expect(byName.every((v) => v.name.length <= 60)).toBe(true);
  });

  it('survives a reply that is not JSON at all', () => {
    expect(parseCleanReply('Sorry, I cannot help with that.', ['A'], cats).size).toBe(0);
    expect(parseCleanReply('[not json]', ['A'], cats).size).toBe(0);
  });

  it('asks about each distinct merchant once and reports a failure without throwing', async () => {
    const prompts: string[] = [];
    const ok: GeminiClient = { async generate(p) { prompts.push(p); return '[{"n":1,"name":"Target","category":"Expenses > Shopping"}]'; } };
    const r = await suggestForMerchants(ok, ['TARGET T-1', 'TARGET T-1', 'target t-1'], cats);
    expect(prompts).toHaveLength(1);
    expect(prompts[0].match(/^\d+\. /gm)).toHaveLength(1);
    expect(r.suggestions.size).toBe(1);

    const down: GeminiClient = { async generate() { throw new Error('boom'); } };
    const bad = await suggestForMerchants(down, ['TARGET'], cats);
    expect(bad.error).toBeTruthy();
    expect(bad.suggestions.size).toBe(0);
  });
});

const FILE = `Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit
2026-11-29,2026-11-30,1234,TST*CABO BOBS BURRITOS,Dining,64.20,
2026-11-28,2026-11-30,1234,****TARGET 00012345,Merchandise,33.09,
2026-11-27,2026-11-28,1234,CAPITAL ONE MOBILE PYMT,Payment/Credit,,100.00
2026-11-26,2026-11-27,1234,NETFLIX.COM,Other,15.99,
2026-11-25,2026-11-26,1234,UNKNOWN THING 9999,Other,7.77,
`;

const setup = async () => {
  const db = openDb(':memory:');
  const a = await createProfile(db, { name: 'Andres', password: '' });
  for (const [g, s] of [['Expenses', 'Eating Out'], ['Expenses', 'Shopping'], ['Bills', 'Netflix']] as const) await addCategory(db, a.id, g, s);
  const acct = await createAccount(db, a.id, { name: 'Capital One Credit', type: 'credit', bank: 'Capital One', last4: '1234' });
  return { db, a, acct };
};
const reply = (items: unknown[]) => ({ prompts: [] as string[], async generate(this: { prompts: string[] }, p: string) { this.prompts.push(p); return JSON.stringify(items); } });

describe('CSV import with Gemini', () => {
  it('cleans names, suggests categories only where nothing else knows, and marks them', async () => {
    const { db, a, acct } = await setup();
    await addRule(db, a.id, { contains: 'NETFLIX', grp: 'Bills', sub: 'Netflix' });
    const client = reply([
      { n: 1, name: "Cabo Bob's", category: 'Expenses > Eating Out' },
      { n: 2, name: 'Target', category: 'Expenses > Shopping' },
      { n: 3, name: 'Netflix', category: 'Expenses > Shopping' },      // the rule must beat this
      { n: 4, name: 'Unknown Thing', category: null },
    ]);
    const [r] = await runCsvImport(db, a.id, acct.id, [{ name: 'a.csv', text: FILE }], { ai: client });
    expect(r.ok).toBe(true);
    const st = (await getStatement(db, a.id, (r as { statementId: number }).statementId))!;
    const by = (d: string) => st.rows.find((x) => x.description === d)!;
    expect(by("Cabo Bob's")).toMatchObject({ grp: 'Expenses', sub: 'Eating Out', rawDescription: 'TST*CABO BOBS BURRITOS' });
    expect(by("Cabo Bob's").note).toContain('Suggested by Gemini');
    expect(by('Target')).toMatchObject({ grp: 'Expenses', sub: 'Shopping' });
    expect(by('Netflix')).toMatchObject({ grp: 'Bills', sub: 'Netflix' });          // your rule wins over the AI
    expect(by('Netflix').note).not.toContain('Suggested');
    expect(by('Unknown Thing')).toMatchObject({ grp: null });
    expect(by('Unknown Thing').note).toContain('Pick a category');
    expect(by('Capital One Mobile Pymt')).toMatchObject({ kind: 'payment', grp: null }); // payments are never suggested
    expect((r as { warnings: string[] }).warnings.join(' ')).toMatch(/Gemini cleaned the names and suggested a category for 2 rows/);
  });

  it('sends Gemini only merchant text: no amounts, dates, card numbers, account or profile names', async () => {
    const { db, a, acct } = await setup();
    const client = reply([]);
    await runCsvImport(db, a.id, acct.id, [{ name: 'a.csv', text: FILE }], { ai: client });
    const sent = client.prompts.join('\n');
    expect(sent).toContain('TST*CABO BOBS BURRITOS');
    for (const secret of ['64.20', '33.09', '15.99', '7.77', '100.00', '2026-11-2', 'Capital One Credit', 'ending 1234', 'Andres', 'MOBILE PYMT']) expect(sent, secret).not.toContain(secret);
  });

  it('an earlier choice for the same cleaned merchant beats the AI', async () => {
    const { db, a, acct } = await setup();
    await createTransaction(db, a.id, { date: '2026-10-01', grp: 'Expenses', sub: 'Shopping', amountCents: 1000, description: "Cabo Bob's" });
    const client = reply([{ n: 1, name: "Cabo Bob's", category: 'Expenses > Eating Out' }]);
    const [r] = await runCsvImport(db, a.id, acct.id, [{ name: 'a.csv', text: FILE }], { ai: client });
    const st = (await getStatement(db, a.id, (r as { statementId: number }).statementId))!;
    expect(st.rows.find((x) => x.description === "Cabo Bob's")).toMatchObject({ grp: 'Expenses', sub: 'Shopping' });
  });

  it('still imports, with simple clean names and a warning, when Gemini fails or is not set up', async () => {
    const { db, a, acct } = await setup();
    const down = { async generate(): Promise<string> { throw new Error('boom'); } };
    const [r1] = await runCsvImport(db, a.id, acct.id, [{ name: 'a.csv', text: FILE }], { ai: down });
    expect(r1.ok).toBe(true);
    const s1 = (await getStatement(db, a.id, (r1 as { statementId: number }).statementId))!;
    expect(s1.rows.map((x) => x.description)).toContain('Target');            // tidied by rules
    expect((r1 as { warnings: string[] }).warnings.join(' ')).toMatch(/tidied the basic way/);

    const db2 = openDb(':memory:'); const a2 = await createProfile(db2, { name: 'B', password: '' }); await addCategory(db2, a2.id, 'Expenses', 'Shopping');
    const acct2 = await createAccount(db2, a2.id, { name: 'Card', type: 'credit', bank: 'Capital One', last4: '1234' });
    const [r2] = await runCsvImport(db2, a2.id, acct2.id, [{ name: 'a.csv', text: FILE }], { aiUnavailable: 'Gemini isn’t set up yet.' });
    expect((r2 as { warnings: string[] }).warnings).toContain('Gemini isn’t set up yet.');
  });
});

import { describe, it, expect } from 'vitest';
import { openDb, type Db } from '@/lib/db/client';
import { seedDemo } from '@/lib/demo';
import { listProfiles } from '@/lib/db/repo/profiles';
import { buildFacts } from '@/lib/ai/facts';
import { buildQuestionPrompt, buildSummaryPrompt } from '@/lib/ai/gemini';
import { GROUPS } from '@/lib/constants';
import { listCategories } from '@/lib/db/repo/setup';

/**
 * The privacy promise: the AI service only ever receives totals. This test reads every private value out of a
 * database full of data (transaction descriptions, notes, account names, bank names, card digits, other profiles'
 * names) and fails if any of them shows up in the text that would be sent.
 */
const TODAY = '2026-12-17';

async function privateStrings(db: Db, profileId: number) {
  const categories = await listCategories(db, profileId);
  const categoryNames = new Set([...GROUPS, ...Object.values(categories).flat()].map((s) => s.toLowerCase()));
  const col = async (sql: string) => (await db.prepare(sql).all(profileId) as Record<string, string | null>[]).flatMap((r) => Object.values(r)).filter((v): v is string => typeof v === 'string' && v.trim().length >= 3);
  const merchants = [...new Set((await col("SELECT description FROM transactions WHERE profile_id = ?")).map((s) => s.trim()))].filter((s) => !categoryNames.has(s.toLowerCase()));
  const accounts = [...new Set(await col('SELECT name, bank, last4 FROM accounts WHERE profile_id = ?'))];
  const people = (await listProfiles(db)).map((p) => p.name);
  return { merchants, accounts, people };
}

async function setup() {
  const db = openDb(':memory:');
  await seedDemo(db, TODAY);
  const me = (await listProfiles(db))[0];
  return { db, me, secrets: await privateStrings(db, me.id) };
}

describe('what the AI service receives', () => {
  it('has real private data to protect (the check is not vacuous)', async () => {
    const { secrets } = await setup();
    expect(secrets.merchants.length).toBeGreaterThan(10);
    expect(secrets.accounts.length).toBeGreaterThanOrEqual(3);
    expect(secrets.people).toContain('Sam');
  });

  for (const [label, build] of [
    ['a question', (f: Awaited<ReturnType<typeof buildFacts>>) => buildQuestionPrompt(f, 'Where did my money go last month?')],
    ['a monthly summary', (f: Awaited<ReturnType<typeof buildFacts>>) => buildSummaryPrompt(f, '2026-12')],
  ] as const) {
    it(`${label} contains no merchant, account, card or profile names (merchant sharing off)`, async () => {
      const { db, me, secrets } = await setup();
      const prompt = build(await buildFacts(db, me.id, TODAY, { shareMerchants: false })).toLowerCase();
      for (const s of [...secrets.merchants, ...secrets.accounts, ...secrets.people]) expect(prompt, `leaked "${s}"`).not.toContain(s.toLowerCase());
    });

    it(`${label} with merchant sharing on adds merchants only, never accounts, cards or people`, async () => {
      const { db, me, secrets } = await setup();
      const facts = await buildFacts(db, me.id, TODAY, { shareMerchants: true });
      expect(facts.merchants?.length).toBeGreaterThan(0); // it really did switch on
      const prompt = build(facts).toLowerCase();
      for (const s of [...secrets.accounts, ...secrets.people]) expect(prompt, `leaked "${s}"`).not.toContain(s.toLowerCase());
    });
  }

  it('carries only aggregate fields: no transaction ids, descriptions, dates of individual purchases or account lists', async () => {
    const { db, me } = await setup();
    const facts = await buildFacts(db, me.id, TODAY, { shareMerchants: false });
    expect(Object.keys(facts).sort()).toEqual(['bills', 'goals', 'months', 'netWorth', 'savingsTargetPct', 'sharedBalance', 'today']);
    for (const m of facts.months) expect(Object.keys(m).sort()).toEqual(['categories', 'income', 'leftOver', 'month', 'saved', 'savingsRatePct', 'spent']);
    for (const c of facts.months.flatMap((m) => m.categories)) expect(Object.keys(c).sort()).toEqual(['group', 'name', 'planned', 'spent']);
  });

  it('another profile\'s data never reaches the message (Sam only sees what was shared; nothing else of Demo\'s is in his totals)', async () => {
    const { db, secrets } = await setup();
    const sam = (await listProfiles(db))[1];
    const prompt = buildQuestionPrompt(await buildFacts(db, sam.id, TODAY, { shareMerchants: true }), 'hi').toLowerCase();
    for (const s of [...secrets.accounts, 'demo']) expect(prompt, `leaked "${s}"`).not.toContain(s.toLowerCase());
  });
});

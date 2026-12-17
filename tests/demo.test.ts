import { describe, it, expect } from 'vitest';
import { openDb } from '@/lib/db/client';
import { seedDemo } from '@/lib/demo';
import { listProfiles } from '@/lib/db/repo/profiles';
import { monthSummary } from '@/lib/db/repo/reports';
import { listTransactions } from '@/lib/db/repo/transactions';
import { monthInsights } from '@/lib/db/repo/insights';
import { buildFacts } from '@/lib/ai/facts';
import { getGeminiClient } from '@/lib/ai/gemini';
import { getClaudeClient } from '@/lib/import/client';
import { demoBlocked } from '@/lib/demo-mode';

const TODAY = '2026-12-17';
const make = async () => { const db = openDb(':memory:'); await seedDemo(db, TODAY); return db; };

describe('demo data', () => {
  it('creates two made-up profiles with no passwords', async () => {
    const db = await make();
    const ps = await listProfiles(db);
    expect(ps.map((p) => p.name)).toEqual(['Demo', 'Sam']);
    expect(ps.every((p) => !p.hasPassword)).toBe(true);
  });
  it('has about six months of believable activity and a positive monthly result', async () => {
    const db = await make();
    const demo = (await listProfiles(db))[0];
    const may = await monthSummary(db, demo.id, '2026-09');
    expect(may.income).toBeGreaterThan(0);
    expect(may.spent).toBeGreaterThan(0);
    expect(may.transactionCount).toBeGreaterThan(20);
    expect((await listTransactions(db, demo.id, { limit: 5000 })).length).toBeGreaterThan(120);
  });
  it('contains no future-dated rows', async () => {
    const db = await make();
    const demo = (await listProfiles(db))[0];
    expect((await listTransactions(db, demo.id, { limit: 5000 })).every((t) => t.date <= TODAY)).toBe(true);
  });
  it('gives the heads-up card something to say (eating out runs hot, one big shopping purchase)', async () => {
    const db = await make();
    const demo = (await listProfiles(db))[0];
    const kinds = (await monthInsights(db, demo.id, TODAY)).map((i) => `${i.kind}:${i.sub}`);
    expect(kinds).toContain('overspend:Eating Out');
    expect(kinds).toContain('unusual:Shopping');
  });
  it('is the same every time it starts', async () => {
    const [a, b] = await Promise.all([make(), make()]);
    const total = async (db: typeof a) => (await monthSummary(db, (await listProfiles(db))[0].id, '2026-10')).spent;
    expect(await total(a)).toBe(await total(b));
  });
  it('Sam only sees what was shared, never the Demo profile\'s other transactions', async () => {
    const db = await make();
    const sam = (await listProfiles(db))[1];
    const rows = await listTransactions(db, sam.id, { limit: 5000 });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThan(5);
    expect(rows.every((r) => r.source === 'shared')).toBe(true);
  });
  it('the AI payload holds totals only: no descriptions, accounts or profile names', async () => {
    const db = await make();
    const demo = (await listProfiles(db))[0];
    const json = JSON.stringify(await buildFacts(db, demo.id, TODAY, { shareMerchants: false }));
    for (const secret of ['Fresh Market', 'Taco Corner', 'Everyday Card', 'Main Checking', 'Sam', 'Demo Bank', '4242']) expect(json).not.toContain(secret);
  });
});

describe('demo mode switches', () => {
  it('turns off paid AI services and risky actions only while BUDGIE_DEMO=1', () => {
    const before = process.env.BUDGIE_DEMO;
    try {
      process.env.BUDGIE_DEMO = '1';
      process.env.GEMINI_API_KEY = 'real-looking-key';
      process.env.ANTHROPIC_API_KEY = 'real-looking-key';
      expect('error' in getGeminiClient()).toBe(true);
      expect('error' in getClaudeClient()).toBe(true);
      expect(() => demoBlocked('Backups')).toThrow(/turned off in the public demo/);
      process.env.BUDGIE_DEMO = '0';
      expect(() => demoBlocked('Backups')).not.toThrow();
    } finally {
      if (before === undefined) delete process.env.BUDGIE_DEMO; else process.env.BUDGIE_DEMO = before;
      delete process.env.GEMINI_API_KEY; delete process.env.ANTHROPIC_API_KEY;
    }
  });
});

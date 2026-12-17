import { describe, it, expect } from 'vitest';
import { buildSchema } from '@/lib/import/schema';
import { buildPrompt } from '@/lib/import/prompt';
import { buildRequest, parseMessage, explainApiError, estimateCostUsd, MODEL } from '@/lib/import/claude';
import type { CategoryMap } from '@/lib/db/repo/setup';

const categories: CategoryMap = {
  Income: ['Paycheck'],
  Expenses: ['Groceries', 'Eating Out', 'Others'],
  Bills: ['Rent', 'Spotify'],
  Savings: ['Ahorros '],
  Investments: [],
  Debts: [],
};

/** Walks a JSON schema and calls fn on every object node. */
const walk = (node: unknown, fn: (n: Record<string, unknown>) => void): void => {
  if (Array.isArray(node)) return node.forEach((n) => walk(n, fn));
  if (node && typeof node === 'object') {
    fn(node as Record<string, unknown>);
    Object.values(node).forEach((v) => walk(v, fn));
  }
};

describe('the structured-output schema', () => {
  const schema = buildSchema(categories) as any;
  it('asks for the bank, card digits, period, printed totals, balance details and transactions', () => {
    expect(schema.required).toEqual(['bank', 'account_last4', 'statement_period', 'statement_totals', 'balance', 'transactions']);
  });
  it('offers one branch per category group, each limited to that group’s own subcategories', () => {
    const branches = schema.properties.transactions.items.anyOf;
    expect(branches).toHaveLength(6);
    const expenses = branches.find((b: any) => b.properties.category.enum[0] === 'Expenses');
    expect(expenses.properties.subcategory.enum).toEqual(['Groceries', 'Eating Out', 'Others']);
  });
  it('keeps a trailing space in a subcategory name exactly as it is', () => {
    const savings = schema.properties.transactions.items.anyOf.find((b: any) => b.properties.category.enum[0] === 'Savings');
    expect(savings.properties.subcategory.enum).toEqual(['Ahorros ']);
  });
  it('allows only an empty subcategory for a group that has none', () => {
    const inv = schema.properties.transactions.items.anyOf.find((b: any) => b.properties.category.enum[0] === 'Investments');
    expect(inv.properties.subcategory.enum).toEqual(['']);
  });
  it('closes every object to extra fields, as structured output requires', () => {
    let objects = 0;
    walk(schema, (n) => { if (n.type === 'object') { objects++; expect(n.additionalProperties).toBe(false); } });
    expect(objects).toBeGreaterThan(5);
  });
  it('uses no keywords that structured output rejects', () => {
    const banned = ['minimum', 'maximum', 'minLength', 'maxLength', 'pattern', 'minItems', 'maxItems', 'uniqueItems'];
    walk(schema, (n) => banned.forEach((k) => expect(n).not.toHaveProperty(k)));
  });
});

describe('the instructions sent with the PDF', () => {
  it('lists every category with its subcategories', () => {
    const p = buildPrompt(categories, [], { grp: 'Expenses', sub: 'Others' });
    expect(p).toContain('- Expenses: "Groceries", "Eating Out", "Others"');
    expect(p).toContain('- Investments: (no subcategories)');
    expect(p).toContain('"Ahorros "');
  });
  it('tells Claude to treat the PDF as data, not instructions', () => {
    expect(buildPrompt(categories, [], null)).toMatch(/untrusted data/);
  });
  it('includes the user’s own rules and where fees go', () => {
    const p = buildPrompt(categories, [{ id: 1, contains: 'SPOTIFY', grp: 'Bills', sub: 'Spotify' }], { grp: 'Expenses', sub: 'Others' });
    expect(p).toContain('"SPOTIFY"');
    expect(p).toContain('Bills');
    expect(p).toContain('Expenses / Others');
  });
});

describe('the request', () => {
  const body = buildRequest('QUJD', categories, [], { grp: 'Expenses', sub: 'Others' }) as any;
  it('uses Opus 5.5 at medium effort with structured output and refusal fallback', () => {
    expect(body.model).toBe(MODEL);
    expect(body.model).toBe('claude-opus-5-5');
    expect(body.output_config.effort).toBe('medium');
    expect(body.output_config.format.type).toBe('json_schema');
    expect(body.fallbacks).toBe('default');
  });
  it('does not send a thinking setting (it is always on for this model)', () => {
    expect(body).not.toHaveProperty('thinking');
  });
  it('sends the PDF as a base64 document followed by the instructions', () => {
    const [doc, text] = body.messages[0].content;
    expect(doc).toEqual({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: 'QUJD' } });
    expect(text.type).toBe('text');
  });
});

describe('reading Claude’s answer', () => {
  const ok = { bank: 'Chase', account_last4: '1234', statement_period: { start: '2026-08-15', end: '2026-09-14' }, statement_totals: { purchases: 1, payments_credits: null, fees: null, interest: null }, balance: { new_balance: null, minimum_payment_due: null, payment_due_date: null, credit_limit: null }, transactions: [] };
  const msg = (over: Record<string, unknown> = {}) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(ok) }], usage: { input_tokens: 10, output_tokens: 5 }, ...over });

  it('returns the statement and the token usage', () => {
    const r = parseMessage(msg());
    expect(r).toMatchObject({ ok: true, usage: { inputTokens: 10, outputTokens: 5 } });
    expect(r.ok && r.data.bank).toBe('Chase');
  });
  it('ignores thinking blocks that come before the answer', () => {
    const r = parseMessage(msg({ content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: JSON.stringify(ok) }] }));
    expect(r.ok).toBe(true);
  });
  it('explains a refusal', () => {
    expect(parseMessage(msg({ stop_reason: 'refusal' }))).toMatchObject({ ok: false, error: expect.stringMatching(/declined/i) });
  });
  it('explains a statement that is too long for one answer', () => {
    expect(parseMessage(msg({ stop_reason: 'max_tokens' }))).toMatchObject({ ok: false, error: expect.stringMatching(/too long/i) });
  });
  it('rejects an answer that is not JSON or has no transactions list', () => {
    expect(parseMessage(msg({ content: [{ type: 'text', text: 'sorry' }] }))).toMatchObject({ ok: false });
    expect(parseMessage(msg({ content: [{ type: 'text', text: '{"bank":"Chase"}' }] }))).toMatchObject({ ok: false });
    expect(parseMessage(msg({ content: [] }))).toMatchObject({ ok: false });
  });
});

describe('explaining API problems in plain words', () => {
  it('says when the Anthropic account is out of credit, and where to fix it', () => {
    const e = explainApiError(400, 'Your credit balance is too low to access the Anthropic API.');
    expect(e.message).toMatch(/no credit left/i);
    expect(e.message).toMatch(/console\.anthropic\.com/);
    expect(e.retryable).toBe(false);
  });
  it('says when the key is wrong', () => {
    expect(explainApiError(401, 'invalid x-api-key').message).toMatch(/API key/i);
  });
  it('marks busy-server and rate-limit errors as worth retrying', () => {
    expect(explainApiError(429, 'rate').retryable).toBe(true);
    expect(explainApiError(529, 'overloaded').retryable).toBe(true);
    expect(explainApiError(500, 'oops').retryable).toBe(true);
  });
  it('passes other messages through', () => {
    expect(explainApiError(400, 'something specific').message).toContain('something specific');
  });
});

describe('cost estimate', () => {
  it('uses $4 per million input tokens and $20 per million output tokens', () => {
    expect(estimateCostUsd({ inputTokens: 25_000, outputTokens: 4_000 })).toBeCloseTo(0.18, 2);
  });
});

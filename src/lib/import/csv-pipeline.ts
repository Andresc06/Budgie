import { createHash } from 'node:crypto';
import type { Group } from '@/lib/constants';
import type { Db } from '@/lib/db/client';
import { AppError } from '@/lib/errors';
import { getAccount, saveCsvMapping, type Account } from '@/lib/db/repo/accounts';
import { listCategories, type CategoryMap } from '@/lib/db/repo/setup';
import { listRules } from '@/lib/db/repo/rules';
import { knownFingerprints, ledgerDateAmounts, saveStatement } from '@/lib/db/repo/statements';
import { readCsv, type ChargeSign, type CsvMapping, type CsvRow } from './csv';
import { matchRule, normalizeText, validPair, type ProcessedRow } from './process';
import { suggestForMerchants, tidyMerchant, type AiSuggestion } from './ai-clean';
import type { GeminiClient } from '@/lib/ai/gemini';
import { DEFAULT_FEE_TARGET, type Bank, type Extraction, type Kind, type Rule } from './types';
import type { FileResult } from './pipeline';

export const MAX_CSV_BYTES = 5 * 1024 * 1024;

const PAYMENT = /\b(auto ?pay|autopay|payment|pymt|pmt|thank you)\b/i;
const INTEREST = /interest (charge|charged)|purchase interest/i;
const FEE = /late fee|annual (membership )?fee|foreign transaction|over.?limit fee/i;

/** What kind of row this is, from the amount's sign and the text: card payments are recognized so they can be left out. */
export function classify(description: string, amountCents: number): Kind {
  if (amountCents < 0) return PAYMENT.test(description) ? 'payment' : 'refund';
  if (INTEREST.test(description)) return 'interest';
  if (FEE.test(description)) return 'fee';
  return 'purchase';
}

const dollars = (c: number) => (c / 100).toFixed(2);

/** The most recent category you gave each merchant text, so a merchant you categorized before is filled in again. */
async function pastChoices(db: Db, profileId: number, categories: CategoryMap): Promise<Map<string, { grp: Group; sub: string }>> {
  const rows = await db
    .prepare('SELECT description, raw_description AS raw, grp, sub FROM transactions WHERE profile_id = ? AND grp IS NOT NULL ORDER BY date DESC, id DESC')
    .all(profileId) as { description: string; raw: string; grp: Group; sub: string }[];
  const out = new Map<string, { grp: Group; sub: string }>();
  for (const r of rows) {
    if (!validPair(categories, r.grp, r.sub)) continue;
    for (const key of [r.raw, r.description]) { const k = normalizeText(key); if (k && !out.has(k)) out.set(k, { grp: r.grp, sub: r.sub }); }
  }
  return out;
}

export interface CsvOptions {
  chargeSign?: ChargeSign;
  /** A column mapping the user chose for this import (saved on the account when it works). */
  mapping?: CsvMapping | null;
  /** When given, Gemini cleans the merchant names and suggests a category for rows your rules and history can't place. */
  ai?: GeminiClient | null;
  /** Set when the user asked for AI help but it could not be used (no key), so the review screen can say so. */
  aiUnavailable?: string | null;
}

/**
 * Reads bank CSV files into the review step for one account. Nothing reaches your transactions yet.
 * Card payments are listed but unticked, credits like refunds stay negative, and rows you already have are left out.
 */
export async function runCsvImport(db: Db, profileId: number, accountId: number, files: { name: string; text: string }[], opts: CsvOptions = {}): Promise<FileResult[]> {
  const account = await getAccount(db, profileId, accountId);
  if (!account || account.archived) throw new AppError('Choose one of your accounts.');
  const categories = await listCategories(db, profileId);
  const rules = await listRules(db, profileId);
  const past = await pastChoices(db, profileId, categories);
  const known = await knownFingerprints(db, profileId);
  const fee = validPair(categories, DEFAULT_FEE_TARGET.grp, DEFAULT_FEE_TARGET.sub) ? DEFAULT_FEE_TARGET : null;
  const bank = account.bank ?? account.name;

  const results: FileResult[] = [];
  for (const f of files) {
    if (new TextEncoder().encode(f.text).length > MAX_CSV_BYTES) { results.push({ ok: false, fileName: f.name, error: `“${f.name}” is too big (the limit is 5 MB).` }); continue; }
    const parsed = readCsv(f.text, { mapping: opts.mapping ?? account.csvMapping, chargeSign: opts.chargeSign });
    if (!parsed.mapping) {
      results.push({ ok: false, fileName: f.name, error: parsed.header.length ? `I couldn’t find the date, description and amount columns. The file’s columns are: ${parsed.header.join(', ')}. Choose them when you pick the file.` : `“${f.name}” has no rows to read.` });
      continue;
    }
    if (opts.mapping && parsed.mapping === opts.mapping) await saveCsvMapping(db, profileId, accountId, opts.mapping);
    if (parsed.rows.length === 0) { results.push({ ok: false, fileName: f.name, error: `“${f.name}” has no transactions I could read.${parsed.problems[0] ? ' ' + parsed.problems[0] : ''}` }); continue; }

    const warnings: string[] = [...parsed.problems.slice(0, 5)];
    if (parsed.problems.length > 5) warnings.push(`…and ${parsed.problems.length - 5} more rows that couldn’t be read.`);
    if (account.last4 && parsed.cards.length > 0 && !parsed.cards.includes(account.last4)) {
      warnings.push(`This file is for a card ending ${parsed.cards.join(', ')}, but ${account.name} ends in ${account.last4}. Is this the right account?`);
    }
    if (parsed.cards.length > 1) warnings.push(`This file mixes cards ending ${parsed.cards.join(', ')}. Everything goes into ${account.name}.`);

    // Gemini sees only the merchant text of purchases and refunds (no amounts, dates or account names); card payments are skipped
    let ai: Map<string, AiSuggestion> | null = null;
    if (opts.ai) {
      const asked = await suggestForMerchants(opts.ai, parsed.rows.filter((r) => classify(r.description, r.amountCents) !== 'payment').map((r) => r.description), categories);
      ai = asked.suggestions;
      if (asked.error) warnings.push(`${asked.error} Names were tidied the basic way and no categories were suggested for the rows Gemini missed.`);
    } else if (opts.aiUnavailable) warnings.push(opts.aiUnavailable);

    const { rows, duplicates, payments } = buildRows(parsed.rows, { account, bank, categories, rules, past, known, fee, ai, ledger: await ledgerDateAmounts(db, profileId, ...range(parsed.rows)) });
    if (ai && ai.size > 0) {
      const suggested = rows.filter((r) => r.note.includes(SUGGESTED)).length;
      warnings.push(`Gemini cleaned the names${suggested ? ` and suggested a category for ${suggested} row${suggested === 1 ? '' : 's'}` : ''}. Check the ones marked “${SUGGESTED}” before you add them.`);
    }
    const dates = parsed.rows.map((r) => r.date).sort();
    const extraction: Extraction = {
      bank: bank as Bank,
      account_last4: account.last4,
      statement_period: { start: dates[0], end: dates[dates.length - 1] },
      statement_totals: { purchases: null, payments_credits: null, fees: null, interest: null },
      balance: { new_balance: null, minimum_payment_due: null, payment_due_date: null, credit_limit: null },
      transactions: [],
    };
    const statementId = rows.length === 0 && duplicates > 0
      ? null
      : await saveStatement(db, profileId, { fileName: f.name, extraction, result: { rows, duplicates, payments, warnings, accountId }, source: 'csv' });
    results.push({ ok: true, fileName: f.name, statementId, rows: rows.length, duplicates, payments, warnings, costUsd: 0 });
  }
  return results;
}

/** Shown on a row whose category came from Gemini, not from your rules or history. */
const SUGGESTED = 'Suggested by Gemini';

const range = (rows: CsvRow[]): [string, string] => { const d = rows.map((r) => r.date).sort(); return [d[0], d[d.length - 1]]; };

function buildRows(
  input: CsvRow[],
  ctx: { account: Account; bank: string; categories: CategoryMap; rules: Rule[]; past: Map<string, { grp: Group; sub: string }>; known: Set<string>; fee: { grp: Group; sub: string } | null; ai: Map<string, AiSuggestion> | null; ledger: Map<string, string> },
): { rows: ProcessedRow[]; duplicates: number; payments: number } {
  const rows: ProcessedRow[] = [];
  let duplicates = 0, payments = 0;
  const seen = new Map<string, number>();

  for (const t of input) {
    const kind = classify(t.description, t.amountCents);
    const notes: string[] = [];
    let grp: Group | null = null;
    let sub = '';

    const text = t.description;
    const suggestion = ctx.ai?.get(normalizeText(text));
    const display = suggestion?.name || tidyMerchant(text);
    // your own rules and earlier choices come first, matched on the raw bank text and on the cleaned name
    const rule = matchRule(ctx.rules, text) ?? matchRule(ctx.rules, display);
    const before = ctx.past.get(normalizeText(text)) ?? ctx.past.get(normalizeText(display));
    if (kind === 'payment') notes.push('A card payment, left out unless you tick it');
    else if ((kind === 'fee' || kind === 'interest') && ctx.fee) { grp = ctx.fee.grp; sub = ctx.fee.sub; }
    else if (rule) { grp = rule.grp; sub = rule.sub; }
    else if (before) { grp = before.grp; sub = before.sub; }
    else if (suggestion?.category) { grp = suggestion.category.grp; sub = suggestion.category.sub; notes.push(SUGGESTED); }
    else notes.push('Pick a category');
    if (kind === 'refund') notes.push('Money back: it will reduce its category');

    // same recipe as the PDF import (bank + date + amount + text + occurrence), so a charge imported from either source counts once
    const base = [ctx.bank, t.date, dollars(t.amountCents), normalizeText(t.description)].join('|');
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const fingerprint = 'pdf:' + createHash('sha1').update(`${base}|${n}`).digest('hex');
    if (ctx.known.has(fingerprint)) { duplicates++; continue; }
    ctx.known.add(fingerprint);

    const dup = ctx.ledger.get(`${t.date}|${t.amountCents}`);
    if (dup !== undefined && kind !== 'payment') notes.push(`Looks like a possible duplicate of “${dup}” you already have`);
    if (kind === 'payment') payments++;

    rows.push({
      date: t.date, grp, sub, amountCents: t.amountCents,
      description: display,
      rawDescription: t.description,
      note: notes.join(' · '),
      fingerprint, kind,
      splitWithId: kind === 'payment' ? null : rule?.splitWithId ?? null,
    });
  }
  return { rows, duplicates, payments };
}

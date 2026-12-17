import { createHash } from 'node:crypto';
import { isGroup, type Group } from '@/lib/constants';
import { isIsoDate } from '@/lib/dates';
import type { CategoryMap } from '@/lib/db/repo/setup';
import type { Account } from '@/lib/db/repo/accounts';
import { DEFAULT_FEE_TARGET, type Extraction, type Kind, type Rule } from './types';

export interface ProcessContext {
  categories: CategoryMap;
  rules: Rule[];
  accounts: Account[];
  /** Fingerprints already in your transactions or waiting in review. New ones are added as rows are accepted. */
  knownFingerprints: Set<string>;
  /** "YYYY-MM-DD|cents" → description, for charges you may have typed in by hand. */
  ledgerDateAmounts: Map<string, string>;
}

export interface ProcessedRow {
  date: string;
  grp: Group | null;
  sub: string;
  amountCents: number;
  description: string;
  rawDescription: string;
  note: string;
  fingerprint: string;
  kind: Kind;
  /** Suggested by one of your rules: split equally with this profile. */
  splitWithId: number | null;
}

export interface ProcessResult {
  rows: ProcessedRow[];
  duplicates: number;
  payments: number;
  warnings: string[];
  accountId: number | null;
}

export const normalizeText = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** The first rule whose text appears in the merchant text. Longer rules win over shorter ones. */
export function matchRule(rules: Rule[], text: string): Rule | null {
  const hay = normalizeText(text);
  const sorted = [...rules].sort((a, b) => b.contains.length - a.contains.length);
  return sorted.find((r) => r.contains.trim() && hay.includes(normalizeText(r.contains))) ?? null;
}

export const validPair = (c: CategoryMap, grp: Group, sub: string): boolean => isGroup(grp) && (c[grp].length === 0 ? sub === '' : c[grp].includes(sub));

function pickAccount(x: Extraction, accounts: Account[]): { id: number | null; warning?: string } {
  if (x.bank === 'Other') return { id: null, warning: 'The bank was not recognized, so choose the account yourself.' };
  const candidates = accounts.filter((a) => a.importPdfs && !a.archived && a.bank === x.bank);
  if (candidates.length === 0) {
    return { id: null, warning: `No account is set up for ${x.bank}. Add one in Settings › Accounts with “Import statement PDFs” ticked.` };
  }
  if (candidates.length === 1) return { id: candidates[0].id };
  const byDigits = x.account_last4 ? candidates.filter((a) => a.last4 === x.account_last4) : [];
  if (byDigits.length === 1) return { id: byDigits[0].id };
  return { id: null, warning: `I can’t tell which ${x.bank} account this is. Add each card’s last 4 digits in Settings › Accounts, then import again.` };
}

import { toCents } from '@/lib/money';
const cents = (n: number) => toCents(n) ?? 0;
const dollars = (c: number) => (c / 100).toFixed(2);

/** Compares the rows with the totals printed on the statement (charges and credits are each summed, so the bank's own bucket names don't matter). */
function reconcile(x: Extraction): string[] {
  const printed = x.statement_totals ?? { purchases: null, payments_credits: null, fees: null, interest: null };
  let debits = 0;
  let credits = 0;
  for (const t of x.transactions) {
    if (t.kind === 'purchase' || t.kind === 'fee' || t.kind === 'interest') debits += cents(t.amount);
    else credits += -cents(t.amount);
  }
  const warnings: string[] = [];
  const keys = ['purchases', 'fees', 'interest'] as const;
  if (keys.some((k) => typeof printed[k] === 'number')) {
    const want = keys.reduce((s, k) => s + (typeof printed[k] === 'number' ? Math.abs(cents(printed[k] as number)) : 0), 0);
    if (Math.abs(debits - want) > 2) warnings.push(`Charges: the statement shows ${dollars(want)} but the rows add up to ${dollars(debits)}.`);
  }
  if (typeof printed.payments_credits === 'number') {
    const want = Math.abs(cents(printed.payments_credits));
    if (Math.abs(credits - want) > 2) warnings.push(`Payments/credits: the statement shows ${dollars(want)} but the rows add up to ${dollars(credits)}.`);
  }
  return warnings;
}

export const cleanDescription = (description: string, raw: string): string => (description.trim() ? description : raw).replace(/\s+/g, ' ').trim().slice(0, 60);

/**
 * Turns one statement as Claude read it into rows for review.
 * Card payments are skipped, refunds are negative, fees and interest go to Expenses / Others,
 * your own rules win over Claude, and rows already imported are left out.
 */
export function processStatement(x: Extraction, ctx: ProcessContext): ProcessResult {
  const result: ProcessResult = { rows: [], duplicates: 0, payments: 0, warnings: [], accountId: null };
  const acct = pickAccount(x, ctx.accounts);
  result.accountId = acct.id;
  if (acct.warning) result.warnings.push(acct.warning);
  result.warnings.push(...reconcile(x));

  const fee = validPair(ctx.categories, DEFAULT_FEE_TARGET.grp, DEFAULT_FEE_TARGET.sub) ? DEFAULT_FEE_TARGET : null;
  const seen = new Map<string, number>();

  for (const t of x.transactions) {
    if (t.kind === 'payment') { result.payments++; continue; }

    const notes: string[] = [];
    let grp: Group | null = t.category;
    let sub = t.subcategory;
    let unsure = t.confident === false;

    if ((t.kind === 'fee' || t.kind === 'interest') && fee) { grp = fee.grp; sub = fee.sub; unsure = false; }
    const rule = matchRule(ctx.rules, `${t.raw_description} ${t.description}`);
    if (rule) { grp = rule.grp; sub = rule.sub; unsure = false; }
    const splitWithId = rule?.splitWithId ?? null;
    if (unsure) notes.push('Claude was unsure about this one');
    if (!grp || !validPair(ctx.categories, grp, sub)) {
      notes.push('Category is not in your list, please pick one');
      grp = null;
      sub = '';
    }

    let amountCents = cents(t.amount);
    if ((t.kind === 'refund' || t.kind === 'other_credit') && amountCents > 0) amountCents = -amountCents;
    if (t.kind === 'other_credit') notes.push('A credit or reward, not a refund: check it should be tracked');
    if (t.kind === 'purchase' && amountCents < 0) notes.push('A negative purchase: is this a refund?');

    let date = t.date;
    if (!isIsoDate(date)) {
      date = x.statement_period.end;
      notes.push('Could not read the date, so the end of the statement period was used');
    }

    // bank + date + amount + printed text + occurrence number: two identical charges on one day are both kept,
    // yet importing the same statement twice adds nothing.
    const base = [x.bank, date, dollars(amountCents), normalizeText(t.raw_description)].join('|');
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const fingerprint = 'pdf:' + createHash('sha1').update(`${base}|${n}`).digest('hex');
    if (ctx.knownFingerprints.has(fingerprint)) { result.duplicates++; continue; }
    ctx.knownFingerprints.add(fingerprint);

    const dup = ctx.ledgerDateAmounts.get(`${date}|${amountCents}`);
    if (dup !== undefined) notes.push(`Looks like a possible duplicate of “${dup}” you already have`);
    if (acct.id === null) notes.push('Set the account');

    result.rows.push({
      date, grp, sub, amountCents,
      description: cleanDescription(t.description, t.raw_description),
      rawDescription: t.raw_description,
      note: notes.join(' · '),
      fingerprint, kind: t.kind, splitWithId,
    });
  }
  return result;
}

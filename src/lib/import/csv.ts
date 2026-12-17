// Reads bank CSV downloads. Pure functions only (no database, no Node APIs), so the browser can use them too.
import { isIsoDate } from '@/lib/dates';
import { toCents } from '@/lib/money';

/** Column names (as written in the file's header row) that hold each piece of a transaction. */
export interface CsvMapping {
  date: string;
  description: string;
  /** One signed column... */
  amount?: string;
  /** ...or separate Debit and Credit columns. */
  debit?: string;
  credit?: string;
  card?: string;
}

export type ChargeSign = 'auto' | 'positive' | 'negative';

export interface CsvRow {
  /** ISO date */
  date: string;
  description: string;
  /** Positive = money spent, negative = money back. */
  amountCents: number;
  /** 1-based line number in the file, for messages. */
  line: number;
}

export interface CsvParse {
  header: string[];
  mapping: CsvMapping | null;
  rows: CsvRow[];
  /** Lines that could not be read, in plain words. */
  problems: string[];
  /** Distinct last-4 digits found in a card column. */
  cards: string[];
}

/** Splits CSV text into rows of cells. Handles quotes, doubled quotes, CRLF and a leading byte-order mark. */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// The posting date is the one that counts (it is when the money moved and what the statement shows), so it comes first.
const DATE_NAMES = ['posted date', 'posting date', 'post date', 'transaction date', 'trans date', 'date'];
const DESC_NAMES = ['description', 'merchant', 'payee', 'name', 'details', 'memo'];
const AMOUNT_NAMES = ['amount', 'transaction amount'];
const DEBIT_NAMES = ['debit', 'debits', 'withdrawal', 'withdrawals', 'charge', 'charges'];
const CREDIT_NAMES = ['credit', 'credits', 'deposit', 'deposits', 'payment'];
const CARD_NAMES = ['card no', 'card number', 'card', 'account number', 'account'];

const firstMatch = (header: string[], names: string[]): string | undefined => {
  for (const n of names) { const h = header.find((x) => norm(x) === n); if (h !== undefined) return h; }
  return undefined;
};

/** Works out which columns hold what, from the header row alone. Null when the file isn't one it recognizes. */
export function detectMapping(header: string[]): CsvMapping | null {
  const date = firstMatch(header, DATE_NAMES);
  const description = firstMatch(header, DESC_NAMES);
  const amount = firstMatch(header, AMOUNT_NAMES);
  const debit = firstMatch(header, DEBIT_NAMES);
  const credit = firstMatch(header, CREDIT_NAMES);
  if (!date || !description) return null;
  if (!amount && !(debit && credit)) return null;
  const card = firstMatch(header, CARD_NAMES);
  return { date, description, ...(amount ? { amount } : { debit, credit }), ...(card ? { card } : {}) };
}

/** True when every column the mapping names exists in the header (a saved mapping can go stale). */
export function mappingFits(header: string[], m: CsvMapping): boolean {
  const names = [m.date, m.description, m.amount, m.debit, m.credit, m.card].filter((x): x is string => !!x);
  return names.every((n) => header.includes(n)) && (!!m.amount || (!!m.debit && !!m.credit));
}

/** "$1,234.50", "-12.00", "(12.00)", "12.00-" → number; null when it isn't an amount. Empty gives 0. */
export function parseAmount(raw: string): number | null {
  let s = raw.trim();
  if (s === '') return 0;
  let neg = false;
  if (/^\(.*\)$/.test(s)) { neg = true; s = s.slice(1, -1); }
  if (s.endsWith('-')) { neg = !neg; s = s.slice(0, -1); }
  if (s.startsWith('-')) { neg = !neg; s = s.slice(1); }
  else if (s.startsWith('+')) s = s.slice(1);
  s = s.replace(/[$\s]/g, '').replace(/,/g, '');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(s)) return null;
  const n = Number(s);
  return neg ? -n : n;
}

/** 2026-11-29, 11/29/2026, 11/29/26 and 2026/11/29 → ISO date; null when it isn't a real date. */
export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let y: string, m: string, d: string;
  let hit = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (hit) [, y, m, d] = hit;
  else if ((hit = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2})$/))) {
    [, m, d, y] = hit;
    if (y.length === 2) y = `20${y}`;
  } else return null;
  const iso = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  return isIsoDate(iso) ? iso : null;
}

const last4Of = (s: string): string | null => { const digits = s.replace(/\D/g, ''); return digits.length >= 4 ? digits.slice(-4) : null; };

/**
 * Reads a bank CSV into transactions.
 * With separate Debit and Credit columns the sign is known. With one signed Amount column banks disagree
 * (some show charges as positive, some as negative), so "auto" takes the sign most rows have as the charges.
 */
export function readCsv(text: string, opts: { mapping?: CsvMapping | null; chargeSign?: ChargeSign } = {}): CsvParse {
  const all = parseCsv(text);
  const header = (all[0] ?? []).map((h) => h.trim());
  const empty: CsvParse = { header, mapping: null, rows: [], problems: [], cards: [] };
  if (all.length < 2) return empty;
  const mapping = opts.mapping && mappingFits(header, opts.mapping) ? opts.mapping : detectMapping(header);
  if (!mapping) return empty;

  const col = (name?: string) => (name === undefined ? -1 : header.indexOf(name));
  // when the posting date is blank (a pending row), fall back to the other date column if the file has one
  const otherDate = header.findIndex((h) => h !== mapping.date && DATE_NAMES.includes(norm(h)));
  const ci = { date: col(mapping.date), desc: col(mapping.description), amount: col(mapping.amount), debit: col(mapping.debit), credit: col(mapping.credit), card: col(mapping.card) };
  const problems: string[] = [];
  const cards = new Set<string>();
  const raw: { date: string; description: string; value: number; line: number }[] = [];

  for (let r = 1; r < all.length; r++) {
    const cells = all[r];
    const line = r + 1;
    const get = (i: number) => (i >= 0 ? (cells[i] ?? '').trim() : '');
    const date = parseDate(get(ci.date)) ?? (get(ci.date) === '' && otherDate >= 0 ? parseDate(get(otherDate)) : null);
    if (!date) { problems.push(`Line ${line}: “${get(ci.date)}” is not a date, so the row was skipped.`); continue; }
    let value: number | null;
    if (ci.amount >= 0) value = parseAmount(get(ci.amount));
    else {
      const d = parseAmount(get(ci.debit)), c = parseAmount(get(ci.credit));
      value = d === null || c === null ? null : Math.abs(d) - Math.abs(c); // debit = money out, credit = money back
    }
    if (value === null) { problems.push(`Line ${line}: the amount isn’t a number, so the row was skipped.`); continue; }
    if (value === 0 && get(ci.desc) === '') continue;
    const card = last4Of(get(ci.card));
    if (card) cards.add(card);
    raw.push({ date, description: get(ci.desc), value, line });
  }

  let flip = false;
  if (ci.amount >= 0) {
    const sign = opts.chargeSign ?? 'auto';
    if (sign === 'negative') flip = true;
    else if (sign === 'auto') flip = raw.filter((x) => x.value < 0).length > raw.filter((x) => x.value > 0).length;
  }
  const rows: CsvRow[] = raw.map((x) => ({ date: x.date, description: x.description, amountCents: toCents(flip ? -x.value : x.value) ?? 0, line: x.line }));
  return { header, mapping, rows, problems, cards: [...cards] };
}

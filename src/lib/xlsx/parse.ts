import ExcelJS from 'exceljs';
import { GROUPS, isGroup, type AccountType, type Group } from '@/lib/constants';
import { isIsoDate, isoFromUtc, monthKey, monthLabel } from '@/lib/dates';
import { toCents } from '@/lib/money';

export type TxIssue = 'missing-date' | 'off-tab' | 'uncategorized' | 'missing-sub' | 'unknown-sub';

export interface ParsedTx {
  tab: string;
  row: number;
  date: string;
  grp: Group | null;
  sub: string;
  amountCents: number;
  description: string;
  account: string | null;
  issues: TxIssue[];
}

export interface ParsedBudget {
  year: number | null;
  categories: { grp: Group; subs: string[] }[];
  accounts: { name: string; type: AccountType; bank: string | null; importPdfs: boolean }[];
  bills: { name: string; cycle: string; dueDay: number | null; amountCents: number | null }[];
  goals: { name: string; targetCents: number | null; startingCents: number; monthlyCents: number | null; notes: string }[];
  debts: { name: string; balanceCents: number | null; dueDay: number | null; minPaymentCents: number | null; interest: string | null; notes: string }[];
  budgets: { month: string; grp: Group; sub: string; plannedCents: number }[];
  /** The rollover the first month tab started with (the sheet's "Rollover" row), if it had one. */
  opening: { month: string; cents: number } | null;
  transactions: ParsedTx[];
  /** Plain-language notes about rows that were unusual, so nothing is changed silently. */
  notes: string[];
}

const MONTH_TABS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const FIRST_ROW = 71; // the tracker starts under the header in row 70

type Value = string | number | Date | null;

/** Reads a cell as text, a number or a date. Formulas give their saved result; empty or error cells give null. */
function value(ws: ExcelJS.Worksheet, row: number, col: number): Value {
  const v = ws.getCell(row, col).value as unknown;
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (Array.isArray(o.richText)) return (o.richText as { text: string }[]).map((t) => t.text).join('') || null;
    if ('result' in o) {
      const r = o.result;
      if (r instanceof Date || typeof r === 'number') return r;
      if (typeof r === 'string') return r === '' ? null : r;
      return null;
    }
    if (typeof o.text === 'string') return o.text || null;
    return null;
  }
  if (typeof v === 'string') return v === '' ? null : v;
  return typeof v === 'number' ? v : null;
}

const text = (ws: ExcelJS.Worksheet, row: number, col: number): string | null => {
  const v = value(ws, row, col);
  return typeof v === 'string' ? v : typeof v === 'number' ? String(v) : null;
};

const num = (ws: ExcelJS.Worksheet, row: number, col: number): number | null => {
  const v = value(ws, row, col);
  return typeof v === 'number' ? v : null;
};

/** First number found in a merged block of columns (the amount sits in one of several merged cells). */
function firstNumber(ws: ExcelJS.Worksheet, row: number, from: number, to: number): number | null {
  for (let c = from; c <= to; c++) {
    const n = num(ws, row, c);
    if (n !== null) return n;
  }
  return null;
}

function firstText(ws: ExcelJS.Worksheet, row: number, from: number, to: number): string | null {
  for (let c = from; c <= to; c++) {
    const t = text(ws, row, c);
    if (t !== null) return t;
  }
  return null;
}

function findHeaderRow(ws: ExcelJS.Worksheet, col: number, label: string, secondCol: number, secondLabel: string): number | null {
  const last = Math.min(ws.rowCount, 200);
  for (let r = 1; r <= last; r++) {
    if ((text(ws, r, col) ?? '').trim().toUpperCase() === label && (text(ws, r, secondCol) ?? '').trim().toUpperCase().startsWith(secondLabel)) return r;
  }
  return null;
}

function guessAccount(name: string): { type: AccountType; bank: string | null } {
  const n = name.toLowerCase();
  let bank: string | null = null;
  if (/chase/.test(n)) bank = 'Chase';
  else if (/bofa|bank of america|boa\b/.test(n)) bank = 'Bank of America';
  else if (/capital one|quicksilver|savor|venture/.test(n)) bank = 'Capital One';
  else if (/amex|american express/.test(n)) bank = 'American Express';
  else if (/discover/.test(n)) bank = 'Discover';
  let type: AccountType = 'credit';
  if (/^cash\b/.test(n)) type = 'cash';
  else if (/^debito|debit|checking/.test(n)) type = 'checking';
  else if (/saving|ahorro/.test(n)) type = 'savings';
  return { type, bank };
}

const PLANNED_BLOCKS: { grp: Group; rows: [number, number]; nameCol: number; amountCol: number }[] = [
  { grp: 'Income', rows: [21, 40], nameCol: 9, amountCol: 12 },
  { grp: 'Expenses', rows: [21, 40], nameCol: 16, amountCol: 18 },
  { grp: 'Bills', rows: [21, 40], nameCol: 23, amountCol: 27 },
  { grp: 'Savings', rows: [46, 65], nameCol: 9, amountCol: 12 },
  { grp: 'Investments', rows: [46, 65], nameCol: 16, amountCol: 18 },
  { grp: 'Debts', rows: [46, 65], nameCol: 23, amountCol: 27 },
];

export function parseWorkbook(wb: ExcelJS.Workbook): ParsedBudget {
  const notes: string[] = [];
  const out: ParsedBudget = { year: null, categories: [], accounts: [], bills: [], goals: [], debts: [], budgets: [], opening: null, transactions: [], notes };

  const setup = wb.getWorksheet('Setup');
  const data = wb.getWorksheet('Data');

  // ----- year
  if (setup) out.year = num(setup, 18, 2);
  const monthTabs = MONTH_TABS.map((name, i) => ({ name, index: i + 1, ws: wb.getWorksheet(name) })).filter((t): t is { name: string; index: number; ws: ExcelJS.Worksheet } => !!t.ws);
  if (out.year === null) {
    for (const t of monthTabs) {
      for (let r = FIRST_ROW; r <= Math.min(t.ws.rowCount, 400) && out.year === null; r++) {
        const d = value(t.ws, r, 2);
        if (d instanceof Date) out.year = d.getUTCFullYear();
      }
    }
  }

  // ----- categories (Data!B5:W10: group in B, subcategories from D across)
  const subsByGroup = new Map<Group, string[]>();
  if (data) {
    for (let r = 5; r <= 10; r++) {
      const g = (text(data, r, 2) ?? '').trim();
      if (!isGroup(g)) continue;
      const subs: string[] = [];
      for (let c = 4; c <= 30; c++) {
        const s = text(data, r, c);
        if (s !== null && s.trim() !== '') subs.push(s);
      }
      subsByGroup.set(g, subs);
    }
  }
  out.categories = GROUPS.map((grp) => ({ grp, subs: subsByGroup.get(grp) ?? [] }));
  const hasCategoryList = subsByGroup.size > 0;

  // ----- accounts (payment methods, Setup!G18:G27)
  if (setup) {
    for (let r = 18; r <= 27; r++) {
      const name = text(setup, r, 7);
      if (!name || !name.trim()) continue;
      const g = guessAccount(name.trim());
      out.accounts.push({ name: name.trim(), type: g.type, bank: g.bank, importPdfs: g.type === 'credit' });
    }
  }

  // ----- bills, debts, goals
  if (setup) {
    const billsHeader = findHeaderRow(setup, 2, 'BILLS', 4, 'BILLING') ?? 31;
    for (let r = billsHeader + 1; r <= billsHeader + 20; r++) {
      const name = text(setup, r, 2);
      if (!name || !name.trim() || name.trim().toUpperCase() === 'TOTAL') continue;
      const amount = firstNumber(setup, r, 8, 11);
      const due = num(setup, r, 6);
      out.bills.push({ name: name.trim(), cycle: (text(setup, r, 4) ?? 'Monthly').trim(), dueDay: due === null ? null : Math.round(due), amountCents: amount === null ? null : toCents(amount) });
    }

    const debtsHeader = findHeaderRow(setup, 2, 'DEBTS', 4, 'BALANCE') ?? 55;
    for (let r = debtsHeader + 1; r <= debtsHeader + 20; r++) {
      const name = text(setup, r, 2);
      if (!name || !name.trim() || name.trim().toUpperCase() === 'TOTAL') continue;
      const bal = firstNumber(setup, r, 4, 5);
      const due = num(setup, r, 6);
      const min = firstNumber(setup, r, 8, 11);
      const rate = value(setup, r, 12) ?? value(setup, r, 13);
      out.debts.push({
        name: name.trim(),
        balanceCents: bal === null ? null : toCents(bal),
        dueDay: due === null ? null : Math.round(due),
        minPaymentCents: min === null ? null : toCents(min),
        interest: typeof rate === 'number' ? (rate < 1 ? `${+(rate * 100).toFixed(2)}%` : `${rate}%`) : typeof rate === 'string' ? rate : null,
        notes: firstText(setup, r, 16, 21) ?? '',
      });
    }

    const goalsHeader = findHeaderRow(setup, 23, 'SAVINGS', 29, 'GOAL') ?? 55;
    for (let r = goalsHeader + 1; r <= goalsHeader + 20; r++) {
      const name = text(setup, r, 23);
      if (!name || !name.trim() || name.trim().toUpperCase() === 'TOTAL') continue;
      const target = firstNumber(setup, r, 29, 32);
      const start = firstNumber(setup, r, 33, 36);
      const monthly = firstNumber(setup, r, 37, 40);
      out.goals.push({
        name,
        targetCents: target === null ? null : toCents(target),
        startingCents: start === null ? 0 : toCents(start) ?? 0,
        monthlyCents: monthly === null ? null : toCents(monthly),
        notes: firstText(setup, r, 41, 47) ?? '',
      });
    }
  }

  // ----- planned amounts and transactions, month by month
  const canonicalSub = (grp: Group, sub: string): { sub: string; known: boolean } => {
    const subs = subsByGroup.get(grp) ?? [];
    if (subs.includes(sub)) return { sub, known: true };
    const loose = subs.find((s) => s.trim().toLowerCase() === sub.trim().toLowerCase());
    return loose !== undefined ? { sub: loose, known: true } : { sub, known: false };
  };

  for (const tab of monthTabs) {
    const ws = tab.ws;
    const expectedMonth = out.year !== null ? `${out.year}-${String(tab.index).padStart(2, '0')}` : null;

    // the first month's "Rollover" row (budget column E, row 31) is the balance you started with
    if (expectedMonth && out.opening === null) {
      const start = num(ws, 31, 5);
      if (start !== null && start !== 0) out.opening = { month: expectedMonth, cents: toCents(start)! };
    }

    if (expectedMonth) {
      for (const b of PLANNED_BLOCKS) {
        for (let r = b.rows[0]; r <= b.rows[1]; r++) {
          const name = text(ws, r, b.nameCol);
          const amount = num(ws, r, b.amountCol);
          if (!name || !name.trim() || amount === null || amount <= 0) continue;
          out.budgets.push({ month: expectedMonth, grp: b.grp, sub: name, plannedCents: toCents(amount)! });
        }
      }
    }

    let uncategorized = 0;
    const last = Math.min(ws.rowCount, 1000);
    for (let r = FIRST_ROW; r <= last; r++) {
      const rawDate = value(ws, r, 2);
      const rawGroup = text(ws, r, 4);
      const rawSub = text(ws, r, 8);
      const rawAmount = value(ws, r, 12);
      const description = (text(ws, r, 13) ?? '').trim();
      const account = (text(ws, r, 17) ?? '').trim() || null;
      const amountCents = toCents(rawAmount);

      const hasAnything = rawDate !== null || rawGroup !== null || rawSub !== null || description !== '' || amountCents !== null;
      if (!hasAnything) continue;
      if (amountCents === null) {
        notes.push(`${tab.name} row ${r}: the amount is missing or not a number (“${description || rawGroup || ''}”), so this row was skipped.`);
        continue;
      }

      const issues: TxIssue[] = [];
      let date: string;
      if (rawDate instanceof Date) date = isoFromUtc(rawDate);
      else if (typeof rawDate === 'string' && isIsoDate(rawDate.trim())) date = rawDate.trim();
      else {
        date = `${out.year ?? new Date().getFullYear()}-${String(tab.index).padStart(2, '0')}-01`;
        issues.push('missing-date');
        notes.push(`${tab.name} row ${r}: no date, so it was placed on ${monthLabel(date.slice(0, 7))} 1${description ? ` (“${description}”)` : ''}.`);
      }
      if (!issues.includes('missing-date')) {
        const tabMonth = expectedMonth ?? null;
        const mismatch = tabMonth ? monthKey(date) !== tabMonth : Number(date.slice(5, 7)) !== tab.index;
        if (mismatch) {
          issues.push('off-tab');
          notes.push(`${tab.name} row ${r}: the date is in ${monthLabel(monthKey(date))} but the row is on the ${tab.name} tab. The date was kept as typed${description ? ` (“${description}”)` : ''}.`);
        }
      }

      const groupText = rawGroup ? rawGroup.trim() : null;
      const grp: Group | null = groupText && isGroup(groupText) ? groupText : null;
      let sub = rawSub ?? '';
      if (grp === null) {
        issues.push('uncategorized');
        uncategorized++;
      } else if (sub === '') {
        if ((subsByGroup.get(grp) ?? []).length > 0) {
          issues.push('missing-sub');
          notes.push(`${tab.name} row ${r}: ${grp} with no subcategory (“${description}”). It was kept without one.`);
        }
      } else if (hasCategoryList) {
        const c = canonicalSub(grp, sub);
        sub = c.sub;
        if (!c.known) {
          issues.push('unknown-sub');
          notes.push(`${tab.name} row ${r}: subcategory “${sub}” is not in your ${grp} list. It was kept and will be added to the list.`);
        }
      }

      out.transactions.push({ tab: tab.name, row: r, date, grp, sub, amountCents, description, account, issues });
    }
    if (uncategorized > 0) notes.push(`${tab.name}: ${uncategorized} row${uncategorized === 1 ? ' has' : 's have'} no category yet.`);
  }

  return out;
}

/** Reads an .xlsx file (a path or the bytes of an uploaded file). */
export async function readWorkbook(input: string | ArrayBuffer | Uint8Array): Promise<ParsedBudget> {
  const wb = new ExcelJS.Workbook();
  if (typeof input === 'string') await wb.xlsx.readFile(input);
  else await wb.xlsx.load(Buffer.from(input as ArrayBuffer) as unknown as ArrayBuffer);
  return parseWorkbook(wb);
}

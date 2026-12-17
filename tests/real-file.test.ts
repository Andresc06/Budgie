// Optional check against a real "Budget" workbook. Your file is never copied into the project.
// Run:  BUDGET_XLSX="/path/to/Budget 2026.xlsx" npx vitest run tests/real-file.test.ts
import { describe, it, expect } from 'vitest';
import ExcelJS from 'exceljs';
import { openDb } from '@/lib/db/client';
import { createProfile } from '@/lib/db/repo/profiles';
import { importBudget } from '@/lib/xlsx/import';
import { parseWorkbook } from '@/lib/xlsx/parse';
import { rolloverFor } from '@/lib/db/repo/rollover';

const file = process.env.BUDGET_XLSX;

describe.skipIf(!file)('your real workbook', () => {
  it('reproduces the totals your own sheet shows, month by month', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(file!);
    const parsed = parseWorkbook(wb);

    const sheetTotal = (tab: string, addr: string) => {
      const v = wb.getWorksheet(tab)!.getCell(addr).value as unknown;
      const r = v && typeof v === 'object' && 'result' in (v as object) ? (v as { result: unknown }).result : v;
      return typeof r === 'number' ? Math.round(r * 100) : 0;
    };
    // Your sheet adds up rows by subcategory name, so a row with no subcategory is not in its totals.
    const mine = (tab: string, grp: string, includeNoSub: boolean) =>
      parsed.transactions.filter((t) => t.tab === tab && t.grp === grp && (includeNoSub || t.sub !== '')).reduce((s, t) => s + t.amountCents, 0);

    const rows: string[] = [];
    for (const tab of ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT']) {
      const checks: [string, string, string][] = [['Income', 'N41', 'income'], ['Expenses', 'T41', 'expenses'], ['Bills', 'AC41', 'bills']];
      for (const [grp, cell, label] of checks) {
        const expected = sheetTotal(tab, cell);
        const got = mine(tab, grp, false);
        rows.push(`${tab} ${label}: sheet ${expected / 100} app ${got / 100}`);
        expect(got, `${tab} ${label}`).toBe(expected);
      }
    }
    console.log(rows.join('\n'));
  });

  it('imports everything into a fresh profile, and a second import adds nothing', async () => {
    const parsed = parseWorkbook(await (async () => { const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(file!); return wb; })());
    const db = openDb(':memory:');
    const p = await createProfile(db, { name: 'Andres', password: 'password123' });
    const first = await importBudget(db, p.id, parsed);
    const second = await importBudget(db, p.id, parsed);
    console.log(JSON.stringify({ ...first, notes: `${first.notes.length} notes` }, null, 2));
    expect(first.transactionsAdded).toBe(parsed.transactions.length);
    expect(second.transactionsAdded).toBe(0);
    expect(second.transactionsSkipped).toBe(parsed.transactions.length);
    const money = await db.prepare('SELECT COUNT(*) AS n, SUM(amount_cents) AS total FROM transactions WHERE profile_id = ?').get(p.id) as { n: number; total: number };
    expect(money.total).toBe(parsed.transactions.reduce((s, t) => s + t.amountCents, 0));
  });
  it('the rollover matches your sheet\'s Rollover row and Total remaining for every month', async () => {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(file!);
    const parsed = parseWorkbook(wb);
    const db = openDb(':memory:');
    const p = await createProfile(db, { name: 'Real', password: '' });
    await importBudget(db, p.id, parsed);
    const cell = (tab: string, addr: string) => {
      const v = wb.getWorksheet(tab)!.getCell(addr).value as unknown;
      const r = v && typeof v === 'object' && 'result' in (v as object) ? (v as { result: unknown }).result : v;
      return typeof r === 'number' ? Math.round(r * 100) : null;
    };
    // October is left out of "total remaining": in the file its formulas have no saved result (its rows are uncategorized).
    // Its rollover (what September carried out) is still checked.
    const tabs = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT'];
    const monthOf = (i: number) => `${parsed.year}-${String(i + 1).padStart(2, '0')}`;
    const rows: string[] = [];
    // Two known differences from your sheet, both by design: the app counts a row in the month of its DATE (the sheet
    // counts it in its TAB), and it counts spending rows that have no subcategory (the sheet's SUMIF-by-name misses them).
    const gap = (upToMonth: string) => parsed.transactions.reduce((sum, t) => {
      if (!t.grp) return sum;
      const signed = t.grp === 'Income' ? t.amountCents : -t.amountCents;
      const tabMonth = monthOf(tabs.indexOf(t.tab));
      const sheetCounts = t.sub !== '' && tabMonth <= upToMonth ? 1 : 0;
      const appCounts = (t.date ?? tabMonth).slice(0, 7) <= upToMonth ? 1 : 0;
      return sum + signed * (appCounts - sheetCounts);
    }, 0);
    for (const [i, tab] of tabs.entries()) {
      const month = monthOf(i);
      const r = (await rolloverFor(db, p.id, month))!;
      rows.push(`${tab}: rollover sheet ${(cell(tab, 'G21') ?? 0) / 100} app ${r.inCents / 100} | remaining sheet ${(cell(tab, 'G28') ?? 0) / 100} app ${r.outCents / 100}`);
      if (tab !== 'OCT') expect(r.outCents, `${tab} total remaining`).toBe(cell(tab, 'G28')! + gap(month));
      if (i > 0) expect(r.inCents, `${tab} rollover`).toBe((tab === 'OCT' ? cell('SEP', 'G28')! : cell(tab, 'G21')!) + gap(monthOf(i - 1)));
      else expect(r.inCents).toBe(cell(tab, 'G21'));
    }
    console.log(rows.join('\n'));
  });
});

import { setOpeningIfUnset } from '@/lib/db/repo/rollover';
import type { Db } from '@/lib/db/client';
import { AppError } from '@/lib/errors';
import { addCategory } from '@/lib/db/repo/setup';
import { ensureAccount } from '@/lib/db/repo/accounts';
import { assignFingerprints } from './fingerprint';
import type { ParsedBudget, TxIssue } from './parse';

export interface ImportReport {
  transactionsAdded: number;
  transactionsSkipped: number;
  categoriesAdded: number;
  accountsAdded: number;
  billsAdded: number;
  goalsAdded: number;
  debtsAdded: number;
  budgetsAdded: number;
  openingSet: boolean;
  uncategorized: number;
  flagged: number;
  notes: string[];
}

const FLAG_TEXT: Partial<Record<TxIssue, string>> = {
  'missing-date': 'The date was missing in the spreadsheet',
  'off-tab': 'The date is in a different month than its spreadsheet tab',
  'missing-sub': 'Needs a subcategory',
  'uncategorized': 'Needs a category',
  'unknown-sub': 'The subcategory is not in your categories',
};

/**
 * Puts a parsed workbook into one profile, all or nothing.
 * Safe to repeat: things that already exist are left alone, so the same file never adds duplicates
 * and anything you changed in the app is kept.
 */
export async function importBudget(db: Db, profileId: number, parsed: ParsedBudget): Promise<ImportReport> {
  const report: ImportReport = {
    transactionsAdded: 0, transactionsSkipped: 0, categoriesAdded: 0, accountsAdded: 0, billsAdded: 0,
    goalsAdded: 0, debtsAdded: 0, budgetsAdded: 0, openingSet: false, uncategorized: 0, flagged: 0, notes: [...parsed.notes],
  };

  await db.transaction(async (db) => {
        // categories: the list from the sheet, plus anything the transactions use that is missing from it
        for (const g of parsed.categories) for (const sub of g.subs) if (await addCategory(db, profileId, g.grp, sub)) report.categoriesAdded++;
        for (const t of parsed.transactions) {
          if (t.grp && t.sub && await addCategory(db, profileId, t.grp, t.sub)) report.categoriesAdded++;
        }

        // accounts
        const accountIds = new Map<string, number>();
        for (const a of parsed.accounts) {
          const r = await ensureAccount(db, profileId, { name: a.name, type: a.type, bank: a.bank, importPdfs: a.importPdfs });
          accountIds.set(a.name, r.id);
          if (r.created) report.accountsAdded++;
        }
        for (const t of parsed.transactions) {
          if (t.account && !accountIds.has(t.account)) {
            const r = await ensureAccount(db, profileId, { name: t.account, type: 'credit' });
            accountIds.set(t.account, r.id);
            if (r.created) report.accountsAdded++;
          }
        }

        // the starting rollover, only if you haven't set one yourself
        if (parsed.opening) report.openingSet = await setOpeningIfUnset(db, profileId, parsed.opening.cents, parsed.opening.month);

        // bills, goals, debts, planned amounts: never overwrite what is already there
        const addBill = db.prepare('INSERT OR IGNORE INTO bills (profile_id, name, cycle, due_day, amount_cents) VALUES (?, ?, ?, ?, ?)');
        for (const b of parsed.bills) report.billsAdded += (await addBill.run(profileId, b.name, b.cycle, b.dueDay, b.amountCents)).changes;

        const addGoal = db.prepare('INSERT OR IGNORE INTO goals (profile_id, name, target_cents, starting_cents, monthly_cents, notes, sort) VALUES (?, ?, ?, ?, ?, ?, ?)');
        for (const [i, g] of parsed.goals.entries()) report.goalsAdded += (await addGoal.run(profileId, g.name, g.targetCents, g.startingCents, g.monthlyCents, g.notes, i)).changes;

        const addDebt = db.prepare('INSERT OR IGNORE INTO debts (profile_id, name, balance_cents, due_day, min_payment_cents, interest, notes) VALUES (?, ?, ?, ?, ?, ?, ?)');
        for (const d of parsed.debts) report.debtsAdded += (await addDebt.run(profileId, d.name, d.balanceCents, d.dueDay, d.minPaymentCents, d.interest, d.notes)).changes;

        const addBudget = db.prepare('INSERT OR IGNORE INTO budgets (profile_id, month, grp, sub, planned_cents) VALUES (?, ?, ?, ?, ?)');
        for (const b of parsed.budgets) report.budgetsAdded += (await addBudget.run(profileId, b.month, b.grp, b.sub, b.plannedCents)).changes;

        // transactions
        const fingerprints = assignFingerprints(parsed.transactions.map((t) => ({ date: t.date, grp: t.grp, sub: t.sub, amountCents: t.amountCents, description: t.description, account: t.account })));
        const addTx = db.prepare(
          `INSERT OR IGNORE INTO transactions (profile_id, date, grp, sub, amount_cents, description, raw_description, account_id, source, flag, fingerprint)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'sheet', ?, ?)`,
        );
        for (const [i, t] of parsed.transactions.entries()) {
          if (!Number.isInteger(t.amountCents)) throw new AppError(`${t.tab} row ${t.row} has an amount that cannot be read.`);
          const flag = t.issues.map((x) => FLAG_TEXT[x]).filter(Boolean).join('; ') || null;
          if (t.grp === null) report.uncategorized++;
          if (flag) report.flagged++;
          const info = await addTx.run(profileId, t.date, t.grp, t.sub, t.amountCents, t.description, t.description, t.account ? accountIds.get(t.account) ?? null : null, flag, fingerprints[i]);
          if (info.changes > 0) report.transactionsAdded++;
          else report.transactionsSkipped++;
        }
      });

  return report;
}

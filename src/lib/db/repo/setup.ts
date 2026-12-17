import type { Db } from '@/lib/db/client';
import { AppError } from '@/lib/errors';
import { GROUPS, isGroup, type Group } from '@/lib/constants';

export type CategoryMap = Record<Group, string[]>;

export async function listCategories(db: Db, profileId: number): Promise<CategoryMap> {
  const out = Object.fromEntries(GROUPS.map((g) => [g, [] as string[]])) as CategoryMap;
  const rows = await db.prepare('SELECT grp, name FROM categories WHERE profile_id = ? ORDER BY sort, id').all(profileId) as { grp: Group; name: string }[];
  for (const r of rows) out[r.grp].push(r.name);
  return out;
}

/** Adds a subcategory. Names are kept exactly as typed (including trailing spaces, like "Ahorros " in the sheet). */
export async function addCategory(db: Db, profileId: number, grp: string, name: string): Promise<boolean> {
  if (!isGroup(grp)) throw new AppError('Choose a category group.');
  if (!name.trim()) throw new AppError('Enter a name.');
  const next = (await db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM categories WHERE profile_id = ? AND grp = ?').get(profileId, grp) as { n: number }).n;
  return (await db.prepare('INSERT OR IGNORE INTO categories (profile_id, grp, name, sort) VALUES (?, ?, ?, ?)').run(profileId, grp, name, next)).changes > 0;
}

/** How many transactions use each subcategory, keyed "Group|Subcategory". */
export async function categoryUsage(db: Db, profileId: number): Promise<Map<string, number>> {
  const rows = await db.prepare('SELECT grp, sub, COUNT(*) AS n FROM transactions WHERE profile_id = ? AND grp IS NOT NULL GROUP BY grp, sub').all(profileId) as { grp: string; sub: string; n: number }[];
  return new Map(rows.map((r) => [`${r.grp}|${r.sub}`, r.n]));
}

/** Renames a subcategory and updates every transaction and planned amount that used the old name. */
export async function renameCategory(db: Db, profileId: number, grp: string, oldName: string, newName: string): Promise<void> {
  if (!isGroup(grp)) throw new AppError('Choose a category group.');
  if (!newName.trim()) throw new AppError('Enter a name.');
  if (!await db.prepare('SELECT 1 FROM categories WHERE profile_id = ? AND grp = ? AND name = ?').get(profileId, grp, oldName)) {
    throw new AppError('Category not found.');
  }
  if (newName !== oldName && await db.prepare('SELECT 1 FROM categories WHERE profile_id = ? AND grp = ? AND name = ?').get(profileId, grp, newName)) {
    throw new AppError('You already have a category with that name.');
  }
  await db.transaction(async (db) => {
        await db.prepare('UPDATE categories SET name = ? WHERE profile_id = ? AND grp = ? AND name = ?').run(newName, profileId, grp, oldName);
        await db.prepare('UPDATE transactions SET sub = ? WHERE profile_id = ? AND grp = ? AND sub = ?').run(newName, profileId, grp, oldName);
        await db.prepare('UPDATE budgets SET sub = ? WHERE profile_id = ? AND grp = ? AND sub = ?').run(newName, profileId, grp, oldName);
      });
}

/** Deletes a subcategory nothing uses. If transactions use it, say so instead (rename it or move them first). */
export async function deleteCategory(db: Db, profileId: number, grp: string, name: string): Promise<void> {
  if (!isGroup(grp)) throw new AppError('Choose a category group.');
  const used = (await categoryUsage(db, profileId)).get(`${grp}|${name}`) ?? 0;
  if (used > 0) {
    throw new AppError(`${used} transactions use “${name.trim()}”. Move them to another category first, or rename it instead.`);
  }
  await db.transaction(async (db) => {
        await db.prepare('DELETE FROM budgets WHERE profile_id = ? AND grp = ? AND sub = ?').run(profileId, grp, name);
        await db.prepare('DELETE FROM categories WHERE profile_id = ? AND grp = ? AND name = ?').run(profileId, grp, name);
      });
}

const DEFAULTS: CategoryMap = {
  Income: ['Paycheck', 'Bonus', 'Other income'],
  Expenses: ['Groceries', 'Eating Out', 'Gas', 'Shopping', 'Entertainment', 'Health', 'Gifts', 'Others'],
  Bills: ['Rent', 'Electricity', 'Internet', 'Mobile', 'Insurance', 'Subscriptions'],
  Savings: ['Emergency fund'],
  Investments: [],
  Debts: [],
};

export async function seedDefaultCategories(db: Db, profileId: number): Promise<void> {
  await db.transaction(async (db) => {
        for (const g of GROUPS) for (const name of DEFAULTS[g]) await addCategory(db, profileId, g, name);
      });
}

/** Copies someone's setup (never their transactions) into another profile. */
export async function copySetup(db: Db, fromId: number, toId: number, what: { categories?: boolean; bills?: boolean; goals?: boolean; budgets?: boolean }): Promise<void> {
  await db.transaction(async (db) => {
        if (what.categories) {
          await db.prepare('INSERT OR IGNORE INTO categories (profile_id, grp, name, sort) SELECT ?, grp, name, sort FROM categories WHERE profile_id = ?').run(toId, fromId);
        }
        if (what.bills) {
          await db.prepare('INSERT OR IGNORE INTO bills (profile_id, name, cycle, due_day, amount_cents) SELECT ?, name, cycle, due_day, amount_cents FROM bills WHERE profile_id = ?').run(toId, fromId);
        }
        if (what.goals) {
          await db.prepare('INSERT OR IGNORE INTO goals (profile_id, name, target_cents, starting_cents, monthly_cents, notes, sort) SELECT ?, name, target_cents, 0, monthly_cents, notes, sort FROM goals WHERE profile_id = ?').run(toId, fromId);
        }
        if (what.budgets) {
          await db.prepare('INSERT OR IGNORE INTO budgets (profile_id, month, grp, sub, planned_cents) SELECT ?, month, grp, sub, planned_cents FROM budgets WHERE profile_id = ?').run(toId, fromId);
        }
      });
}

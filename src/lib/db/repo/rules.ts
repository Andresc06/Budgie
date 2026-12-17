import type { Db } from '@/lib/db/client';
import { AppError } from '@/lib/errors';
import { isGroup, type Group } from '@/lib/constants';
import { listCategories } from '@/lib/db/repo/setup';
import { getProfile } from '@/lib/db/repo/profiles';
import type { Rule } from '@/lib/import/types';

export async function listRules(db: Db, profileId: number): Promise<Rule[]> {
  const rows = await db.prepare('SELECT id, contains, grp, sub, split_with_id FROM rules WHERE profile_id = ? ORDER BY contains COLLATE NOCASE').all(profileId) as { id: number; contains: string; grp: Group; sub: string; split_with_id: number | null }[];
  return rows.map((r) => ({ id: r.id, contains: r.contains, grp: r.grp, sub: r.sub, splitWithId: r.split_with_id }));
}

/** "If a statement line contains this text, use this category." The category must be one of your own. */
export async function addRule(db: Db, profileId: number, input: { contains: string; grp: string; sub: string; splitWithId?: number | null }): Promise<void> {
  const contains = input.contains.trim();
  if (!contains) throw new AppError('Enter the text to look for, like SPOTIFY.');
  if (!isGroup(input.grp)) throw new AppError('Choose a category.');
  const subs = (await listCategories(db, profileId))[input.grp];
  if (subs.length > 0 ? !subs.includes(input.sub) : input.sub !== '') throw new AppError('Choose a subcategory from your list.');
  if (await db.prepare('SELECT 1 FROM rules WHERE profile_id = ? AND contains = ?').get(profileId, contains)) {
    throw new AppError('You already have a rule for that text.');
  }
  const withId = input.splitWithId ?? null;
  if (withId !== null) {
    if (withId === profileId) throw new AppError('You can’t share with yourself.');
    if (!await getProfile(db, withId)) throw new AppError('That profile doesn’t exist.');
  }
  await db.prepare('INSERT INTO rules (profile_id, contains, grp, sub, split_with_id) VALUES (?, ?, ?, ?, ?)').run(profileId, contains, input.grp, input.sub, withId);
}

export async function deleteRule(db: Db, profileId: number, id: number): Promise<void> {
  if ((await db.prepare('DELETE FROM rules WHERE id = ? AND profile_id = ?').run(id, profileId)).changes === 0) throw new AppError('Rule not found.');
}

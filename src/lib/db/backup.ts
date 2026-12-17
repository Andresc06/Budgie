import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Db } from '@/lib/db/client';
import { exportProfileData } from '@/lib/db/repo/export';

/** Saves a copy of the whole database next to it in a `backups` folder. Returns the file path. */
export async function backupDb(db: Db, label = 'budget'): Promise<string> {
  const dir = join(dirname(db.name), 'backups');
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const file = join(dir, `${label}-${stamp}.db`);
  await db.backupTo(file);
  return file;
}

/**
 * A safety copy taken before a profile is deleted. A local database is copied to a file; a hosted one keeps a copy of
 * that profile's data inside the database itself (table profile_archives). Returns a sentence saying where it went.
 */
export async function saveBeforeDelete(db: Db, targetProfileId: number, today: string): Promise<string> {
  if (db.isLocalFile) return `A backup was saved first: ${await backupDb(db, 'before-delete')}`;
  const data = await exportProfileData(db, targetProfileId, today);
  const name = String((data.profile as { name?: string }).name ?? '');
  await db.prepare('INSERT INTO profile_archives (profile_name, data) VALUES (?, ?)').run(name, JSON.stringify(data));
  return 'A copy of that profile was archived first, so whoever runs Budgie can restore it.';
}

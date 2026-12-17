import type { Db } from '@/lib/db/client';

/** Never part of an export: login data. */
const NEVER = new Set(['sessions', 'schema_migrations', 'login_attempts']);

/**
 * Everything that belongs to one profile, as plain data you can keep: the profile's settings (not the password),
 * every table that has a profile_id, and the split purchases and payments you are part of.
 * Nothing from the other profile's own budget is included.
 */
export async function exportProfileData(db: Db, profileId: number, today: string): Promise<Record<string, unknown>> {
  const profile = (await db.prepare('SELECT * FROM profiles WHERE id = ?').get(profileId)) as Record<string, unknown> | undefined;
  if (!profile) throw new Error('Profile not found.');
  delete profile.password_hash;

  const tables = ((await db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) as { name: string }[]).map((t) => t.name).filter((t) => !NEVER.has(t) && t !== 'profiles');
  const out: Record<string, unknown> = { app: 'Budgie', exportedOn: today, profile };
  for (const t of tables) {
    const cols = ((await db.prepare(`SELECT name FROM pragma_table_info('${t}')`).all()) as { name: string }[]).map((c) => c.name);
    if (cols.includes('profile_id')) out[t] = await db.prepare(`SELECT * FROM ${t} WHERE profile_id = ?`).all(profileId);
    else if (cols.includes('payer_id') && cols.includes('other_id')) out[t] = await db.prepare(`SELECT * FROM ${t} WHERE payer_id = ? OR other_id = ?`).all(profileId, profileId);
    else if (cols.includes('from_id') && cols.includes('to_id')) out[t] = await db.prepare(`SELECT * FROM ${t} WHERE from_id = ? OR to_id = ?`).all(profileId, profileId);
  }
  return out;
}

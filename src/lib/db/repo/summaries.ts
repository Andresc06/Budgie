import type { Db } from '@/lib/db/client';

export async function getSummary(db: Db, profileId: number, month: string): Promise<{ text: string; createdAt: string } | null> {
  const r = await db.prepare('SELECT text, created_at FROM summaries WHERE profile_id = ? AND month = ?').get(profileId, month) as { text: string; created_at: string } | undefined;
  return r ? { text: r.text, createdAt: r.created_at } : null;
}

/** One saved summary per month; refreshing replaces it. */
export async function saveSummary(db: Db, profileId: number, month: string, text: string): Promise<void> {
  await db.prepare("INSERT INTO summaries (profile_id, month, text, created_at) VALUES (?, ?, ?, datetime('now')) ON CONFLICT (profile_id, month) DO UPDATE SET text = excluded.text, created_at = excluded.created_at").run(profileId, month, text);
}

export async function setShareMerchants(db: Db, profileId: number, on: boolean): Promise<void> {
  await db.prepare('UPDATE profiles SET ai_share_merchants = ? WHERE id = ?').run(on ? 1 : 0, profileId);
}

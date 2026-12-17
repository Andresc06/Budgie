import { timingSafeEqual } from 'node:crypto';
import { getDb } from '@/lib/db/client';
import { isDemo } from '@/lib/demo-mode';

export const dynamic = 'force-dynamic';

/** True when `header` is exactly `Bearer <secret>`. */
function allowed(header: string | null, secret: string): boolean {
  const want = Buffer.from(`Bearer ${secret}`);
  const got = Buffer.from(header ?? '');
  return got.length === want.length && timingSafeEqual(got, want);
}

/**
 * Called once a day by the host's scheduler (see vercel.json). It reads and writes one tiny row, so a free hosted
 * database always sees real activity and is never treated as idle. It returns nothing about your data.
 * Vercel sends `Authorization: Bearer <CRON_SECRET>` when the CRON_SECRET setting exists.
 */
export async function GET(req: Request) {
  if (isDemo()) return Response.json({ ok: true, demo: true }); // the demo has no database to keep awake
  const secret = process.env.CRON_SECRET;
  if (!secret) return new Response('CRON_SECRET is not set.', { status: 503 });
  if (!allowed(req.headers.get('authorization'), secret)) return new Response('Not allowed.', { status: 401 });
  const db = getDb();
  const now = new Date().toISOString();
  await db.prepare('INSERT INTO keepalive (id, pinged_at) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET pinged_at = excluded.pinged_at').run(now);
  const row = (await db.prepare('SELECT pinged_at FROM keepalive WHERE id = 1').get()) as { pinged_at: string };
  return Response.json({ ok: true, at: row.pinged_at }, { headers: { 'Cache-Control': 'no-store' } });
}

import { getDb } from '@/lib/db/client';
import { getCurrentProfile } from '@/lib/auth/guard';
import { todayIso } from '@/lib/dates';
import { exportProfileData } from '@/lib/db/repo/export';

/** Downloads everything that belongs to the logged-in profile as one JSON file. */
export async function GET() {
  const me = await getCurrentProfile();
  if (!me) return new Response('Log in first.', { status: 401 });
  const today = todayIso();
  const data = await exportProfileData(getDb(), me.id, today);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="budgie-${me.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${today}.json"`,
      'Cache-Control': 'no-store',
    },
  });
}

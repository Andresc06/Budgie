import { getDb } from '@/lib/db/client';
import { getCurrentProfile } from '@/lib/auth/guard';
import { isGroup } from '@/lib/constants';
import { listTransactions } from '@/lib/db/repo/transactions';
import { isMonth } from '@/lib/month';

/** A spreadsheet program may run text that starts with = + - @ as a formula, so text cells get a leading apostrophe. */
const text = (v: string) => {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
};

export async function GET(req: Request) {
  const me = await getCurrentProfile();
  if (!me) return new Response('Log in first.', { status: 401 });
  const sp = new URL(req.url).searchParams;
  const [catGrp, catSub] = (sp.get('cat') ?? '').split('|');
  const month = sp.get('month');
  const acct = sp.get('acct');
  const rows = await listTransactions(getDb(), me.id, {
    month: isMonth(month) ? month : undefined,
    q: sp.get('q') ?? undefined,
    grp: isGroup(catGrp) ? catGrp : undefined,
    sub: isGroup(catGrp) && catSub !== undefined ? catSub : undefined,
    accountId: acct && /^\d+$/.test(acct) ? Number(acct) : undefined,
    uncategorized: sp.get('uncategorized') === '1',
    flagged: sp.get('flagged') === '1',
    limit: 100000,
  });
  const lines = ['Date,Category,Subcategory,Amount,Your share,Description,Account,Note'];
  for (const t of rows) {
    lines.push([t.date, text(t.grp ?? ''), text(t.sub), (t.amountCents / 100).toFixed(2), ((t.amountCents - t.otherShareCents) / 100).toFixed(2), text(t.description), text(t.accountName ?? ''), text(t.note)].join(','));
  }
  return new Response('﻿' + lines.join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="transactions-${new Date().toISOString().slice(0, 10)}.csv"`,
      'Cache-Control': 'no-store',
    },
  });
}

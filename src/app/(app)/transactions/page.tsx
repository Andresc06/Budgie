import Link from 'next/link';
import { PaidCheckbox } from '@/components/PaidCheckbox';
import { FloatingPanel } from '@/components/FloatingPanel';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { GROUPS, isGroup, type Group } from '@/lib/constants';
import { monthKey, monthLabel, todayIso } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { plural } from '@/lib/text';
import { listCategories } from '@/lib/db/repo/setup';
import { listAccounts } from '@/lib/db/repo/accounts';
import { getTransaction, listTransactions } from '@/lib/db/repo/transactions';
import { merchantHistory, monthsWithData } from '@/lib/db/repo/reports';
import { getSplit } from '@/lib/db/repo/splits';
import { listProfiles } from '@/lib/db/repo/profiles';
import { DialogButton } from '@/components/DialogButton';
import { SplitForm } from '@/components/SplitForm';
import { defaultMonth, isMonth } from '@/lib/month';
import { AutoSubmitForm } from '@/components/AutoSubmitForm';
import { Icon } from '@/components/Icon';
import { TxTable, type Row } from './TxTable';
import { TxEditForm } from './TxEditForm';
import { bulkCategoryAction, bulkDeleteAction, bulkSplitAction, deleteTransactionAction, updateTransactionAction } from './actions';

export const metadata = { title: 'Transactions' };

const PAGE = 300;

export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const me = await requireProfile();
  const db = getDb();
  const sp = await searchParams;

  const month = sp.month === 'all' ? 'all' : (await defaultMonth(db, me.id, sp.month)).month;
  const q = sp.q?.trim() ?? '';
  const [catGrp, catSub] = (sp.cat ?? '').split('|');
  const grp = isGroup(catGrp) ? catGrp : undefined;
  const accountId = sp.acct && /^\d+$/.test(sp.acct) ? Number(sp.acct) : undefined;
  const uncategorized = sp.uncategorized === '1';
  const flagged = sp.flagged === '1';
  const sharedOnly = sp.shared === '1';
  const limit = Math.max(PAGE, Number(sp.limit) || PAGE);

  const [categories, profiles, accounts] = await Promise.all([listCategories(db, me.id), listProfiles(db), listAccounts(db, me.id)]);
  const others = profiles.filter((p) => p.id !== me.id);
  const all = await listTransactions(db, me.id, { month: month === 'all' ? undefined : month, q, grp, sub: grp && catSub !== undefined ? catSub : undefined, accountId, uncategorized, flagged, shared: sharedOnly, limit: 2000 });
  const shown = all.slice(0, limit);

  const spent = all.filter((t) => t.grp === 'Expenses' || t.grp === 'Bills').reduce((s, t) => s + t.amountCents, 0);
  const income = all.filter((t) => t.grp === 'Income').reduce((s, t) => s + t.amountCents, 0);
  const unsorted = all.filter((t) => t.grp === null);
  const unsortedCents = unsorted.reduce((s, t) => s + t.amountCents, 0);

  // the details panel only appears for a transaction you opened (double-click); until then the list has the whole width
  const openId = /^\d+$/.test(sp.open ?? '') ? Number(sp.open) : undefined;
  const open = openId ? await getTransaction(db, me.id, openId) : undefined;

  const keep = new URLSearchParams();
  for (const [k, v] of Object.entries(sp)) if (v && k !== 'open') keep.set(k, v);
  const base = keep.toString();
  const href = (id: number) => `/transactions?${base ? base + '&' : ''}open=${id}`;
  const exportHref = `/api/export?${base}`;

  const rows: Row[] = shown.map((t) => ({
    id: t.id, date: t.date, description: t.description, raw: t.rawDescription, grp: t.grp, sub: t.sub,
    accountName: t.accountName, flag: t.flag, tags: t.tags, href: href(t.id), open: t.id === openId,
    amountText: `${t.grp === 'Income' ? '+' : ''}${formatCents(t.amountCents)}`,
    chip: !t.split ? null : t.split.iAmPayer
      ? { text: `${t.split.withName} ${formatCents(t.split.shareCents)}${t.split.paid ? ' · paid ✓' : ''}`, tone: 'good' as const }
      : { text: `From ${t.split.withName}${t.split.status === 'new' ? ' · new' : t.split.status === 'disputed' ? ' · disputed' : ''}`, tone: t.split.status === 'disputed' ? 'warn' as const : 'new' as const },
    yourShareText: t.split?.iAmPayer ? `you ${formatCents(t.amountCents - t.otherShareCents)}` : null,
  }));

  const monthOptions = new Map<string, number>();
  for (const m of await monthsWithData(db, me.id)) monthOptions.set(m.month, m.count);
  const current = monthKey(todayIso());
  if (!monthOptions.has(current)) monthOptions.set(current, 0);
  if (month !== 'all' && isMonth(month) && !monthOptions.has(month)) monthOptions.set(month, 0);
  const sortedMonths = [...monthOptions.entries()].sort((a, b) => b[0].localeCompare(a[0]));

  const catValue = grp ? (catSub !== undefined ? `${grp}|${catSub}` : grp) : '';

  return (
    <>
      <header className="head">
        <div>
          <h1>Transactions</h1>
          <p className="sub num">
            {month === 'all' ? 'All time' : monthLabel(month)} · {plural(all.length, 'transaction')} · {formatCents(spent)} spent · {formatCents(income)} in{unsorted.length > 0 ? ` · ${formatCents(unsortedCents)} not sorted yet` : ''}
          </p>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <a className="btn" href={exportHref}><Icon name="download" size={18} /> Export CSV</a>
          <Link className="btn btn-primary" href="/transactions/new"><Icon name="plus" size={18} /> Add transaction</Link>
        </div>
      </header>

      <section className="card" aria-label="Filters" style={{ padding: 16 }}>
        <AutoSubmitForm action="/transactions" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
          <label style={{ flex: '3 1 240px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="th">Search</span>
            <span className="field"><Icon name="search" size={18} /><input type="search" name="q" defaultValue={q} placeholder="Merchant, note, tag or category" autoComplete="off" /></span>
          </label>
          <label style={{ flex: '1 1 160px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="th">Month</span>
            <span className="field field-select" style={{ minHeight: 44 }}>
              <select name="month" defaultValue={month}>
                <option value="all">All time</option>
                {sortedMonths.map(([m, n]) => <option key={m} value={m}>{monthLabel(m)}{n ? ` · ${n}` : ''}</option>)}
              </select>
            </span>
          </label>
          <label style={{ flex: '1 1 170px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="th">Category</span>
            <span className="field field-select" style={{ minHeight: 44 }}>
              <select name="cat" defaultValue={catValue}>
                <option value="">All categories</option>
                {GROUPS.map((g: Group) => (
                  <optgroup key={g} label={g}>
                    <option value={g}>All {g}</option>
                    {categories[g].map((s) => <option key={s} value={`${g}|${s}`}>{s}</option>)}
                  </optgroup>
                ))}
              </select>
            </span>
          </label>
          <label style={{ flex: '1 1 150px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="th">Account</span>
            <span className="field field-select" style={{ minHeight: 44 }}>
              <select name="acct" defaultValue={accountId ?? ''}>
                <option value="">All accounts</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </span>
          </label>
          <label className="btn" style={{ cursor: 'pointer' }}><input type="checkbox" name="uncategorized" value="1" defaultChecked={uncategorized} /> Needs a category</label>
          <label className="btn" style={{ cursor: 'pointer' }}><input type="checkbox" name="flagged" value="1" defaultChecked={flagged} /> Flagged</label>
          {others.length > 0 && <label className="btn" style={{ cursor: 'pointer' }}><input type="checkbox" name="shared" value="1" defaultChecked={sharedOnly} /> Shared</label>}
          <noscript><button className="btn" type="submit">Apply</button></noscript>
        </AutoSubmitForm>
      </section>

      <div className="row" style={{ alignItems: 'flex-start' }}>
        <section className="card" aria-label="Transaction list" style={{ flex: '999 1 600px', padding: '6px 18px 10px' }}>
          {rows.length === 0 ? (
            <p className="muted" style={{ padding: '28px 0', textAlign: 'center', margin: 0 }}>
              {all.length === 0 && !q && !grp && !uncategorized && !flagged ? <>No transactions here yet. <Link href="/transactions/new">Add one</Link> or <Link href="/get-started">import your spreadsheet</Link>.</> : 'No transactions match. Try another word or clear the filters.'}
            </p>
          ) : (
            <TxTable rows={rows} categories={categories} bulkCategory={bulkCategoryAction} bulkDelete={bulkDeleteAction} bulkSplit={bulkSplitAction} others={others.map((o) => ({ id: o.id, name: o.name }))} />
          )}
          {all.length > shown.length && (
            <p style={{ textAlign: 'center', margin: '12px 0 4px' }}>
              <Link className="btn" href={`/transactions?${base ? base + '&' : ''}limit=${limit + PAGE}`}>Show {Math.min(PAGE, all.length - shown.length)} more of {all.length - shown.length}</Link>
            </p>
          )}
        </section>

        {open && (
          <FloatingPanel label="Transaction details" closeHref={`/transactions${base ? `?${base}` : ''}`}>
            <div>
              <div className="th" style={{ marginBottom: 6 }}>Selected transaction</div>
              <h2>{open.description || open.sub || open.grp || 'Transaction'}</h2>
              <div className="num muted small" style={{ marginTop: 4 }}>{open.date} · {open.accountName ?? 'No account'} · {open.source === 'sheet' ? 'from your spreadsheet' : open.source === 'pdf' ? 'from a statement' : open.source === 'csv' ? 'from a bank file' : 'added by hand'}</div>
            </div>
            <TxEditForm
              key={open.id}
              tx={{ id: open.id, date: open.date, amount: (open.amountCents / 100).toFixed(2), description: open.description, grp: open.grp, sub: open.sub, accountId: open.accountId, note: open.note, flag: open.flag }}
              categories={categories}
              accounts={accounts}
              action={updateTransactionAction}
              submitLabel="Save"
              closeHref={`/transactions${base ? `?${base}` : ''}`}
              lock={open.source === 'shared' ? 'all' : open.split?.iAmPayer ? 'amount' : 'none'}
            />
            <SplitBox open={open} others={others} meId={me.id} />
            <Merchant description={open.description} month={monthKey(open.date)} profileId={me.id} />
            <details>
              <summary className="small muted" style={{ cursor: 'pointer' }}>Delete this transaction…</summary>
              <form action={deleteTransactionAction} style={{ marginTop: 10, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input type="hidden" name="id" value={open.id} />
                <span className="small">This can’t be undone.</span>
                <button className="btn btn-sm" type="submit">Yes, delete it</button>
              </form>
            </details>
          </FloatingPanel>
        )}
      </div>
    </>
  );
}

async function SplitBox({ open, others, meId }: { open: import('@/lib/db/repo/transactions').Transaction; others: { id: number; name: string }[]; meId: number }) {
  if (others.length === 0) return null;
  const sp = open.split;
  if (sp && !sp.iAmPayer) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, padding: 16, borderRadius: 'var(--radius-sm)', background: 'var(--inset)' }}>
        <strong>Shared by {sp.withName}</strong>
        <div className="small">Your share is <strong>{formatCents(open.amountCents)}</strong>.{sp.status === 'new' ? ' It’s new: check it looks right.' : sp.status === 'disputed' ? ' You disputed this. It isn’t counted until you two sort it out.' : ''}</div>
        <div><Link className="btn btn-sm" href={`/shared?with=${others.find((o) => o.name === sp.withName)?.id ?? ''}`}>Open on the Shared page</Link></div>
      </div>
    );
  }
  const detail = sp ? await getSplit(getDb(), meId, sp.id) : undefined;
  const total = open.amountCents;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10, padding: 16, borderRadius: 'var(--radius-sm)', background: 'var(--inset)' }}>
      {sp && detail ? (
        <>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}><strong>Split with {sp.withName}</strong>
            <DialogButton label="Edit split" title={`Split ${open.description || open.sub}`} kicker={`${formatCents(total)} · paid by you`}>
              <SplitForm txId={open.id} totalCents={total} others={others} existing={{ otherId: detail.otherId, method: detail.method, value: detail.methodValue }} />
            </DialogButton>
          </div>
          <div className="splitbar" aria-hidden="true"><i className="split-me" style={{ flex: Math.abs(total - sp.shareCents) || 0.0001 }} /><i className="split-other" style={{ flex: Math.abs(sp.shareCents) || 0.0001 }} /></div>
          <div className="num" style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}><span><i className="key split-me" />You <strong>{formatCents(total - sp.shareCents)}</strong></span><span><i className="key split-other" />{sp.withName} <strong>{formatCents(sp.shareCents)}</strong></span></div>
          <div className="muted small">{detail.methodText} · your budget counts {formatCents(total - sp.shareCents)}{sp.status === 'disputed' ? ' · disputed' : ''}</div>
          {sp.status !== 'disputed' && sp.shareCents > 0 && <PaidCheckbox id={sp.id} paid={sp.paid} label={`${sp.withName} paid me this`} />}
        </>
      ) : (
        <DialogButton label="Split with someone" className="btn" title={`Split ${open.description || open.sub || 'this purchase'}`} kicker={`${formatCents(total)} · paid by you`}>
          <SplitForm txId={open.id} totalCents={total} others={others} />
        </DialogButton>
      )}
    </div>
  );
}

async function Merchant({ description, month, profileId }: { description: string; month: string; profileId: number }) {
  const h = await merchantHistory(getDb(), profileId, description, month);
  if (!h || h.count === 0) return null;
  const max = Math.max(...h.months.map((m) => Math.abs(m.totalCents)), 1);
  return (
    <div className="list-row" style={{ paddingTop: 16 }}>
      <div style={{ fontWeight: 600 }}>{description} this year</div>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px 14px', alignItems: 'baseline', marginTop: 6 }}>
        <span className="big" style={{ fontSize: 22 }}>{formatCents(h.yearTotalCents)}</span>
        <span className="muted small">{h.count} {h.count === 1 ? 'purchase' : 'purchases'} · about {formatCents(h.avgCents)} each</span>
      </div>
      <div className="minibars" role="img" aria-label={`Monthly spending at ${description}, last six months`}>
        {h.months.map((m, i) => (
          <div key={m.month} title={`${monthLabel(m.month)}: ${formatCents(m.totalCents)}`}>
            <i style={{ height: Math.max(2, Math.round((Math.abs(m.totalCents) / max) * 80)), background: i === h.months.length - 1 ? 'var(--bar)' : undefined }} />
            <span>{monthLabel(m.month).slice(0, 3)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

import Link from 'next/link';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { addMonths, daysInMonth, monthKey, monthLabel, todayIso } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { buildAlerts } from '@/lib/bill-alerts';
import { plural } from '@/lib/text';
import { billsForMonth, cardsDue, detectedSubscriptions, dismissedAlertKeys } from '@/lib/db/repo/bills';
import { latestTransactionDate } from '@/lib/db/repo/reports';
import { isMonth } from '@/lib/month';
import { DialogButton } from '@/components/DialogButton';
import { Icon } from '@/components/Icon';
import { BillForm } from './BillForm';
import { addBillFromSubscriptionAction, dismissAlertsAction, hideSubscriptionAction, restoreAlertsAction, updateBillAmountAction } from './actions';

export const metadata = { title: 'Bills & Subscriptions' };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => `${MON[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;

export default async function BillsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const me = await requireProfile();
  const db = getDb();
  const sp = await searchParams;
  const today = todayIso();
  const current = monthKey(today);
  const month = isMonth(sp.month) ? sp.month : current;

  const [items, cards, subs, latest, dismissed] = await Promise.all([
    billsForMonth(db, me.id, month, today), cardsDue(db, me.id), detectedSubscriptions(db, me.id, today), latestTransactionDate(db, me.id), dismissedAlertKeys(db, me.id),
  ]);
  const behind = latest !== null && (Date.parse(today) - Date.parse(latest)) / 86400000 > 21;
  // When your records are weeks behind, every bill looks unpaid, so only real changes (price rises) are worth flagging.
  const allAlerts = buildAlerts({ month, today, items, subs });
  const relevant = behind ? allAlerts.filter((a) => a.kind === 'price-up') : allAlerts;
  const alerts = relevant.filter((a) => !dismissed.has(a.key));
  const dismissedCount = relevant.length - alerts.length;
  const shownAlerts = alerts.slice(0, 5);
  const moreAlerts = alerts.slice(5);
  const activeSubs = subs.filter((s) => s.active);
  const yearlySubs = activeSubs.reduce((s, x) => s + x.perYearCents, 0);
  const planned = items.reduce((s, i) => s + (i.paid?.amountCents ?? i.bill.amountCents ?? 0), 0);
  const cardsOwed = cards.reduce((s, c) => s + (c.balanceCents ?? 0), 0);

  // calendar
  const first = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1)).getUTCDay();
  const blanks = (first + 6) % 7; // weeks start on Monday
  const dots = new Map<number, { paid: boolean; name: string }[]>();
  for (const it of items) if (it.dueDate) { const d = Number(it.dueDate.slice(8)); dots.set(d, [...(dots.get(d) ?? []), { paid: it.status === 'paid', name: it.bill.name }]); }
  const todayDay = month === current ? Number(today.slice(8)) : null;
  const sorted = [...items].sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999'));
  const prev = addMonths(month, -1), next = addMonths(month, 1);

  return (
    <>
      <header className="head">
        <div>
          <h1>Bills &amp; Subscriptions</h1>
          <p className="sub num">{monthLabel(month)} · {plural(items.length, 'bill')}{planned ? `, ${formatCents(planned)}` : ''}{cardsOwed ? ` · ${formatCents(cardsOwed)} on cards` : ''}{yearlySubs ? ` · ${formatCents(yearlySubs)} a year on subscriptions` : ''}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Link className="btn icon-btn" href={`/bills?month=${prev}`} aria-label={`Previous month, ${monthLabel(prev)}`}><Icon name="chevL" /></Link>
          <Link className="btn icon-btn" href={`/bills?month=${next}`} aria-label={`Next month, ${monthLabel(next)}`}><Icon name="chevR" /></Link>
          <DialogButton label="Add a bill" className="btn btn-primary" icon="plus" title="Add a bill" kicker="Bills"><BillForm bill={{ name: '', dueDay: '', amount: '', cycle: 'Monthly' }} /></DialogButton>
        </div>
      </header>

      {behind && month === current && (
        <div className="note"><Icon name="info" size={16} /> Your latest transaction is from {short(latest!)}, so bills may look unpaid. <Link href="/import">Import a statement</Link> or <Link href="/transactions/new">add recent payments</Link> to catch up.</div>
      )}

      {alerts.length > 0 && (
        <section className="card" aria-labelledby="chk" style={{ background: 'var(--warn-soft)' }}>
          <div className="card-head" style={{ marginBottom: 6 }}>
            <h2 id="chk">Worth a look</h2>
            {alerts.length > 1 && (
              <form action={dismissAlertsAction}>
                {alerts.map((a) => <input key={a.key} type="hidden" name="key" value={a.key} />)}
                <button className="btn btn-sm" type="submit">Dismiss all</button>
              </form>
            )}
          </div>
          {shownAlerts.map((a) => <AlertRow key={a.id} a={a} items={items} />)}
          {moreAlerts.length > 0 && (
            <details>
              <summary style={{ cursor: 'pointer', fontWeight: 600, padding: '8px 0' }}>Show {moreAlerts.length} more</summary>
              {moreAlerts.map((a) => <AlertRow key={a.id} a={a} items={items} />)}
            </details>
          )}
        </section>
      )}

      {dismissedCount > 0 && (
        <form action={restoreAlertsAction} style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className="muted small">{dismissedCount} dismissed alert{dismissedCount === 1 ? '' : 's'}. They return if something changes again.</span>
          <button className="btn btn-sm" type="submit">Bring them back</button>
        </form>
      )}

      <div className="row" style={{ alignItems: 'flex-start' }}>
        <section className="card" style={{ flex: '3 1 480px' }} aria-labelledby="cal">
          <div className="card-head" style={{ marginBottom: 14 }}>
            <h2 id="cal">This month’s bills</h2>
            <div className="muted small" style={{ display: 'flex', gap: 14, fontWeight: 500 }}><span className="legend"><i className="dot paid" />Paid</span><span className="legend"><i className="dot due" />Coming up</span></div>
          </div>
          <div className="cal th"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span></div>
          <div className="cal">
            {Array.from({ length: blanks }, (_, i) => <div key={`b${i}`} className="day blank" aria-hidden="true" />)}
            {Array.from({ length: daysInMonth(month) }, (_, i) => {
              const d = i + 1; const list = dots.get(d) ?? [];
              return (
                <div key={d} className={`day${d === todayDay ? ' today' : ''}${todayDay !== null && d < todayDay ? ' past' : ''}`} title={list.length ? `${MON[Number(month.slice(5)) - 1]} ${d}: ${list.map((x) => x.name + (x.paid ? ' (paid)' : '')).join(', ')}` : undefined}>
                  <span className="num">{d}</span>
                  <span className="dots">{list.map((x, k) => <i key={k} className={`dot ${x.paid ? 'paid' : 'due'}`} />)}</span>
                </div>
              );
            })}
          </div>
          <div style={{ marginTop: 18 }}>
            {sorted.length === 0 && <p className="muted" style={{ margin: 0 }}>No bills yet. Add your rent, phone and subscriptions, or accept the ones we found below.</p>}
            {sorted.map((it) => (
              <div key={it.bill.id} className="list-row" style={{ display: 'grid', gridTemplateColumns: '64px minmax(0,1fr) auto 104px 64px', gap: 12, alignItems: 'center', padding: '11px 0' }}>
                <span className="muted num small">{it.dueDate ? short(it.dueDate) : '–'}</span>
                <span style={{ fontWeight: 500 }}>{it.bill.name}{it.bill.cycle === 'Yearly' ? <span className="muted small"> · yearly</span> : null}</span>
                <span className={`pill ${it.status === 'paid' ? (it.priceUp ? 'pill-warn' : 'pill-good') : it.status === 'late' ? 'pill-warn' : 'pill-plain'}`}>
                  {it.status === 'paid' ? (it.priceUp ? 'Paid · price up' : 'Paid') : it.status === 'late' ? 'Not seen yet' : it.status === 'upcoming' ? (it.daysUntil === 0 ? 'Today' : it.daysUntil !== null && month === current ? `In ${plural(it.daysUntil, 'day')}` : 'Coming up') : 'No due day'}
                </span>
                <span className="num" style={{ textAlign: 'right', fontWeight: 600 }}>{it.paid ? formatCents(it.paid.amountCents) : it.bill.amountCents ? `~${formatCents(it.bill.amountCents)}` : '–'}</span>
                <span style={{ textAlign: 'right' }}>
                  <DialogButton label="Edit" title={it.bill.name} kicker="Bill"><BillForm bill={{ id: it.bill.id, name: it.bill.name, dueDay: it.bill.dueDay === null ? '' : String(it.bill.dueDay), amount: it.bill.amountCents === null ? '' : (it.bill.amountCents / 100).toFixed(2), cycle: it.bill.cycle }} /></DialogButton>
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="card" style={{ flex: '2 1 320px' }} aria-labelledby="cards">
          <h2 id="cards">Card payments</h2>
          <p className="muted small" style={{ margin: '4px 0 6px' }}>Read from your latest statements.</p>
          {cards.length === 0 && <p className="muted small">Add a credit card in Settings › Accounts, then import its statement.</p>}
          {cards.map((c) => (
            <div key={c.accountId} className="list-row" style={{ padding: '14px 0', display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}><strong>{c.name}</strong><span className="num" style={{ fontWeight: 600 }}>{c.balanceCents === null ? '–' : formatCents(c.balanceCents)}</span></div>
              <div className="muted small num">{c.dueDate ? `Due ${short(c.dueDate)}${c.minimumDueCents !== null ? ` · minimum ${formatCents(c.minimumDueCents)}` : ''}` : <>No statement yet. <Link href="/import">Import one</Link></>}</div>
              {c.utilizationPct !== null && c.creditLimitCents ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className="bar" style={{ flex: 1 }}><i className={c.utilizationPct > 30 ? 'over' : undefined} style={{ width: `${Math.min(100, c.utilizationPct)}%` }} /></div>
                  <span className="muted num" style={{ fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap' }}>{c.utilizationPct}% of {formatCents(c.creditLimitCents)}</span>
                </div>
              ) : null}
            </div>
          ))}
          <p className="muted small" style={{ margin: '8px 0 0' }}>Using under 30% of a card’s limit helps your credit score.</p>
        </section>
      </div>

      <section className="card" aria-labelledby="subs">
        <div className="card-head">
          <div><h2 id="subs">Subscriptions we found</h2><p className="sub">Same merchant, about the same amount, on a regular schedule.</p></div>
          {yearlySubs > 0 && <span><span className="big" style={{ fontSize: 24 }}>{formatCents(yearlySubs)}</span> <span className="muted small">a year</span></span>}
        </div>
        {subs.length === 0 ? <p className="muted" style={{ margin: 0 }}>Nothing yet. Once a charge has repeated for 3 months (or 2 years), it shows up here.</p> : (
          <div className="scroll"><div style={{ minWidth: 720 }}>
            <div className="th" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.2fr) 70px 96px minmax(0,1.8fr) 100px 88px', gap: 12, padding: '10px 0' }}><span>Merchant</span><span>Every</span><span className="right">Amount</span><span>Note</span><span className="right">Per year</span><span /></div>
            {subs.map((s) => (
              <div key={s.key} className="list-row" style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.2fr) 70px 96px minmax(0,1.8fr) 100px 88px', gap: 12, alignItems: 'center', padding: '8px 0' }}>
                <span style={{ fontWeight: 600 }}>{s.name}</span>
                <span className="muted">{s.every === 'month' ? 'Month' : 'Year'}</span>
                <span className="num right" style={{ fontWeight: 600 }}>{formatCents(s.amountCents)}</span>
                <span className={`small ${s.priceChange && s.active ? 'warn' : !s.active ? 'warn' : 'muted'}`} style={{ fontWeight: s.priceChange || !s.active ? 600 : 400 }}>
                  {!s.active ? `Last charged ${short(s.lastDate)}` : s.priceChange ? `Went up from ${formatCents(s.priceChange.fromCents)}` : s.inBills ? 'In your bills' : 'Not in your bills yet'}
                </span>
                <span className="num right">{formatCents(s.perYearCents)}</span>
                <span className="right" style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                  {!s.inBills && <form action={addBillFromSubscriptionAction}><input type="hidden" name="key" value={s.key} /><button className="btn btn-sm btn-ghost-icon" type="submit" title={`Add ${s.name} as a bill`} aria-label={`Add ${s.name} as a bill`}><Icon name="plusCircle" size={18} /></button></form>}
                  <form action={hideSubscriptionAction}><input type="hidden" name="key" value={s.key} /><button className="btn btn-sm btn-ghost-icon" type="submit" title={`Hide ${s.name}`} aria-label={`Hide ${s.name}`}><Icon name="eyeOff" size={18} /></button></form>
                </span>
              </div>
            ))}
          </div></div>
        )}
      </section>
    </>
  );
}

function AlertRow({ a, items }: { a: import('@/lib/bill-alerts').BillAlert; items: import('@/lib/db/repo/bills').BillMonthItem[] }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: '8px 0' }}>
      <span className="warn" style={{ display: 'inline-flex' }}><Icon name="warn" size={16} /></span>
      <span style={{ flex: '1 1 300px' }}><strong>{a.title}</strong> {a.text}</span>
      {a.kind === 'price-up' && a.billId && (() => { const it = items.find((i) => i.bill.id === a.billId)!; return (
        <form action={updateBillAmountAction}><input type="hidden" name="id" value={a.billId} /><input type="hidden" name="amount" value={((it.priceUp?.toCents ?? 0) / 100).toFixed(2)} /><button className="btn" type="submit" style={{ minHeight: 40 }}>Update bill amount</button></form>); })()}
      {a.kind === 'price-up' && a.subKey && <form action={addBillFromSubscriptionAction}><input type="hidden" name="key" value={a.subKey} /><button className="btn" type="submit" style={{ minHeight: 40 }}>Add as bill</button></form>}
      {a.kind === 'not-seen' && <Link className="btn" href="/transactions/new" style={{ minHeight: 40 }}>Add the payment</Link>}
      {a.kind === 'stale' && a.subKey && <form action={hideSubscriptionAction}><input type="hidden" name="key" value={a.subKey} /><button className="btn" type="submit" style={{ minHeight: 40 }}>Hide</button></form>}
      <form action={dismissAlertsAction}><input type="hidden" name="key" value={a.key} /><button className="btn" type="submit" style={{ minHeight: 40 }} aria-label={`Dismiss: ${a.title}`}>Dismiss</button></form>
    </div>
  );
}

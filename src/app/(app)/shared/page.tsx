import Link from 'next/link';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { listProfiles } from '@/lib/db/repo/profiles';
import { getBalance, listSettlements, listShared, type SharedItem } from '@/lib/db/repo/splits';
import { formatCents } from '@/lib/money';
import { todayIso } from '@/lib/dates';
import { ActionForm, SubmitButton } from '@/components/ActionForm';
import { DialogButton } from '@/components/DialogButton';
import { Icon } from '@/components/Icon';
import { PaidCheckbox } from '@/components/PaidCheckbox';
import { owesText } from '@/lib/text';
import { acceptSplitAction, disputeSplitAction, recordPaymentAction, resolveSplitAction } from './actions';

export const metadata = { title: 'Shared' };

const Pill = ({ s }: { s: SharedItem['status'] }) =>
  s === 'new' ? <span className="pill status-new" style={{ fontSize: 11, marginLeft: 6 }}>New</span>
  : s === 'disputed' ? <span className="pill pill-warn" style={{ fontSize: 11, marginLeft: 6 }}>Disputed</span> : null;

function ItemRow({ x, iPaid, name }: { x: SharedItem; iPaid: boolean; name: string }) {
  return (
    <div className="list-row" style={{ display: 'grid', gridTemplateColumns: '56px minmax(0,1fr) auto', gap: 12, alignItems: 'start', padding: '12px 0', ...(x.paid ? { opacity: 0.7 } : {}) }}>
      <span className="muted small num" style={{ paddingTop: 2 }}>{x.date.slice(5).replace('-', '/')}</span>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontWeight: 600 }}>{x.description || x.sub}<Pill s={x.status} /></div>
        <div className="muted small">{x.sub} · {x.methodText} · {iPaid ? `${name}’s share` : 'your share'} of {formatCents(x.totalCents)}</div>
        {x.note && <div className="warn small" style={{ marginTop: 4 }}>{x.note}</div>}
        {iPaid && x.status !== 'disputed' && x.shareCents > 0 && (
          <div style={{ marginTop: 6 }}><PaidCheckbox id={x.id} paid={x.paid} label={x.paid ? `${name} paid this${x.paidDate ? ` on ${x.paidDate.slice(5).replace('-', '/')}` : ''}` : `${name} paid me this`} /></div>
        )}
        {!iPaid && x.paid && <div className="small good" style={{ fontWeight: 600, marginTop: 6 }}>✓ You paid this{x.paidDate ? ` on ${x.paidDate.slice(5).replace('-', '/')}` : ''}</div>}
        {!iPaid && !x.paid && x.status !== 'seen' && (
          <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
            <form action={acceptSplitAction}><input type="hidden" name="id" value={x.id} /><button className="btn btn-sm" type="submit">Looks right</button></form>
            {x.status === 'new' && (
              <DialogButton label="Dispute" title={`Dispute ${x.description || x.sub}`} kicker="Shared item">
                <ActionForm action={disputeSplitAction} closeOnOk style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <input type="hidden" name="id" value={x.id} />
                  <p className="muted small" style={{ margin: 0 }}>It won’t count in the balance until you two sort it out. Tell {name} why.</p>
                  <textarea name="note" rows={3} className="textarea" placeholder="For example: I didn’t buy that" aria-label="Why" />
                  <div><SubmitButton>Dispute</SubmitButton></div>
                </ActionForm>
              </DialogButton>
            )}
          </div>
        )}
        {iPaid && x.status === 'disputed' && (
          <form action={resolveSplitAction} style={{ marginTop: 8 }}><input type="hidden" name="id" value={x.id} /><button className="btn btn-sm" type="submit">Mark resolved</button></form>
        )}
      </div>
      <span className="num" style={{ fontWeight: 600, ...(x.status === 'disputed' || x.paid ? { textDecoration: 'line-through', opacity: 0.6 } : {}) }}>{formatCents(x.shareCents)}</span>
    </div>
  );
}

function ItemList({ title, items, iPaid, name }: { title: string; items: SharedItem[]; iPaid: boolean; name: string }) {
  const open = items.filter((x) => !x.paid);
  const paid = items.filter((x) => x.paid);
  const stillOwed = open.filter((x) => x.status !== 'disputed').reduce((s, x) => s + x.shareCents, 0);
  const paidTotal = paid.reduce((s, x) => s + x.shareCents, 0);
  return (
    <section className="card" style={{ flex: '1 1 420px' }} aria-label={title}>
      <div className="card-head"><h2>{title}</h2></div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
        <span className="big num" style={{ fontSize: 28 }} data-testid={iPaid ? 'owed-to-me' : 'owed-by-me'}>{formatCents(stillOwed)}</span>
        <span className="muted small">{iPaid ? `${name} still owes you` : `you still owe ${name}`}</span>
      </div>
      {open.length === 0 && <p className="muted" style={{ margin: 0 }}>{items.length === 0 ? 'Nothing yet.' : 'All paid. Nothing outstanding.'}</p>}
      {open.map((x) => <ItemRow key={x.id} x={x} iPaid={iPaid} name={name} />)}
      {paid.length > 0 && (
        <details style={{ marginTop: 10 }}>
          <summary className="muted small" style={{ cursor: 'pointer', fontWeight: 600 }}>Paid ({paid.length}) · {formatCents(paidTotal)}</summary>
          {paid.map((x) => <ItemRow key={x.id} x={x} iPaid={iPaid} name={name} />)}
        </details>
      )}
    </section>
  );
}

export default async function SharedPage({ searchParams }: { searchParams: Promise<{ with?: string }> }) {
  const me = await requireProfile();
  const db = getDb();
  const [profiles, sp] = await Promise.all([listProfiles(db), searchParams]);
  const others = profiles.filter((p) => p.id !== me.id);

  if (others.length === 0) {
    return (
      <>
        <header><h1>Shared</h1><p className="sub">Split purchases and bills with someone, and keep track of who owes whom.</p></header>
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 560 }}>
          <h2>No one to share with yet</h2>
          <p className="muted" style={{ margin: 0 }}>Add a profile for the person you share bills with. They get their own private budget, and you only see what you split.</p>
          <div><Link className="btn btn-primary" href="/add-profile"><Icon name="plus" size={18} /> Add a profile</Link></div>
        </section>
      </>
    );
  }

  const other = others.find((o) => String(o.id) === sp.with) ?? others[0];
  const [b, shared, payments] = await Promise.all([getBalance(db, me.id, other.id), listShared(db, me.id, other.id), listSettlements(db, me.id, other.id)]);
  const owed = Math.abs(b.balanceCents);
  const direction = b.balanceCents < 0 ? 'pay' : 'receive';

  return (
    <>
      <header className="head">
        <div><h1>Shared with {other.name}</h1><p className="sub">Splits, payments and the balance between you two</p></div>
        {others.length > 1 && (
          <div className="seg" role="group" aria-label="Share with">
            {others.map((o) => <Link key={o.id} href={`/shared?with=${o.id}`} aria-selected={o.id === other.id} role="tab">{o.name}</Link>)}
          </div>
        )}
      </header>

      <section className="card" aria-label="Balance" style={{ padding: 28 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
            <div style={{ display: 'flex' }}>
              <span className="avatar" style={{ background: me.avatar, width: 52, height: 52, fontSize: 21 }}>{me.initial}</span>
              <span className="avatar" style={{ background: other.avatar, width: 52, height: 52, fontSize: 21, marginLeft: -12, boxShadow: '0 0 0 3px var(--surface)' }}>{other.initial}</span>
            </div>
            <div><div className="label">{owesText(b.balanceCents, other.name)}</div><div className="owe num" data-testid="balance">{formatCents(owed)}</div></div>
          </div>
          <DialogButton label="Record payment" className="btn btn-primary" title="Record a payment" kicker="Settle up">
            <ActionForm action={recordPaymentAction} closeOnOk style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <input type="hidden" name="otherId" value={other.id} />
              <div>
                <span className="th">Who paid</span>
                <div className="seg" role="group" aria-label="Who paid" style={{ marginTop: 6 }}>
                  <label style={{ display: 'contents' }}><input type="radio" name="direction" value="pay" defaultChecked={direction === 'pay'} className="visually-hidden" /><span className="seg-opt">I paid {other.name}</span></label>
                  <label style={{ display: 'contents' }}><input type="radio" name="direction" value="receive" defaultChecked={direction === 'receive'} className="visually-hidden" /><span className="seg-opt">{other.name} paid me</span></label>
                </div>
              </div>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="th">Amount</span>
                <span className="field field-lg" style={{ maxWidth: 220 }}><span className="muted" style={{ fontSize: 18 }}>$</span><input name="amount" inputMode="decimal" defaultValue={owed ? (owed / 100).toFixed(2) : ''} className="num" style={{ fontSize: 20, fontWeight: 600 }} required /></span>
              </label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <label style={{ flex: '1 1 140px', display: 'flex', flexDirection: 'column', gap: 6 }}><span className="th">How</span><span className="field field-select" style={{ minHeight: 44 }}><select name="how"><option>Zelle</option><option>Venmo</option><option>Cash</option><option>Other</option></select></span></label>
                <label style={{ flex: '1 1 140px', display: 'flex', flexDirection: 'column', gap: 6 }}><span className="th">Date</span><span className="field"><input type="date" name="date" defaultValue={todayIso()} required /></span></label>
              </div>
              <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span className="th">Note</span><span className="field"><input name="note" placeholder="Optional" autoComplete="off" /></span></label>
              <p className="muted small" style={{ margin: 0 }}>A partial payment is fine. The balance updates right away.</p>
              <div><SubmitButton>Save payment</SubmitButton></div>
            </ActionForm>
          </DialogButton>
        </div>
        <div className="list-row num" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 24px', marginTop: 20, paddingTop: 16, fontSize: 14 }}>
          <span>You paid for {other.name}: <strong>{formatCents(b.paidForThemCents)}</strong></span>
          <span>{other.name} paid for you: <strong>{formatCents(b.paidForMeCents)}</strong></span>
          <span>Payments: <strong>{b.receivedCents || b.paidCents ? [b.receivedCents ? `${formatCents(b.receivedCents)} to you` : '', b.paidCents ? `${formatCents(b.paidCents)} from you` : ''].filter(Boolean).join(', ') : 'none yet'}</strong></span>
        </div>
        {b.disputedCents > 0 && <div className="warn small" style={{ marginTop: 10, fontWeight: 600, display: 'flex', gap: 6, alignItems: 'center' }}><Icon name="warn" size={14} /> Not counted until it’s sorted out: {formatCents(b.disputedCents)} in disputed items</div>}
      </section>

      <div className="row" style={{ alignItems: 'flex-start' }}>
        <ItemList title={`You paid · ${other.name}’s share`} items={shared.paidByMe} iPaid name={other.name} />
        <ItemList title={`${other.name} paid · your share`} items={shared.paidByThem} iPaid={false} name={other.name} />
      </div>

      <section className="card" aria-labelledby="pays">
        <div className="card-head"><h2 id="pays">Payments between you</h2></div>
        {payments.length === 0 && <p className="muted" style={{ margin: 0 }}>No payments yet.</p>}
        {payments.map((p) => (
          <div key={p.id} className="list-row" style={{ display: 'grid', gridTemplateColumns: '56px minmax(0,1fr) auto', gap: 12, alignItems: 'center', padding: '12px 0' }}>
            <span className="muted small num">{p.date.slice(5).replace('-', '/')}</span>
            <span>{p.fromId === me.id ? 'You' : p.fromName} paid {p.toId === me.id ? 'you' : p.toName}{p.how ? <span className="muted small"> · {p.how}</span> : null}{p.note ? <span className="muted small"> · {p.note}</span> : null}</span>
            <span className="num" style={{ fontWeight: 600 }}>{formatCents(p.amountCents)}</span>
          </div>
        ))}
      </section>
    </>
  );
}

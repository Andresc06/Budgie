import Link from 'next/link';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { addMonths, daysInMonth, monthKey, monthLabel, todayIso } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { owesText, plural } from '@/lib/text';
import { listProfiles } from '@/lib/db/repo/profiles';
import { countNewSplits, getBalance } from '@/lib/db/repo/splits';
import { monthSummary, monthsWithData, spentThroughDay, type CategoryLine } from '@/lib/db/repo/reports';
import { rolloverFor } from '@/lib/db/repo/rollover';
import { listTransactions } from '@/lib/db/repo/transactions';
import { listCategories } from '@/lib/db/repo/setup';
import { defaultMonth } from '@/lib/month';
import { Icon } from '@/components/Icon';
import { monthInsights } from '@/lib/db/repo/insights';

export const metadata = { title: 'Overview' };

const monthName = (m: string) => monthLabel(m).split(' ')[0];

function Kpi({ label, value, children }: { label: string; value: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="card kpi">
      <span className="label">{label}</span>
      <span className="big">{value}</span>
      {children}
    </div>
  );
}

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ month?: string; tab?: string }> }) {
  const me = await requireProfile();
  const db = getDb();
  const sp = await searchParams;
  const { month, isCurrent, usedFallback } = await defaultMonth(db, me.id, sp.month);
  const tab = sp.tab === 'bills' ? 'Bills' : 'Expenses';
  const today = todayIso();
  const thisMonth = monthKey(today);

  const prev = addMonths(month, -1);
  const compareDay = month === thisMonth ? Number(today.slice(8)) : daysInMonth(prev);
  // everything below is independent, so it is fetched together (each query to a hosted database is a trip)
  const [s, prevSummary, prevSpent, roll, recent, categories, withData, bills, profiles, insights] = await Promise.all([
    monthSummary(db, me.id, month),
    monthSummary(db, me.id, prev),
    spentThroughDay(db, me.id, prev, Math.min(compareDay, daysInMonth(prev))),
    rolloverFor(db, me.id, month),
    listTransactions(db, me.id, { month, limit: 8 }),
    listCategories(db, me.id),
    monthsWithData(db, me.id),
    db.prepare('SELECT name, due_day AS dueDay, amount_cents AS amountCents FROM bills WHERE profile_id = ? AND due_day IS NOT NULL').all(me.id) as Promise<{ name: string; dueDay: number; amountCents: number | null }[]>,
    listProfiles(db),
    month === thisMonth ? monthInsights(db, me.id, today) : Promise.resolve([]),
  ]);
  const noSetupYet = Object.values(categories).every((l) => l.length === 0) && withData.length === 0;

  const hasPlan = s.plannedSpend !== null;
  const elapsedPct = month === thisMonth ? Math.round((Number(today.slice(8)) / daysInMonth(month)) * 100) : null;
  const daysLeft = month === thisMonth ? daysInMonth(month) - Number(today.slice(8)) : 0;
  const lines = s.categories.filter((c) => c.grp === tab);
  const tabTotal = lines.reduce((sum, c) => sum + Math.max(0, c.spentCents), 0);

  const upcoming = month === thisMonth ? upcomingBills(bills, today) : [];

  const nextMonth = addMonths(month, 1);
  const firstOther = profiles.find((p) => p.id !== me.id);
  const [balance, newCount] = firstOther ? await Promise.all([getBalance(db, me.id, firstOther.id), countNewSplits(db, me.id)]) : [null, 0];
  const sharedWith = firstOther && balance ? { id: firstOther.id, name: firstOther.name, balance: balance.balanceCents, newCount } : null;

  return (
    <>
      <header className="head">
        <div className="head-title">
          <Link className="btn icon-btn" href={`/overview?month=${prev}`} aria-label={`Previous month, ${monthLabel(prev)}`}><Icon name="chevL" /></Link>
          <div>
            <h1>{monthLabel(month)}</h1>
            <p className="sub">{plural(s.transactionCount, 'transaction')}{month === thisMonth ? ` · ${daysLeft} days left` : ''}</p>
          </div>
          {nextMonth <= thisMonth ? (
            <Link className="btn icon-btn" href={`/overview?month=${nextMonth}`} aria-label={`Next month, ${monthLabel(nextMonth)}`}><Icon name="chevR" /></Link>
          ) : (
            <span className="btn icon-btn" aria-disabled="true" style={{ opacity: 0.4 }}><Icon name="chevR" /></span>
          )}
        </div>
        <Link className="btn btn-primary" href="/transactions/new"><Icon name="plus" size={18} /> Add transaction</Link>
      </header>

      {noSetupYet && (
        <Link className="banner" href="/get-started">
          <Icon name="info" /><span style={{ flex: 1 }}><strong>Let’s set things up.</strong> Bring in your Budget spreadsheet or start with common categories.</span><span className="cta">Get started →</span>
        </Link>
      )}
      {usedFallback && (
        <div className="note"><Icon name="info" size={16} /> There’s nothing in {monthLabel(monthKey(today))} yet, so this shows {monthLabel(month)}, your most recent month.</div>
      )}
      {s.uncategorizedCount > 0 && (
        <Link className="banner" href={`/transactions?month=${month}&uncategorized=1`}>
          <Icon name="info" />
          <span style={{ flex: 1 }}><strong>{plural(s.uncategorizedCount, 'transaction')}</strong> ({formatCents(s.uncategorizedCents)}) {s.uncategorizedCount === 1 ? 'has' : 'have'} no category yet and {s.uncategorizedCount === 1 ? 'is' : 'are'} not counted below.</span>
          <span className="cta">Sort them out →</span>
        </Link>
      )}

      {insights.length > 0 && (
        <section className="card" aria-labelledby="heads-up" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <h2 id="heads-up" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '2px 8px' }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, whiteSpace: 'nowrap' }}><Icon name="info" size={18} /> Heads-up</span> <span className="muted small" style={{ fontWeight: 400 }}>worked out on this computer from your own history</span></h2>
          <ul style={{ margin: 0, paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 6 }}>
            {insights.slice(0, 4).map((i) => (
              <li key={`${i.grp}|${i.sub}`}>
                {i.kind === 'overspend'
                  ? <><strong>{i.sub}</strong> is on pace to finish around {formatCents(i.projectedCents)}, {formatCents(i.overCents)} over the {formatCents(i.plannedCents!)} you planned.</>
                  : <><strong>{i.sub}</strong> is already {formatCents(i.spentCents)} this month, {formatCents(i.overCents)} more than a typical month ({formatCents(i.projectedCents)}).</>}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="row" aria-label="This month in numbers">
        <Kpi label="Income" value={formatCents(s.income)}>
          {prevSummary.income > 0 && <span className="small muted" style={{ fontWeight: 600 }}>{s.income >= prevSummary.income ? '+' : '−'}{formatCents(Math.abs(s.income - prevSummary.income))} vs {monthName(prev)}</span>}
        </Kpi>
        <Kpi label={isCurrent ? 'Spent so far' : 'Spent'} value={formatCents(s.spent)}>
          {prevSpent > 0 ? (
            <span className={`small ${s.spent <= prevSpent ? 'good' : 'warn'}`} style={{ fontWeight: 600 }}>
              {formatCents(Math.abs(s.spent - prevSpent))} {s.spent <= prevSpent ? 'less' : 'more'} than {month === thisMonth ? 'at this point in' : 'in'} {monthName(prev)}
            </span>
          ) : <span className="small muted">Expenses and bills</span>}
        </Kpi>
        <Kpi label="Saved" value={<>{formatCents(s.saved)} {s.savingsRatePct !== null && <span className="muted" style={{ fontSize: '.55em' }}>{s.savingsRatePct}%</span>}</>}>
          <span className="small muted num">{s.unspent > 0 && s.saved > s.recordedSaved ? `${formatCents(s.recordedSaved)} recorded + ${formatCents(s.unspent)} not spent` : s.savingsRatePct !== null ? 'of income, in savings and investments' : 'Savings and investments'}</span>
        </Kpi>
        {hasPlan ? (
          <Kpi label="Left to spend" value={formatCents(s.plannedSpend! - s.spent)}>
            <div className="bar"><i className={s.spent > s.plannedSpend! ? 'over' : undefined} style={{ width: `${Math.min(100, Math.round((s.spent / s.plannedSpend!) * 100))}%` }} /></div>
            <span className="small muted num">{Math.round((s.spent / s.plannedSpend!) * 100)}% of {formatCents(s.plannedSpend!)} used{daysLeft > 0 && s.plannedSpend! > s.spent ? ` · about ${formatCents(Math.round((s.plannedSpend! - s.spent) / daysLeft))} a day` : ''}</span>
          </Kpi>
        ) : (
          <Kpi label="Left over" value={<span className={s.leftOver < 0 ? 'warn' : undefined}>{formatCents(s.leftOver)}</span>}>
            <span className="small muted">Income minus spending and saving. <Link href="/settings?tab=budget">Set monthly amounts</Link> to see what’s left to spend.</span>
          </Kpi>
        )}
      </section>

      {roll && (
        <Link className="card" href="/savings" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline', gap: '4px 16px', textDecoration: 'none', color: 'inherit' }} aria-label="Cash carried over, see Savings">
          <span className="label">Cash carried over</span>
          <span className="num" style={{ fontWeight: 600 }}>{formatCents(roll.inCents)} in {roll.monthCents < 0 ? '−' : '+'} {formatCents(Math.abs(roll.monthCents))} this month = <strong>{formatCents(roll.outCents)}</strong></span>
          <span className="muted small" style={{ marginLeft: 'auto' }}>Savings &amp; Net worth →</span>
        </Link>
      )}

      <div className="row" style={{ alignItems: 'flex-start' }}>
        <section className="card" style={{ flex: '3 1 520px' }} aria-labelledby="bva">
          <div className="card-head">
            <h2 id="bva">{hasPlan ? 'Budget vs actual' : 'Where your money went'}</h2>
            <div className="seg" role="group" aria-label="Show">
              <Link href={`/overview?month=${month}&tab=expenses`} style={{ textDecoration: 'none' }}><button type="button" aria-pressed={tab === 'Expenses'} tabIndex={-1}>Expenses</button></Link>
              <Link href={`/overview?month=${month}&tab=bills`} style={{ textDecoration: 'none' }}><button type="button" aria-pressed={tab === 'Bills'} tabIndex={-1}>Bills</button></Link>
            </div>
          </div>
          {lines.length === 0 ? (
            <p className="muted" style={{ margin: '8px 0 0' }}>No {tab.toLowerCase()} in {monthLabel(month)} yet.</p>
          ) : (
            <>
              <p className="small muted" style={{ margin: '0 0 8px' }}>
                {hasPlan ? (elapsedPct !== null ? `The tick marks where you'd be if spending were even across the month (${elapsedPct}% today).` : 'Bars fill as you spend against the amount you planned.') : `Each bar is that category’s share of your ${tab.toLowerCase()}.`}
              </p>
              {lines.map((l) => <Line key={`${l.grp}|${l.sub}`} l={l} hasPlan={hasPlan} tabTotal={tabTotal} elapsedPct={elapsedPct} />)}
            </>
          )}
        </section>

        {(sharedWith || upcoming.length > 0) && (
          <div style={{ flex: '2 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
            {sharedWith && (
              <section className="card" aria-labelledby="shc">
                <div className="card-head"><h2 id="shc">Shared with {sharedWith.name}</h2><Link href={`/shared?with=${sharedWith.id}`} className="small" style={{ fontWeight: 600, textDecoration: 'none' }}>Open →</Link></div>
                <div className="label">{owesText(sharedWith.balance, sharedWith.name)}</div>
                <div className="big" style={{ margin: '4px 0 6px' }}>{formatCents(Math.abs(sharedWith.balance))}</div>
                <div className="muted small">{sharedWith.newCount ? `${plural(sharedWith.newCount, 'new split')} to look at` : 'Nothing new to look at'}</div>
              </section>
            )}
            {upcoming.length > 0 && (
              <section className="card" aria-labelledby="upc">
            <div className="card-head"><h2 id="upc">Upcoming bills</h2></div>
            {upcoming.map((u) => (
              <div key={u.name} className="list-row" style={{ display: 'flex', alignItems: 'center', gap: 14, padding: '12px 0' }}>
                <div className="datechip"><span className="th" style={{ fontSize: 11 }}>{u.mon}</span><span className="num" style={{ fontSize: 18, fontWeight: 600, lineHeight: 1 }}>{u.day}</span></div>
                <div style={{ minWidth: 0, flex: 1 }}><div style={{ fontWeight: 500 }}>{u.name}</div><div className="small muted">Bill{u.amountCents ? '' : ' · amount not set'}</div></div>
                <span className="num" style={{ fontWeight: 600 }}>{u.amountCents ? formatCents(u.amountCents) : '–'}</span>
              </div>
            ))}
          </section>
            )}
          </div>
        )}
      </div>

      <section className="card" aria-labelledby="rec">
        <div className="card-head"><h2 id="rec">Recent transactions</h2><Link href={`/transactions?month=${month}`} className="small" style={{ fontWeight: 600, textDecoration: 'none' }}>See all →</Link></div>
        {recent.length === 0 ? (
          <p className="muted" style={{ margin: '8px 0 0' }}>Nothing here yet. <Link href="/transactions/new">Add a transaction</Link>.</p>
        ) : (
          <div className="scroll"><div style={{ minWidth: 640 }}>
            <div className="trow th"><span>Date</span><span>Description</span><span>Category</span><span>Account</span><span className="right">Amount</span></div>
            {recent.map((t) => (
              <div key={t.id} className="trow list-row">
                <span className="muted num small">{t.date.slice(5).replace('-', '/')}</span>
                <span style={{ fontWeight: 500 }}>{t.description || t.sub || t.grp || <span className="muted">No description</span>}</span>
                <span>{t.grp ? <>{t.sub || t.grp} <span className="muted small">· {t.grp}</span></> : <span className="warn" style={{ fontWeight: 600 }}>Needs a category</span>}</span>
                <span className="muted">{t.accountName ?? '–'}</span>
                <span className="num right" style={{ fontWeight: 600 }}>{t.grp === 'Income' ? '+' : ''}{formatCents(t.amountCents)}</span>
              </div>
            ))}
          </div></div>
        )}
      </section>
    </>
  );
}

function Line({ l, hasPlan, tabTotal, elapsedPct }: { l: CategoryLine; hasPlan: boolean; tabTotal: number; elapsedPct: number | null }) {
  const planned = l.plannedCents;
  const over = planned !== null && l.spentCents > planned;
  const pct = planned !== null ? Math.min(100, Math.round((l.spentCents / planned) * 100)) : tabTotal > 0 ? Math.round((Math.max(0, l.spentCents) / tabTotal) * 100) : 0;
  return (
    <div className="brow list-row">
      <span style={{ fontWeight: 500 }}>{l.sub || l.grp}</span>
      <div className="bar">
        {(planned !== null || !hasPlan) && <i className={over ? 'over' : undefined} style={{ width: `${over ? 100 : pct}%` }} />}
        {hasPlan && planned !== null && elapsedPct !== null && <span className="tickmark" style={{ left: `${elapsedPct}%` }} />}
      </div>
      <div className="right">
        <div className="num" style={{ fontWeight: 600, fontSize: 14 }}>{planned !== null ? `${formatCents(l.spentCents)} of ${formatCents(planned)}` : formatCents(l.spentCents)}</div>
        {over ? (
          <div className="warn small num" style={{ fontWeight: 600, display: 'inline-flex', gap: 4, alignItems: 'center' }}><Icon name="warn" size={14} /> Over by {formatCents(l.spentCents - planned!)}</div>
        ) : planned !== null ? (
          <div className="muted small num">{formatCents(planned - l.spentCents)} left</div>
        ) : hasPlan ? (
          <div className="muted small">No amount planned</div>
        ) : (
          <div className="muted small num">{pct}%</div>
        )}
      </div>
    </div>
  );
}

/** The next due date of each bill in the coming month, soonest first. */
function upcomingBills(bills: { name: string; dueDay: number; amountCents: number | null }[], today: string) {
  const day = Number(today.slice(8));
  const thisMonth = monthKey(today);
  const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  return bills
    .map((b) => {
      const useThis = b.dueDay >= day;
      const m = useThis ? thisMonth : addMonths(thisMonth, 1);
      const d = Math.min(b.dueDay, daysInMonth(m));
      return { name: b.name, amountCents: b.amountCents, sort: `${m}-${String(d).padStart(2, '0')}`, mon: MON[Number(m.slice(5)) - 1], day: d };
    })
    .sort((a, b) => a.sort.localeCompare(b.sort))
    .slice(0, 6);
}

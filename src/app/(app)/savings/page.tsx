import Link from 'next/link';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { ACCOUNT_TYPE_LABELS } from '@/lib/constants';
import { addMonths, monthKey, monthLabel, todayIso } from '@/lib/dates';
import { formatCents } from '@/lib/money';
import { listAccounts } from '@/lib/db/repo/accounts';
import { netWorthAt, netWorthSeries } from '@/lib/db/repo/balances';
import { goalProgress, type GoalProgress } from '@/lib/db/repo/goals';
import { averageMonthlySpent, yearSavings } from '@/lib/db/repo/reports';
import { DialogButton } from '@/components/DialogButton';
import { Icon } from '@/components/Icon';
import { getOpening, rolloverFor, rolloverYear } from '@/lib/db/repo/rollover';
import { defaultMonth } from '@/lib/month';
import { countsUnspentAsSaved } from '@/lib/db/repo/profiles';
import { BalancesForm, CountUnspentForm, GoalForm, OpeningForm, TargetForm } from './forms';

export const metadata = { title: 'Savings & Net worth' };

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dollarsText = (c: number | null) => (c === null ? '' : (c / 100).toFixed(2));

function Kpi({ label, value, children }: { label: string; value: React.ReactNode; children?: React.ReactNode }) {
  return <div className="card kpi"><span className="label">{label}</span><span className="big">{value}</span>{children}</div>;
}

function GoalCard({ g }: { g: GoalProgress }) {
  const p = g.projection;
  return (
    <article className="card" style={{ flex: '1 1 280px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
        <h3 className="goal-name">{g.name.trim()}</h3>
        {g.targetCents ? <span className="muted num small" style={{ fontWeight: 600 }}>{g.pct}%</span> : null}
      </div>
      <div><span className="big" style={{ fontSize: 28 }}>{formatCents(g.savedCents)}</span>{g.targetCents ? <span className="muted"> of {formatCents(g.targetCents)}</span> : <span className="muted"> saved</span>}</div>
      {g.targetCents ? <div className="bar"><i style={{ width: `${g.pct}%` }} /></div> : null}
      <div className="small num">
        {g.monthlyCents ? `Plan ${formatCents(g.monthlyCents)} a month` : 'No monthly plan'}
        {g.avgMonthlyCents > 0 ? ` · you average ${formatCents(g.avgMonthlyCents)}` : g.monthsSinceDeposit !== null ? ` · nothing added lately` : ''}
      </div>
      {g.stalled ? (
        <div className="small warn" style={{ fontWeight: 600, display: 'inline-flex', gap: 6, alignItems: 'center' }}><Icon name="warn" size={14} />{g.monthsSinceDeposit === null ? 'No money added yet' : `No money added in ${g.monthsSinceDeposit} months`}</div>
      ) : p.status === 'reached' ? (
        <div className="small good" style={{ fontWeight: 600 }}>Goal reached 🎉</div>
      ) : p.status === 'on-track' ? (
        <div className="small good num" style={{ fontWeight: 600 }}>{p.usedPlan ? 'At your planned amount' : 'On track'} for about {monthLabel(p.etaMonth!)}</div>
      ) : p.status === 'no-pace' ? (
        <div className="small muted">Add a monthly plan to see when you’ll get there</div>
      ) : null}
      <div>
        <DialogButton label="Edit" title={g.name.trim()} kicker="Savings goal">
          <GoalForm goal={{ id: g.id, name: g.name, target: dollarsText(g.targetCents), starting: dollarsText(g.startingCents), monthly: dollarsText(g.monthlyCents), notes: g.notes }} />
        </DialogButton>
      </div>
    </article>
  );
}

export default async function SavingsPage({ searchParams }: { searchParams: Promise<{ year?: string }> }) {
  const me = await requireProfile();
  const db = getDb();
  const sp = await searchParams;
  const today = todayIso();
  const thisYear = Number(today.slice(0, 4));
  const year = /^\d{4}$/.test(sp.year ?? '') ? Number(sp.year) : thisYear;
  const current = monthKey(today);

  const target = me.savingsTargetPct;
  const seriesEnd = year === thisYear ? current : `${year}-12`;
  // independent reads, fetched together
  const [goals, y, countUnspent, nw, lastMonthNw, series, accounts, avgSpent, opening, nowMonthInfo, rollYear] = await Promise.all([
    goalProgress(db, me.id, today), yearSavings(db, me.id, year), countsUnspentAsSaved(db, me.id), netWorthAt(db, me.id, today),
    netWorthAt(db, me.id, `${addMonths(current, -1)}-31`), netWorthSeries(db, me.id, seriesEnd, 12), listAccounts(db, me.id),
    averageMonthlySpent(db, me.id, current, 3), getOpening(db, me.id), defaultMonth(db, me.id), rolloverYear(db, me.id, year),
  ]);
  const emergency = goals.find((g) => /emergency/i.test(g.name)) ?? null;
  const coverage = emergency && avgSpent > 0 ? emergency.savedCents / avgSpent : null;

  const roll = await rolloverFor(db, me.id, nowMonthInfo.month);

  const owned = nw.items.filter((i) => i.type !== 'credit');
  const owed = nw.items.filter((i) => i.type === 'credit');
  const points = series.map((s, i) => ({ i, v: s.netCents })).filter((p): p is { i: number; v: number } => p.v !== null);
  const lo = Math.min(...points.map((p) => p.v)), hi = Math.max(...points.map((p) => p.v));
  const span = Math.max(hi - lo, 1);
  const X = (i: number) => 56 + i * 49;
  const Y = (v: number) => 190 - ((v - lo) / span) * 170;
  const line = points.map((p) => `${X(p.i).toFixed(1)},${Y(p.v).toFixed(1)}`).join(' ');
  const maxRate = Math.max(20, target + 5, ...y.months.map((m) => m.ratePct ?? 0));
  const barH = (pct: number) => Math.round((Math.max(pct, 0) / maxRate) * 140);

  return (
    <>
      <header className="head">
        <div><h1>Savings &amp; Net worth</h1><p className="sub">Goals follow your Savings transactions · net worth comes from your account balances</p></div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <Link className="btn icon-btn" href={`/savings?year=${year - 1}`} aria-label={`Previous year, ${year - 1}`}><Icon name="chevL" /></Link>
          <strong className="num" style={{ minWidth: 48, textAlign: 'center' }}>{year}</strong>
          {year < thisYear ? <Link className="btn icon-btn" href={`/savings?year=${year + 1}`} aria-label={`Next year, ${year + 1}`}><Icon name="chevR" /></Link> : <span className="btn icon-btn" aria-disabled="true" style={{ opacity: 0.4 }}><Icon name="chevR" /></span>}
          {accounts.length > 0 && (
            <DialogButton label="Update balances" className="btn btn-primary" title="Update balances" kicker="Net worth">
              <BalancesForm today={today} accounts={accounts.map((a) => ({ id: a.id, name: a.name, kind: ACCOUNT_TYPE_LABELS[a.type], current: dollarsText(nw.items.find((i) => i.accountId === a.id)?.balanceCents ?? null) }))} />
            </DialogButton>
          )}
        </div>
      </header>

      <section className="row" aria-label="Summary">
        <Kpi label="Net worth" value={nw.items.length ? formatCents(nw.netCents) : '–'}>
          {nw.items.length && lastMonthNw.items.length
            ? (nw.netCents === lastMonthNw.netCents
              ? <span className="small muted" style={{ fontWeight: 600 }}>No change since last month</span>
              : <span className={`small ${nw.netCents > lastMonthNw.netCents ? 'good' : 'warn'}`} style={{ fontWeight: 600 }}>{nw.netCents > lastMonthNw.netCents ? '+' : '−'}{formatCents(Math.abs(nw.netCents - lastMonthNw.netCents))} since last month</span>)
            : <span className="small muted">{accounts.length ? 'Update balances to track it' : 'Add accounts in Settings first'}</span>}
        </Kpi>
        <Kpi label={`Saved in ${year}`} value={formatCents(y.savedCents)}><span className="small muted">{countUnspent ? 'Savings, investments and money you didn’t spend' : 'Savings and investments only'}</span><CountUnspentForm on={countUnspent} /></Kpi>
        <Kpi label={`Savings rate in ${year}`} value={y.ratePct === null ? '–' : `${y.ratePct}%`}>
          <span className="small muted">of income · target {target}%</span>
          <TargetForm pct={target} />
        </Kpi>
        <Kpi label={emergency ? `${emergency.name.trim()} covers` : 'Emergency fund covers'} value={coverage === null ? '–' : `${coverage.toFixed(1)} months`}>
          <span className="small muted">{coverage === null ? (emergency ? 'Needs a few months of spending to compare' : 'Add a goal named Emergency') : `of your usual spending (${formatCents(avgSpent)} a month)`}</span>
        </Kpi>
      </section>

      <section className="card" aria-labelledby="roll">
        <div className="card-head">
          <h2 id="roll">Cash carried over</h2>
          <DialogButton label={opening ? 'Change opening balance' : 'Set opening balance'} className="btn" title="Opening balance" kicker="Rollover">
            <OpeningForm amount={dollarsText(opening?.cents ?? null)} month={opening?.month ?? `${year}-01`} />
          </DialogButton>
        </div>
        {!opening || !roll ? (
          <p className="muted" style={{ margin: '4px 0 0' }}>Your sheet’s “Rollover” carried what you didn’t spend into the next month. Set the balance you started with and the app does the same, month after month.</p>
        ) : (
          <>
            <p className="small muted" style={{ margin: '4px 0 12px' }}>Everything you haven’t spent so far: your opening balance of {formatCents(opening.cents)} in {monthLabel(opening.month)}, plus each month’s leftover. It’s kept separate from your goals and from net worth.</p>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, flexWrap: 'wrap' }}>
              <span className="big num">{formatCents(roll.outCents)}</span>
              <span className="muted small num">at the end of {monthLabel(nowMonthInfo.month)} · {formatCents(roll.inCents)} carried in {roll.monthCents < 0 ? '−' : '+'} {formatCents(Math.abs(roll.monthCents))} this month</span>
            </div>
            <div style={{ marginTop: 14, overflowX: 'auto' }}>
              {(() => {
                const cols = { display: 'grid', gridTemplateColumns: '56px repeat(3, minmax(100px, 1fr))', gap: 8, padding: '9px 0', minWidth: 420 } as const;
                return (
                  <>
                    <div className="th" style={cols}><span>{year}</span><span style={{ textAlign: 'right' }}>Carried in</span><span style={{ textAlign: 'right' }}>This month</span><span style={{ textAlign: 'right' }}>Carried out</span></div>
                    {rollYear.map(({ month, roll: r }, i) => r && month <= nowMonthInfo.month && (
                      <div key={month} className="list-row" style={cols}>
                        <span>{MON[i]}</span>
                        <span className="num" style={{ textAlign: 'right' }}>{formatCents(r.inCents)}</span>
                        <span className={`num${r.monthCents < 0 ? ' warn' : ''}`} style={{ textAlign: 'right' }}>{r.monthCents < 0 ? '−' : '+'}{formatCents(Math.abs(r.monthCents))}</span>
                        <span className="num" style={{ textAlign: 'right', fontWeight: 600 }}>{formatCents(r.outCents)}</span>
                      </div>
                    ))}
                  </>
                );
              })()}
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="goals">
        <div className="card-head" style={{ marginBottom: 12 }}>
          <h2 id="goals">Goals</h2>
          <DialogButton label="Add a goal" className="btn" icon="plus" title="Add a goal" kicker="Savings goal"><GoalForm goal={{ name: '', target: '', starting: '', monthly: '', notes: '' }} /></DialogButton>
        </div>
        {goals.length === 0 ? <p className="muted">No goals yet. Add one, like an emergency fund, then record deposits as <strong>Savings</strong> transactions with the same name.</p>
          : <div className="row">{goals.map((g) => <GoalCard key={g.id} g={g} />)}</div>}
      </section>

      <div className="row">
        <section className="card" style={{ flex: '1 1 420px' }} aria-labelledby="rate">
          <h2 id="rate">Savings rate by month</h2>
          <p className="small muted" style={{ margin: '4px 0 16px' }}>Share of income saved{countUnspent ? ' (including what you didn’t spend)' : ' in Savings and Investments'}. Dashed line = your {target}% target.</p>
          <div className="cols">
            <span className="target" style={{ bottom: 18 + barH(target) }} />
            <span className="target-label" style={{ bottom: 22 + barH(target) }}>{target}%</span>
            {y.months.map((m, i) => (
              <div key={m.month} title={`${MON[i]}: ${m.ratePct === null ? 'no income recorded' : `${m.ratePct}% of income saved`}`}>
                <span className="num" style={{ visibility: m.ratePct !== null && m.ratePct > 0 ? 'visible' : 'hidden' }}>{m.ratePct ?? 0}%</span>
                <i style={{ height: m.ratePct && m.ratePct > 0 ? barH(m.ratePct) : 2, opacity: m.month === current ? 1 : 0.55 }} />
                <em>{MON[i]}</em>
              </div>
            ))}
          </div>
        </section>

        <section className="card" style={{ flex: '1 1 420px' }} aria-labelledby="nw">
          <h2 id="nw">Net worth</h2>
          <p className="small muted" style={{ margin: '4px 0 16px' }}>What you own minus what you owe on cards, at the end of each month.</p>
          {points.length < 2 ? (
            <p className="muted" style={{ margin: 0 }}>{accounts.length === 0 ? 'Add your accounts in Settings, then record their balances.' : 'Record balances on two different months to see the line. Update balances above.'}</p>
          ) : (
            <svg viewBox="0 0 600 230" role="img" aria-label={`Net worth from ${formatCents(points[0].v)} to ${formatCents(points[points.length - 1].v)}`} style={{ width: '100%', height: 'auto', display: 'block' }}>
              {[0, 1, 2, 3].map((k) => { const yy = 20 + k * 56.7; const v = hi - (span * (yy - 20)) / 170; return <g key={k}><line x1="48" y1={yy} x2="590" y2={yy} stroke="var(--rule)" /><text x="40" y={yy + 4} textAnchor="end" className="svgt">{formatCents(Math.round(v / 100) * 100).replace('.00', '')}</text></g>; })}
              <path d={`M${X(points[0].i).toFixed(1)},190 L${line.split(' ').join(' L')} L${X(points[points.length - 1].i).toFixed(1)},190 Z`} fill="var(--bar)" fillOpacity=".12" />
              <polyline points={line} fill="none" stroke="var(--bar)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={X(points[points.length - 1].i)} cy={Y(points[points.length - 1].v)} r="5" fill="var(--bar)" stroke="var(--surface)" strokeWidth="2" />
              {series.map((s, i) => (i % 2 === 0 ? <text key={s.month} x={X(i)} y="214" textAnchor="middle" className="svgt">{MON[Number(s.month.slice(5)) - 1]}</text> : null))}
            </svg>
          )}
        </section>
      </div>

      <section className="card" aria-labelledby="bal">
        <div className="card-head"><h2 id="bal">Balances</h2><span className="muted small">As of today · cards come from statements you add</span></div>
        <div className="row" style={{ gap: 32 }}>
          {[['What you own', owned, nw.assetsCents], ['What you owe', owed, nw.liabilitiesCents]].map(([title, items, total]) => (
            <div key={title as string} style={{ flex: '1 1 300px', minWidth: 0 }}>
              <div className="th" style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0' }}><span>{title as string}</span><span className="num">{formatCents(total as number)}</span></div>
              {(items as typeof owned).length === 0 && <p className="muted small list-row" style={{ margin: 0, padding: '11px 0' }}>Nothing recorded yet.</p>}
              {(items as typeof owned).map((a) => (
                <div key={a.accountId} className="list-row" style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '11px 0' }}>
                  <span style={{ flex: 1 }}>{a.name} <span className="muted small">· {ACCOUNT_TYPE_LABELS[a.type].toLowerCase()} · {a.date.slice(5).replace('-', '/')}</span></span>
                  <span className="num" style={{ fontWeight: 600 }}>{formatCents(a.balanceCents)}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
        {nw.missing.length > 0 && <p className="muted small" style={{ margin: '12px 0 0' }}>No balance yet for {nw.missing.join(', ')}.</p>}
        <p className="muted small" style={{ margin: '8px 0 0' }}>Money someone owes you from shared purchases isn’t counted until it’s paid.</p>
      </section>
    </>
  );
}

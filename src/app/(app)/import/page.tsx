import Link from 'next/link';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { formatCents } from '@/lib/money';
import { listCategories } from '@/lib/db/repo/setup';
import { listProfiles } from '@/lib/db/repo/profiles';
import { getStatement, listStatements, type Statement } from '@/lib/db/repo/statements';
import { Icon } from '@/components/Icon';
import { plural } from '@/lib/text';
import { listAccounts } from '@/lib/db/repo/accounts';
import { UploadForm } from './UploadForm';
import { CsvForm } from './CsvForm';
import { ReviewForm } from './ReviewForm';

export const metadata = { title: 'Import' };

const period = (s: Statement) => (s.periodStart && s.periodEnd ? `${s.periodStart.slice(5).replace('-', '/')} – ${s.periodEnd.slice(5).replace('-', '/')}` : '');

function StatementCard({ s }: { s: Statement }) {
  return (
    <article className="card" style={{ flex: '1 1 260px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
        <strong>{s.bank}</strong><span className="muted small">{s.accountName ?? 'No account'}</span>
      </div>
      <div className="muted small num">{period(s)} · {s.fileName}</div>
 {s.source === 'csv' && s.warnings.length === 0 ? <span className="pill pill-good" style={{ alignSelf: 'flex-start' }}><Icon name="check" size={14} /> Bank CSV file</span>
        : s.warnings.length === 0
        ? <span className="pill pill-good" style={{ alignSelf: 'flex-start' }}><Icon name="check" size={14} /> Totals match</span>
        : s.warnings.map((w) => <div key={w} className="warn small" style={{ fontWeight: 600 }}>{w}</div>)}
      {(s.dueDate || s.newBalanceCents !== null) && (
        <div className="small num list-row" style={{ paddingTop: 10 }}>
          <span className="muted">Payment due</span> <strong>{s.dueDate ?? '–'}{s.newBalanceCents !== null ? ` · ${formatCents(s.newBalanceCents)}` : ''}{s.minimumDueCents !== null ? ` (min ${formatCents(s.minimumDueCents)})` : ''}</strong>
        </div>
      )}
      <div className="small" style={{ fontWeight: 600, color: s.status === 'review' ? 'var(--warn)' : 'var(--muted)' }}>
        {s.status === 'review' ? 'Waiting for your review ↓' : `Added ${s.rowsAdded} transactions`}
      </div>
    </article>
  );
}

export default async function ImportPage({ searchParams }: { searchParams: Promise<{ added?: string; skipped?: string; mode?: string }> }) {
  const sp = await searchParams;
  const me = await requireProfile();
  const db = getDb();
  const categories = await listCategories(db, me.id);
  const others = (await listProfiles(db)).filter((p) => p.id !== me.id).map((p) => ({ id: p.id, name: p.name }));
  const all = await listStatements(db, me.id);
  const waiting = await Promise.all(all.filter((s) => s.status === 'review').map(async (s) => (await getStatement(db, me.id, s.id))!));
  const done = all.filter((s) => s.status === 'added').slice(0, 8);
  const mode = sp.mode === 'pdf' ? 'pdf' : 'csv';
  const csvAccounts = (await listAccounts(db, me.id)).map((a) => ({ id: a.id, label: `${a.name}${a.bank ? ` · ${a.bank}` : ''}${a.last4 ? ` ····${a.last4}` : ''}`, saved: a.csvMapping ?? null }));
  const hasKey = Boolean(process.env.ANTHROPIC_API_KEY?.trim() || process.env.BUDGET_FAKE_CLAUDE_FILE);

  return (
    <>
      <header>
        <h1>Import transactions</h1>
        <p className="sub">{mode === 'csv' ? `Pick the account, then the CSV your bank gave you. Nothing reaches ${me.name}’s transactions until you add it.` : `Claude reads each statement PDF into ${me.name}’s accounts. Nothing reaches your transactions until you add it.`}</p>
        <div className="seg" role="group" aria-label="Import from" style={{ marginTop: 12 }}>
          <Link href="/import" style={{ textDecoration: 'none' }}><button type="button" aria-pressed={mode === 'csv'} tabIndex={-1}>Bank CSV file</button></Link>
          <Link href="/import?mode=pdf" style={{ textDecoration: 'none' }}><button type="button" aria-pressed={mode === 'pdf'} tabIndex={-1}>Statement PDF</button></Link>
        </div>
        <p className="muted small" style={{ margin: '10px 0 0' }}>
          Moving over a whole budget kept in Excel (.xlsx)? Import it from <Link href="/settings?tab=data">Settings › Data &amp; keys</Link>.
          {mode === 'pdf' && !db.isLocalFile && ' PDFs larger than about 4 MB can’t be uploaded to the hosted site; use the bank CSV file instead.'}
        </p>
      </header>
      {sp.added !== undefined && /^\d+$/.test(sp.added) && (
        <div className="alert alert-ok" role="status">
          <span style={{ flex: 1 }}>{plural(Number(sp.added), 'transaction')} added{Number(sp.skipped) > 0 ? `, ${plural(Number(sp.skipped), 'row')} you already had skipped` : ''}. <Link href="/transactions" style={{ fontWeight: 600 }}>See them →</Link></span>
        </div>
      )}
      <section className="card">{mode === 'csv' ? <CsvForm accounts={csvAccounts} aiAvailable={Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.BUDGET_FAKE_GEMINI_FILE)} /> : <UploadForm hasKey={hasKey} />}</section>

      {waiting.map((s) => (
        <section key={s.id} className="card" aria-label={`Review ${s.fileName}`} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="row">
            <StatementCard s={s} />
            <div style={{ flex: '3 1 480px' }}>
              <h2>Review · {s.bank}{period(s) ? `, ${period(s)}` : ''}</h2>
              {s.paymentsSkipped > 0 && <p className="sub">{s.source === 'csv' ? `${s.paymentsSkipped} card payment${s.paymentsSkipped === 1 ? ' is' : 's are'} unticked (not income or spending)` : `${s.paymentsSkipped} card payment${s.paymentsSkipped === 1 ? '' : 's'} skipped`} · {s.duplicatesSkipped} already imported</p>}
            </div>
          </div>
          <ReviewForm
            statementId={s.id}
            accountName={s.accountName}
            categories={categories}
            others={others}
            rows={s.rows.map((r) => ({ id: r.id, date: r.date, description: r.description, rawDescription: r.rawDescription, grp: r.grp, sub: r.sub, amountText: formatCents(r.amountCents), note: r.note, splitWithId: r.splitWithId, kind: r.kind }))}
          />
        </section>
      ))}

      {done.length > 0 && (
        <section aria-labelledby="past">
          <h2 id="past" style={{ marginBottom: 12 }}>Recently added</h2>
          <div className="row">{done.map((s) => <StatementCard key={s.id} s={s} />)}</div>
        </section>
      )}
      {waiting.length === 0 && done.length === 0 && (
        <p className="muted">Nothing imported yet. After you add a file, it appears here with its payment due date. <Link href="/settings?tab=accounts">Check your accounts</Link> first so each bank has one with “Import statement PDFs” ticked.</p>
      )}
    </>
  );
}

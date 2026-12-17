import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { monthKey, monthLabel, todayIso } from '@/lib/dates';
import { getSummary } from '@/lib/db/repo/summaries';
import { listProfiles } from '@/lib/db/repo/profiles';
import { Icon } from '@/components/Icon';
import { isDemo } from '@/lib/demo-mode';
import { Chat, Rich } from './Chat';
import { SummaryButton } from './SummaryButton';
import { PayloadPreview } from './PayloadPreview';
import { setMerchantsAction } from './actions';

export const metadata = { title: 'Ask' };

export default async function AskPage() {
  const me = await requireProfile();
  const db = getDb();
  const month = monthKey(todayIso());
  const summary = await getSummary(db, me.id, month);
  const hasKey = Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.BUDGET_FAKE_GEMINI_FILE);
  const hasOther = (await listProfiles(db)).length > 1;
  const suggestions = [
    'Where did my money go last month?',
    'Which category grew the most this year?',
    'When will I reach my savings goals?',
    'What if I cut Eating Out by $50 a month?',
  ];
  const bullets = summary ? summary.text.split('\n').map((l) => l.replace(/^\s*[-*•]\s*/, '').trim()).filter(Boolean) : [];

  return (
    <>
      <header>
        <h1>Ask about your money</h1>
        <p className="sub">Answered by Gemini (free tier) from totals this app works out for {me.name}’s profile.</p>
      </header>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <section className="card" style={{ flex: '3 1 520px' }} aria-labelledby="chat">
          <h2 id="chat" style={{ marginBottom: 12 }}>Questions</h2>
          <Chat suggestions={suggestions} hasKey={hasKey} />
        </section>
        <div style={{ flex: '2 1 320px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card" aria-labelledby="sum">
            <h2 id="sum">{monthLabel(month)} so far</h2>
            <p className="muted" style={{ margin: '4px 0 10px', fontSize: 12 }}>{summary ? `Written ${summary.createdAt.slice(0, 10)} · saved, so reopening it costs nothing` : 'Five short bullets about this month.'}</p>
            {bullets.length > 0 && <ul style={{ margin: '0 0 12px', paddingLeft: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>{bullets.map((b, i) => <li key={i}><Rich text={b} /></li>)}</ul>}
            <SummaryButton hasSummary={bullets.length > 0} />
          </section>

          <section className="card" aria-labelledby="priv" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 id="priv" style={{ display: 'flex', alignItems: 'center', gap: 8 }}><span className="good" style={{ display: 'inline-flex' }}><Icon name="shield" size={18} /></span>What Gemini sees</h2>
            <div style={{ fontSize: 14 }}>
              <div><strong>Sent:</strong> your monthly totals per category, planned amounts, goal progress, savings rate, net worth and the shared balance as plain numbers, plus your question.</div>
              <div style={{ marginTop: 6 }}><strong>Never sent:</strong> individual transactions, descriptions, account names, statements{hasOther ? ', or anything from another profile' : ''}.</div>
            </div>
            <form action={setMerchantsAction} className="list-row" style={{ paddingTop: 12 }}>
              <input type="hidden" name="on" value={me.aiShareMerchants ? '0' : '1'} />
              <p style={{ margin: '0 0 8px', fontSize: 14 }}>Merchant names and their totals are <strong>{me.aiShareMerchants ? 'shared' : 'not shared'}</strong>{me.aiShareMerchants ? '' : ' (needed for questions like “how much at Starbucks?”)'}.</p>
              <button className="btn btn-sm" type="submit">{me.aiShareMerchants ? 'Stop sharing merchant names' : 'Share merchant names'}</button>
            </form>
            <PayloadPreview />
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>On the free tier Google may use what you send to improve its products, and people may review it.</p>
            {!hasKey && !isDemo() && <div className="alert alert-error">No Gemini key yet. Get a free one at aistudio.google.com, put <code>GEMINI_API_KEY=…</code> in <code>.env.local</code> (or your host’s settings), then restart the app.</div>}
          </section>
        </div>
      </div>
    </>
  );
}

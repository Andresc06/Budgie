'use client';

import { useActionState, useState } from 'react';
import { AVATAR_COLORS, AVATAR_SYMBOLS } from '@/lib/constants';
import { Avatar } from '@/components/Avatar';
import { AvatarPicker } from '@/components/AvatarPicker';
import { PALETTE_SWATCHES } from '@/lib/palette-swatches';
import { Icon } from '@/components/Icon';
import type { ActionState } from '@/lib/action-state';
import { createProfileAction } from './actions';

const STEPS = ['About them', 'Starting setup', 'Their cards', 'Colors'];
const BANKS = ['Chase', 'American Express', 'Capital One', 'Bank of America', 'Discover', 'Other bank'];

export function Wizard({ myName }: { myName: string }) {
  const [state, action, pending] = useActionState<ActionState, FormData>(createProfileAction, {});
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [avatar, setAvatar] = useState(AVATAR_COLORS[1]);
  const [symbol, setSymbol] = useState(AVATAR_SYMBOLS[1] as string);
  const [pw, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [start, setStart] = useState<'copy' | 'default' | 'xlsx'>('copy');
  const [palette, setPalette] = useState('berry');
  const [mode, setMode] = useState('auto');
  const [cards, setCards] = useState<{ bank: string; name: string }[]>([{ bank: 'Chase', name: 'Chase Credito' }]);
  const [problem, setProblem] = useState('');

  const initial = (name.trim()[0] ?? 'N').toUpperCase();
  const shown = name.trim() || 'New person';

  const next = () => {
    if (step === 1) {
      if (!name.trim()) return setProblem('Enter their name.');
      if ((pw || again) && pw.length < 8) return setProblem('The password needs at least 8 characters (or leave both empty for none).');
      if (pw !== again) return setProblem('The two passwords are not the same.');
    }
    setProblem('');
    setStep((s) => Math.min(4, s + 1));
  };

  return (
    <form
      action={action}
      onKeyDown={(e) => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT' && (e.target as HTMLInputElement).type !== 'file') { e.preventDefault(); if (step < 4) next(); } }}
      style={{ display: 'flex', flexDirection: 'column', gap: 20 }}
    >
      <ol className="steps" aria-label="Steps" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {STEPS.map((s, i) => (
          <li key={s} className={`step${i + 1 === step ? ' on' : i + 1 < step ? ' done' : ''}`} aria-current={i + 1 === step ? 'step' : undefined}>
            <b>{i + 1 < step ? '✓' : i + 1}</b>{s}
          </li>
        ))}
      </ol>

      <section className="card" style={{ padding: 28 }}>
        {/* Step 1 */}
        <div className="wizard-step" hidden={step !== 1} style={{ display: step === 1 ? 'flex' : 'none', flexDirection: 'column', gap: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <Avatar color={avatar} symbol={symbol} initial={initial} size={64} />
            <div className="muted small">This is how the profile looks in the menu and on the login screen.</div>
          </div>
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6, maxWidth: 420 }}>
            <span className="th">Name</span>
            <span className="field field-lg"><input name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Their first name" autoComplete="off" /></span>
          </label>
          <div>
            <span className="th">Picture</span>
            <AvatarPicker name="symbol" value={symbol} color={avatar} onChange={setSymbol} />
          </div>
          <div>
            <span className="th">Color</span>
            <input type="hidden" name="avatar" value={avatar} />
            <div style={{ display: 'flex', gap: 10, marginTop: 8, flexWrap: 'wrap' }}>
              {AVATAR_COLORS.map((c) => <button key={c} type="button" className="swatch-btn" aria-pressed={c === avatar} aria-label={`Color ${c}`} style={{ background: c }} onClick={() => setAvatar(c)} />)}
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, maxWidth: 640 }}>
            <label style={{ flex: '1 1 220px', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="th">Password (optional)</span>
              <span className="field field-lg"><input type="password" name="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" /></span>
            </label>
            <label style={{ flex: '1 1 220px', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="th">Type it again</span>
              <span className="field field-lg"><input type="password" name="again" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></span>
            </label>
          </div>
          <p className="muted small" style={{ margin: 0 }}>Leave both empty and they open their budget with one click. They can add a password later.</p>
        </div>

        {/* Step 2 */}
        <div className="wizard-step" hidden={step !== 2} style={{ display: step === 2 ? 'flex' : 'none', flexDirection: 'column', gap: 14 }}>
          <label className="choice">
            <input type="radio" name="start" value="copy" checked={start === 'copy'} onChange={() => setStart('copy')} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div><strong>Copy from {myName}</strong><div className="muted small">Start with the same setup (never transactions). Choose what to bring:</div></div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px 18px', fontSize: 14 }}>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}><input type="checkbox" name="copyCategories" defaultChecked />Categories and subcategories</label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}><input type="checkbox" name="copyBills" defaultChecked />Bills list</label>
                <label style={{ display: 'flex', gap: 8, alignItems: 'center', cursor: 'pointer' }}><input type="checkbox" name="copyGoals" defaultChecked />Savings goals</label>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14, fontSize: 14 }}>
                <span>Budget amounts:</span>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}><input type="radio" name="copyBudgets" value="empty" defaultChecked />Start empty</label>
                <label style={{ display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer' }}><input type="radio" name="copyBudgets" value="copy" />Copy mine</label>
              </div>
            </div>
          </label>
          <label className="choice">
            <input type="radio" name="start" value="default" checked={start === 'default'} onChange={() => setStart('default')} />
            <div><strong>Common categories</strong><div className="muted small">Income, Expenses, Bills, Savings, Investments and Debts with everyday subcategories.</div></div>
          </label>
          <label className="choice">
            <input type="radio" name="start" value="xlsx" checked={start === 'xlsx'} onChange={() => setStart('xlsx')} />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div><strong>Import their own Budget spreadsheet</strong><div className="muted small">If they use the same Google Sheets template: File › Download › Microsoft Excel (.xlsx). Brings categories, bills, goals and past transactions.</div></div>
              <input type="file" name="file" accept=".xlsx" onChange={() => setStart('xlsx')} />
            </div>
          </label>
        </div>

        {/* Step 3 */}
        <div className="wizard-step" hidden={step !== 3} style={{ display: step === 3 ? 'flex' : 'none', flexDirection: 'column', gap: 14 }}>
          <p className="muted" style={{ margin: 0, fontSize: 14 }}>Statement PDFs from these banks will go into these accounts for {shown}. Names can match yours; the accounts stay separate. You can add more later in Settings.</p>
          {cards.map((c, i) => (
            <div key={i} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'flex-end' }}>
              <label style={{ flex: '1 1 180px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="th">Bank</span>
                <span className="field field-select" style={{ minHeight: 44 }}>
                  <select name="cardBank" value={c.bank} onChange={(e) => setCards(cards.map((x, j) => (j === i ? { ...x, bank: e.target.value } : x)))}>{BANKS.map((b) => <option key={b}>{b}</option>)}</select>
                </span>
              </label>
              <label style={{ flex: '2 1 220px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                <span className="th">Account name</span>
                <span className="field"><input name="cardName" value={c.name} onChange={(e) => setCards(cards.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} /></span>
              </label>
              <button type="button" className="btn icon-btn" aria-label={`Remove ${c.name || c.bank}`} onClick={() => setCards(cards.filter((_, j) => j !== i))}><Icon name="x" size={18} /></button>
            </div>
          ))}
          <div><button type="button" className="btn" onClick={() => setCards([...cards, { bank: 'Chase', name: '' }])}><Icon name="plus" size={18} /> Add a card</button></div>
        </div>

        {/* Step 4 */}
        <div className="wizard-step" hidden={step !== 4} style={{ display: step === 4 ? 'flex' : 'none', flexDirection: 'column', gap: 16 }}>
          <div><h2>Colors for {shown}</h2><p className="sub">They can change this any time in Settings › Appearance.</p></div>
          <input type="hidden" name="palette" value={palette} />
          <input type="hidden" name="mode" value={mode} />
          <div className="row" style={{ gap: 12 }}>
            {PALETTE_SWATCHES.map((p) => (
              <button key={p.id} type="button" className="pal" aria-pressed={palette === p.id} onClick={() => setPalette(p.id)}>
                <span className="sw" aria-hidden="true">{p.sw.map((c, i) => <i key={i} style={{ background: c }} />)}</span>{p.label}
              </button>
            ))}
          </div>
          <div className="seg" role="group" aria-label="Light or dark" style={{ alignSelf: 'flex-start' }}>
            {['auto', 'light', 'dark'].map((m) => <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>{m[0].toUpperCase() + m.slice(1)}</button>)}
          </div>
        </div>
      </section>

      {(problem || state.error) && <div className="alert alert-error" role="alert">{problem || state.error}</div>}

      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        {step > 1 ? <button type="button" className="btn" onClick={() => { setProblem(''); setStep(step - 1); }}>Back</button> : <span />}
        {step < 4
          ? <button type="button" className="btn btn-primary" onClick={next}>Next</button>
          : <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? 'Creating…' : `Create ${shown}’s profile`}</button>}
      </div>
    </form>
  );
}

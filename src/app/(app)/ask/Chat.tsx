'use client';

import { useRef, useState, useTransition } from 'react';
import { Icon } from '@/components/Icon';
import { askQuestionAction } from './actions';

interface Msg { mine: boolean; text: string; error?: boolean }

/** Gemini often answers with **bold**; show that without allowing any HTML. */
export function Rich({ text }: { text: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*)/g).map((part, i) => (part.startsWith('**') && part.endsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <span key={i}>{part}</span>))}</>;
}

export function Chat({ suggestions, hasKey }: { suggestions: string[]; hasKey: boolean }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [pending, start] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const send = (q: string) => {
    const question = q.trim();
    if (!question || pending) return;
    setMsgs((m) => [...m, { mine: true, text: question }]);
    setDraft('');
    start(async () => {
      const r = await askQuestionAction(question);
      setMsgs((m) => [...m, r.ok ? { mine: false, text: r.text } : { mine: false, text: r.error, error: true }]);
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {msgs.length === 0 && <p className="muted" style={{ margin: 0 }}>Ask about your spending, savings or bills. Gemini only sees totals that Budgie works out, never your transactions.</p>}
      {msgs.map((m, i) => m.mine
        ? <div key={i} className="msg mine">{m.text}</div>
        : <div key={i} className="msg-wrap"><div className={`msg theirs${m.error ? ' warn' : ''}`}><Rich text={m.text} /></div></div>)}
      {pending && <div className="msg-wrap"><div className="msg theirs"><span className="spinner" aria-hidden="true" style={{ display: 'inline-block', verticalAlign: 'middle', marginRight: 8 }} />Thinking…</div></div>}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {suggestions.map((s) => <button key={s} type="button" className="chip-btn" onClick={() => send(s)} disabled={pending}>{s}</button>)}
      </div>
      <form onSubmit={(e) => { e.preventDefault(); send(draft); input.current?.focus(); }} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <label className="field" style={{ flex: 1, minHeight: 48 }}>
          <span className="visually-hidden">Your question</span>
          <input ref={input} value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Ask anything about your budget" autoComplete="off" maxLength={500} />
        </label>
        <button type="submit" className="btn btn-primary icon-btn" aria-label="Send" disabled={pending || !draft.trim()} style={{ width: 48, height: 48 }}><Icon name="send" /></button>
      </form>
      {!hasKey && <p className="err" style={{ margin: 0 }}>Your Gemini key isn’t set up yet, so questions can’t be answered. See the box on the right.</p>}
      <p className="muted" style={{ margin: 0, fontSize: 12 }}>Free-tier limits apply. Conversations aren’t saved.</p>
    </div>
  );
}

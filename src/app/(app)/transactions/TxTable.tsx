'use client';

import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useState } from 'react';
import { CategoryPicker } from '@/components/CategoryPicker';
import { POINTER_KEY } from '@/components/FloatingPanel';
import type { Group } from '@/lib/constants';
import type { TxState } from './actions';

export interface Row {
  id: number;
  date: string;
  description: string;
  raw: string;
  grp: string | null;
  sub: string;
  accountName: string | null;
  amountText: string;
  flag: string | null;
  tags: string[];
  href: string;
  open: boolean;
  /** Shared with / from someone, e.g. { text: 'Sister $25.00', tone: 'good' } */
  chip: { text: string; tone: 'good' | 'new' | 'warn' } | null;
  yourShareText: string | null;
}

type Action = (prev: TxState, fd: FormData) => Promise<TxState>;

export function TxTable({ rows, categories, bulkCategory, bulkDelete, bulkSplit, others }: {
  rows: Row[];
  categories: Record<Group, string[]>;
  bulkCategory: Action;
  bulkDelete: Action;
  bulkSplit: Action;
  others: { id: number; name: string }[];
}) {
  const router = useRouter();
  // remember where you pointed, so the details card opens next to it
  const openRow = (href: string, at?: { x: number; y: number } | HTMLElement | null) => {
    try {
      const p = at instanceof HTMLElement ? (() => { const r = at.getBoundingClientRect(); return { x: r.left + Math.min(r.width, 240), y: r.top + r.height / 2 }; })() : at;
      if (p) sessionStorage.setItem(POINTER_KEY, JSON.stringify(p));
    } catch { /* storage can be blocked; the card then opens in the default place */ }
    router.push(href, { scroll: false });
  };
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [mode, setMode] = useState<null | 'category' | 'delete' | 'split'>(null);
  const [splitMethod, setSplitMethod] = useState<'equal' | 'percent' | 'all'>('equal');
  const [splitValue, setSplitValue] = useState('50');
  const [splitWith, setSplitWith] = useState(others[0]?.id ?? 0);
  const [catState, catAction, catPending] = useActionState<TxState, FormData>(bulkCategory, {});
  const [delState, delAction, delPending] = useActionState<TxState, FormData>(bulkDelete, {});
  const [splitState, splitAction, splitPending] = useActionState<TxState, FormData>(bulkSplit, {});

  useEffect(() => {
    if (catState.ok || delState.ok || splitState.ok) { setSelected(new Set()); setMode(null); }
  }, [catState, delState, splitState]);

  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allOn = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const ids = [...selected].join(',');
  const n = selected.size;

  return (
    <>
      {n > 0 && (
        <div className="bulk" style={{ marginBottom: 16 }} role="region" aria-label="Actions for selected transactions">
          <strong className="num" style={{ marginRight: 8 }}>{n} selected</strong>
          {mode === null && (
            <>
              <button className="btn" type="button" onClick={() => setMode('category')}>Change category</button>
              {others.length > 0 && <button className="btn" type="button" onClick={() => setMode('split')}>Split payment</button>}
              <button className="btn" type="button" onClick={() => setMode('delete')}>Delete</button>
            </>
          )}
          {mode === 'category' && (
            <form action={catAction} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', flex: 1 }}>
              <input type="hidden" name="ids" value={ids} />
              <CategoryPicker categories={categories} compact />
              <button className="btn" type="submit" disabled={catPending}>{catPending ? 'Saving…' : `Apply to ${n}`}</button>
              <button className="btn" type="button" onClick={() => setMode(null)}>Back</button>
            </form>
          )}
          {mode === 'split' && (
            <form action={splitAction} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', flex: 1 }}>
              <input type="hidden" name="ids" value={ids} />
              <input type="hidden" name="method" value={splitMethod} />
              <input type="hidden" name="value" value={splitMethod === 'percent' ? splitValue : ''} />
              {others.length > 1 ? (
                <span className="field field-select" style={{ minHeight: 44 }}><select name="otherId" value={splitWith} onChange={(e) => setSplitWith(Number(e.target.value))} aria-label="Split with">{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select></span>
              ) : <input type="hidden" name="otherId" value={splitWith} />}
              <span className="seg" role="group" aria-label="How to split">
                <button type="button" aria-pressed={splitMethod === 'equal'} onClick={() => setSplitMethod('equal')}>Equally</button>
                <button type="button" aria-pressed={splitMethod === 'percent'} onClick={() => setSplitMethod('percent')}>Percent</button>
                <button type="button" aria-pressed={splitMethod === 'all'} onClick={() => setSplitMethod('all')}>All theirs</button>
              </span>
              {splitMethod === 'percent' && (
                <span className="field money-in" style={{ width: 96 }}><input value={splitValue} onChange={(e) => setSplitValue(e.target.value)} inputMode="decimal" className="num" aria-label="Their percent" /><span className="muted">%</span></span>
              )}
              <button className="btn btn-primary" type="submit" disabled={splitPending}>{splitPending ? 'Splitting…' : `Split ${n} with ${others.find((o) => o.id === splitWith)?.name ?? 'them'}`}</button>
              <button className="btn" type="button" onClick={() => setMode(null)}>Back</button>
              <span className="muted small" style={{ flexBasis: '100%' }}>Each purchase is split on its own{splitMethod === 'equal' ? ' (half each, the extra cent stays with you)' : ''}. Ones already split, income, and entries shared with you are skipped. They see their share right away, marked new.</span>
            </form>
          )}
          {mode === 'delete' && (
            <form action={delAction} style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', flex: 1 }}>
              <input type="hidden" name="ids" value={ids} />
              <span>Delete {n} transaction{n === 1 ? '' : 's'}? This can’t be undone.</span>
              <button className="btn" type="submit" disabled={delPending}>{delPending ? 'Deleting…' : 'Yes, delete'}</button>
              <button className="btn" type="button" onClick={() => setMode(null)}>Keep them</button>
            </form>
          )}
          <button className="btn bulk-clear" type="button" onClick={() => { setSelected(new Set()); setMode(null); }}>Clear</button>
        </div>
      )}
      {(catState.error || delState.error || splitState.error) && <div className="alert alert-error" role="alert" style={{ marginBottom: 12 }}>{catState.error || delState.error || splitState.error}</div>}
      {(catState.ok || delState.ok || splitState.ok) && <div className="alert alert-ok" role="status" style={{ marginBottom: 12 }}>{catState.message || delState.message || splitState.message}</div>}

      <div className="scroll"><div style={{ minWidth: 700 }}>
        <div className="txrow th" style={{ paddingTop: 12, paddingBottom: 12 }}>
          <label className="cb"><input type="checkbox" checked={allOn} onChange={() => setSelected(allOn ? new Set() : new Set(rows.map((r) => r.id)))} aria-label="Select all shown" /></label>
          <span>Date</span><span>Description</span><span>Category</span><span>Account</span><span className="right">Amount</span>
        </div>
        {rows.map((t) => (
          <div key={t.id} className={`txrow list-row tx-row${t.open ? ' open' : ''}`} onDoubleClick={(e) => { if (!(e.target as HTMLElement).closest('input, button, a, label')) openRow(t.href, { x: e.clientX, y: e.clientY }); }}>
            <label className="cb"><input type="checkbox" checked={selected.has(t.id)} onChange={() => toggle(t.id)} aria-label={`Select ${t.description || t.sub || 'transaction'}`} /></label>
            <span className="muted num small">{t.date.slice(5).replace('-', '/')}</span>
            <div style={{ minWidth: 0 }}>
              <button type="button" className="linkish tx-open-target" title="Double-click to see details" onDoubleClick={(e) => { e.stopPropagation(); openRow(t.href, { x: e.clientX, y: e.clientY }); }} onKeyDown={(e) => { if (e.key === 'Enter') openRow(t.href, e.currentTarget); }} style={t.description ? undefined : { fontWeight: 500 }}>{t.description || t.sub || t.grp || 'No description'}</button>
              <button type="button" className="tx-open-btn small" onClick={(e) => openRow(t.href, e.currentTarget)} aria-label={`Details for ${t.description || t.sub || 'transaction'}`}>Details ›</button>
              {t.tags.length > 0 && <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 3 }}>{t.tags.map((g) => <span key={g} className="tag">#{g}</span>)}</div>}
            </div>
            <div style={{ minWidth: 0 }}>
              {t.grp ? (
                <>
                  <div style={{ fontWeight: 500 }}>{t.sub || t.grp}</div>
                  {t.chip ? <span className={`pill ${t.chip.tone === 'good' ? 'pill-good' : t.chip.tone === 'warn' ? 'pill-warn' : 'status-new'}`} style={{ marginTop: 3, fontSize: 12 }}>{t.chip.text}</span>
                    : t.flag ? <span className="pill pill-warn" style={{ marginTop: 3, fontSize: 12 }}>{t.flag}</span> : <div className="muted small">{t.grp}</div>}
                </>
              ) : (
                <span className="pill pill-warn" style={{ fontSize: 12 }}>Needs a category</span>
              )}
            </div>
            <span className="muted small">{t.accountName ?? '–'}</span>
            <span className="num right" style={{ fontWeight: 600 }}>{t.amountText}{t.yourShareText && <span className="muted small" style={{ display: 'block', fontWeight: 400 }}>{t.yourShareText}</span>}</span>
          </div>
        ))}
      </div></div>
    </>
  );
}

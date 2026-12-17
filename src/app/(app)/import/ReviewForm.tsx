'use client';

import { useActionState, useState } from 'react';
import { CategoryPicker } from '@/components/CategoryPicker';
import { SubmitButton } from '@/components/ActionForm';
import { Icon } from '@/components/Icon';
import type { Group } from '@/lib/constants';
import type { ActionState } from '@/lib/action-state';
import { addStatementAction, discardStatementAction } from './actions';

export interface ReviewRow {
  id: number;
  date: string;
  description: string;
  rawDescription: string;
  grp: Group | null;
  sub: string;
  amountText: string;
  note: string;
  splitWithId: number | null;
  /** Card payments start unticked. */
  kind?: string;
}

export function ReviewForm({ statementId, rows, categories, accountName, others }: {
  statementId: number;
  rows: ReviewRow[];
  categories: Record<Group, string[]>;
  accountName: string | null;
  others: { id: number; name: string }[];
}) {
  const [state, action] = useActionState<ActionState, FormData>(addStatementAction, {});
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [off, setOff] = useState<Set<number>>(() => new Set(rows.filter((r) => r.kind === 'payment').map((r) => r.id)));
  const flagged = rows.filter((r) => r.note).length;
  const shown = onlyFlagged ? rows.filter((r) => r.note) : rows;
  const count = rows.length - off.size;
  const cols = others.length ? '40px 64px minmax(0,1.4fr) minmax(0,2.2fr) minmax(0,1.1fr) 100px' : '40px 64px minmax(0,1.5fr) minmax(0,2.2fr) 100px';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <p className="sub num" style={{ margin: 0 }}>{rows.length} rows · {flagged} need a look{accountName ? ` · goes into ${accountName}` : ''}</p>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 14, fontWeight: 500, cursor: 'pointer' }}>
          <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} /> Only rows that need a look
        </label>
      </div>

      <form action={action}>
        <input type="hidden" name="statementId" value={statementId} />
        <input type="hidden" name="rowIds" value={rows.map((r) => r.id).join(',')} />
        <div className="scroll"><div style={{ minWidth: others.length ? 980 : 820 }}>
          <div className="irow th" style={{ gridTemplateColumns: cols, paddingTop: 10, paddingBottom: 10 }}>
            <span>Add</span><span>Date</span><span>Description</span><span>Category</span>{others.length > 0 && <span>Split equally</span>}<span className="right">Amount</span>
          </div>
          {rows.map((r) => {
            const hidden = onlyFlagged && !r.note;
            return (
              <div key={r.id} className="list-row" hidden={hidden} style={r.note ? { background: 'var(--warn-soft)' } : undefined}>
                <div className="irow" style={{ gridTemplateColumns: cols }}>
                  <label className="cb">
                    <input type="checkbox" name={`inc${r.id}`} defaultChecked={r.kind !== 'payment'} onChange={(e) => setOff((s) => { const n = new Set(s); if (e.target.checked) n.delete(r.id); else n.add(r.id); return n; })} aria-label={`Add ${r.description}`} />
                  </label>
                  <span className="muted num small">{r.date.slice(5).replace('-', '/')}</span>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600 }}>{r.description}</div>
                    <div className="muted raw" style={{ maxWidth: 260 }}>{r.rawDescription}</div>
                  </div>
                  <CategoryPicker categories={categories} grp={r.grp} sub={r.sub} allowNone compact grpName={`g${r.id}`} subName={`s${r.id}`} />
                  {others.length > 0 && (
                    <span className="field field-select" style={{ minHeight: 44 }}>
                      <select name={`w${r.id}`} defaultValue={r.splitWithId ?? ''} aria-label={`Split ${r.description}`}>
                        <option value="">Not split</option>
                        {others.map((o) => <option key={o.id} value={o.id}>With {o.name}</option>)}
                      </select>
                    </span>
                  )}
                  <span className="num right" style={{ fontWeight: 600 }}>{r.amountText}</span>
                </div>
                {r.note && <div className="warn small" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 8px 10px 116px', fontWeight: 600 }}><Icon name="warn" size={14} /> {r.note}</div>}
              </div>
            );
          })}
        </div></div>
        {state.error && <div className="alert alert-error" role="alert" style={{ marginTop: 12 }}>{state.error}</div>}
        {state.ok && <div className="alert alert-ok" role="status" style={{ marginTop: 12 }}>{state.message}</div>}
        <div className="list-row" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 14, paddingTop: 14 }}>
          <p className="muted small" style={{ margin: 0, maxWidth: 520 }}>Rows you already have (same date, category, subcategory, amount and description) are skipped automatically.</p>
          <SubmitButton pendingLabel="Adding…">{`Add ${count} ${count === 1 ? 'row' : 'rows'} to transactions`}</SubmitButton>
        </div>
      </form>
      <form action={discardStatementAction}>
        <input type="hidden" name="statementId" value={statementId} />
        <button className="btn btn-sm" type="submit">Discard this statement</button>
      </form>
    </div>
  );
}

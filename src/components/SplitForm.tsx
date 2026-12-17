'use client';

import { useState } from 'react';
import { ActionForm, SubmitButton } from '@/components/ActionForm';
import { computeShare, type SplitMethod } from '@/lib/splits';
import { formatCents } from '@/lib/money';
import { removeSplitAction, saveSplitAction } from '@/app/(app)/shared/actions';

const METHODS: { key: SplitMethod; label: (name: string) => string }[] = [
  { key: 'equal', label: () => 'Equal' },
  { key: 'amount', label: (n) => `Amount for ${n}` },
  { key: 'percent', label: (n) => `Percent for ${n}` },
  { key: 'all', label: (n) => `All for ${n}` },
];

/** Splitting a purchase with another profile, with a live preview of who pays what. */
export function SplitForm({ txId, totalCents, others, existing }: {
  txId: number;
  totalCents: number;
  others: { id: number; name: string }[];
  existing?: { otherId: number; method: SplitMethod; value: string };
}) {
  const [otherId, setOtherId] = useState(existing?.otherId ?? others[0]?.id);
  const [method, setMethod] = useState<SplitMethod>(existing?.method ?? 'equal');
  const [value, setValue] = useState(existing?.value ?? '');
  const name = others.find((o) => o.id === otherId)?.name ?? 'them';

  let theirs = 0;
  let problem = '';
  try { theirs = computeShare(method, value, totalCents); } catch (e) { problem = e instanceof Error ? e.message : ''; }
  const mine = totalCents - theirs;
  const abs = Math.abs(totalCents) || 1;

  const pick = (m: SplitMethod) => {
    setMethod(m);
    setValue(m === 'amount' ? (Math.floor(Math.abs(totalCents) / 2) / 100).toFixed(2) : m === 'percent' ? '50' : '');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <ActionForm action={saveSplitAction} closeOnOk style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <input type="hidden" name="txId" value={txId} />
        <input type="hidden" name="existing" value={existing ? '1' : '0'} />
        <input type="hidden" name="method" value={method} />
        <input type="hidden" name="value" value={value} />
        {others.length > 1 ? (
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="th">With</span>
            <span className="field field-select" style={{ minHeight: 44 }}>
              <select name="otherId" value={otherId} onChange={(e) => setOtherId(Number(e.target.value))} disabled={!!existing}>{others.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
            </span>
          </label>
        ) : <input type="hidden" name="otherId" value={otherId} />}
        <div>
          <span className="th">How</span>
          <div className="seg" role="group" aria-label="How to split" style={{ marginTop: 6, flexWrap: 'wrap' }}>
            {METHODS.map((m) => <button key={m.key} type="button" aria-pressed={method === m.key} onClick={() => pick(m.key)}>{m.label(name)}</button>)}
          </div>
        </div>
        {(method === 'amount' || method === 'percent') && (
          <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <span className="th">{method === 'amount' ? `${name}’s part` : `${name}’s percent`}</span>
            <span className="field field-lg" style={{ maxWidth: 220 }}>
              {method === 'amount' && <span className="muted" style={{ fontSize: 18 }}>$</span>}
              <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" className="num" style={{ fontSize: 20, fontWeight: 600 }} aria-label={`${name}'s ${method === 'amount' ? 'part' : 'percent'}`} />
              {method === 'percent' && <span className="muted" style={{ fontSize: 18 }}>%</span>}
            </span>
          </label>
        )}
        <div style={{ padding: 16, borderRadius: 'var(--radius-sm)', background: 'var(--inset)' }} aria-live="polite">
          {problem ? <p className="err" style={{ margin: 0 }}>{problem}</p> : (
            <>
              <div className="splitbar" aria-hidden="true"><i className="split-me" style={{ flex: Math.max(Math.abs(mine), 0.0001) }} /><i className="split-other" style={{ flex: Math.max(Math.abs(theirs), 0.0001) }} /></div>
              <div className="num" style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10, fontSize: 16 }}>
                <span><i className="key split-me" />You <strong>{formatCents(mine)}</strong></span>
                <span><i className="key split-other" />{name} <strong>{formatCents(theirs)}</strong></span>
              </div>
              <p className="muted small" style={{ margin: '8px 0 0' }}>
                Your budget counts {formatCents(mine)} of {formatCents(totalCents)}. {name} sees {formatCents(theirs)} in their budget right away, marked new.
                {method === 'equal' && Math.abs(totalCents) % 2 === 1 ? ' The extra cent stays with you, since you paid.' : ''}
              </p>
            </>
          )}
        </div>
        <div style={{ display: 'flex', justifyContent: 'flex-end' }}><SubmitButton disabled={!!problem || abs === 0}>Save split</SubmitButton></div>
      </ActionForm>
      {existing && (
        <ActionForm action={removeSplitAction} closeOnOk style={{ borderTop: '1px solid var(--rule)', paddingTop: 14 }}>
          <input type="hidden" name="txId" value={txId} />
          <p className="muted small" style={{ margin: '0 0 8px' }}>Removing the split puts the whole amount back in your budget and removes {name}’s entry.</p>
          <SubmitButton className="btn btn-sm" pendingLabel="Removing…">Remove split</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}

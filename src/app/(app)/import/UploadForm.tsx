'use client';

import { useActionState, useState } from 'react';
import { Icon } from '@/components/Icon';
import { formatCents } from '@/lib/money';
import { MAX_FILES_PER_RUN } from '@/lib/constants';
import { importStatementsAction, type ImportRunState } from './actions';

export function UploadForm({ hasKey }: { hasKey: boolean }) {
  const [state, action, pending] = useActionState<ImportRunState, FormData>(importStatementsAction, {});
  const [names, setNames] = useState<string[]>([]);
  const total = (state.results ?? []).reduce((s, r) => s + (r.ok ? r.costUsd : 0), 0);

  return (
    <form action={action} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <label className="drop" style={{ cursor: 'pointer' }}>
        <span className="drop-ic"><Icon name="import" size={26} /></span>
        <div style={{ fontSize: 18, fontWeight: 600 }}>{names.length ? `${names.length} file${names.length === 1 ? '' : 's'} chosen` : 'Choose statement PDFs'}</div>
        <div className="muted small">Chase, Amex, Capital One and Bank of America · up to {MAX_FILES_PER_RUN} at a time · about $0.10–0.25 each</div>
        {names.length > 0 && <div className="small" style={{ maxWidth: 520 }}>{names.join(' · ')}</div>}
        <input type="file" name="files" accept="application/pdf,.pdf" multiple className="visually-hidden" onChange={(e) => setNames(Array.from(e.target.files ?? []).map((f) => f.name))} />
        <span className="btn" style={{ marginTop: 6 }}>Choose files</span>
      </label>
      {!hasKey && <div className="alert alert-error">Your Anthropic API key isn’t set up yet. Put <code>ANTHROPIC_API_KEY=sk-ant-…</code> in <code>.env.local</code> (or your host’s settings) and restart the app. Nothing is sent until then.</div>}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn btn-primary" type="submit" disabled={pending || names.length === 0}>{pending ? 'Reading with Claude… about 30–90 seconds' : 'Read statements'}</button>
        {pending && <span className="spinner" aria-hidden="true" />}
      </div>
      {state.error && <div className="alert alert-error" role="alert">{state.error}</div>}
      {state.results && (
        <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {state.results.map((r) => r.ok ? (
            <div key={r.fileName} className="alert alert-ok" style={{ flexDirection: 'column', gap: 4 }}>
              <strong>{r.fileName}</strong>
              <span>
                {r.statementId === null ? 'Already imported before, so there is nothing new to review.' : `${r.rows} row${r.rows === 1 ? '' : 's'} ready to review below`}
                {r.payments > 0 ? ` · ${r.payments} payment${r.payments === 1 ? '' : 's'} skipped` : ''}
                {r.duplicates > 0 && r.statementId !== null ? ` · ${r.duplicates} already imported` : ''}
              </span>
            </div>
          ) : (
            <div key={r.fileName} className="alert alert-error"><span><strong>{r.fileName}</strong>: {r.error}</span></div>
          ))}
          {total > 0 && <p className="muted small" style={{ margin: 0 }}>Estimated cost of this run: {formatCents(Math.round(total * 100))}.</p>}
        </div>
      )}
    </form>
  );
}

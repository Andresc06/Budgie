'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { importWorkbookAction, type ImportState } from '@/app/data-actions';

export function ImportForm() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importWorkbookAction, {});
  const r = state.report;
  return (
    <form action={action} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <label className="file-pick">
        <span style={{ fontWeight: 600 }}>Your Budget spreadsheet (.xlsx)</span>
        <input type="file" name="file" accept=".xlsx" required />
        <span className="muted small">In Google Sheets: File › Download › Microsoft Excel (.xlsx). Any year works, and you can import more than one.</span>
      </label>
      <div><button className="btn btn-primary" type="submit" disabled={pending}>{pending ? 'Importing… this can take a few seconds' : 'Import spreadsheet'}</button></div>
      {state.error && <div className="alert alert-error" role="alert">{state.error}</div>}
      {r && (
        <div role="status" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div className="alert alert-ok">Imported {state.fileName}. Nothing was changed in the spreadsheet itself.</div>
          <div className="report">
            <div><b>{r.transactionsAdded}</b>transactions added</div>
            {r.transactionsSkipped > 0 && <div><b>{r.transactionsSkipped}</b>already here, skipped</div>}
            <div><b>{r.categoriesAdded}</b>categories</div>
            <div><b>{r.accountsAdded}</b>accounts</div>
            <div><b>{r.billsAdded}</b>bills</div>
            <div><b>{r.goalsAdded}</b>savings goals</div>
            {r.budgetsAdded > 0 && <div><b>{r.budgetsAdded}</b>planned amounts</div>}
          </div>
          {r.uncategorized > 0 && (
            <div className="alert alert-error">
              {r.uncategorized} {r.uncategorized === 1 ? 'transaction has' : 'transactions have'} no category yet. <Link href="/transactions?uncategorized=1&month=all" style={{ fontWeight: 600 }}>Sort them out →</Link>
            </div>
          )}
          {r.notes.length > 0 && (
            <details>
              <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Things worth a look ({r.notes.length})</summary>
              <ul className="notes-list" style={{ marginTop: 8 }}>{r.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </details>
          )}
          <div><Link className="btn btn-primary" href="/overview">See your overview</Link></div>
        </div>
      )}
    </form>
  );
}

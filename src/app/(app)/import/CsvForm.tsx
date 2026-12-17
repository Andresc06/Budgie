'use client';

import { useActionState, useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/Icon';
import { MAX_FILES_PER_RUN } from '@/lib/constants';
import { detectMapping, mappingFits, parseCsv, type CsvMapping } from '@/lib/import/csv';
import { importCsvAction, type ImportRunState } from './actions';

export interface CsvAccount { id: number; label: string; saved: CsvMapping | null }

const pick = (label: string, name: string, header: string[], optional = false, preset = '') => (
  <label style={{ flex: '1 1 160px', display: 'flex', flexDirection: 'column', gap: 6 }}>
    <span className="th">{label}</span>
    <span className="field field-select" style={{ minHeight: 44 }}>
      <select name={name} defaultValue={preset} required={!optional}>
        <option value="">{optional ? '— none —' : 'Choose…'}</option>
        {header.map((h) => <option key={h} value={h}>{h}</option>)}
      </select>
    </span>
  </label>
);

export function CsvForm({ accounts, aiAvailable }: { accounts: CsvAccount[]; aiAvailable: boolean }) {
  const [state, action, pending] = useActionState<ImportRunState, FormData>(importCsvAction, {});
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? 0);
  const [names, setNames] = useState<string[]>([]);
  const [header, setHeader] = useState<string[] | null>(null);
  const account = accounts.find((a) => a.id === accountId);

  // Read just the header row in the browser, so a file that isn't recognized can ask for its columns before anything is sent.
  const onFiles = async (files: File[]) => {
    setNames(files.map((f) => f.name));
    if (!files[0]) { setHeader(null); return; }
    try { setHeader((parseCsv(await files[0].slice(0, 65536).text())[0] ?? []).map((h) => h.trim())); } catch { setHeader(null); }
  };

  const recognized = header !== null && (detectMapping(header) !== null || (account?.saved ? mappingFits(header, account.saved) : false));
  const needsMapping = header !== null && header.length > 0 && !recognized;
  const guess = header ? { date: header.find((h) => /date/i.test(h)) ?? '', description: header.find((h) => /desc|merchant|payee|name|memo|detail/i.test(h)) ?? '', amount: header.find((h) => /amount/i.test(h)) ?? '' } : null;

  if (accounts.length === 0) {
    return <p className="muted" style={{ margin: 0 }}>Add an account first in <Link href="/settings?tab=accounts">Settings › Accounts</Link>, then you can choose it here.</p>;
  }

  return (
    <form action={action} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
        <label style={{ flex: '2 1 260px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="th">Which account is this file from?</span>
          <span className="field field-select" style={{ minHeight: 44 }}>
            <select name="accountId" value={accountId} onChange={(e) => setAccountId(Number(e.target.value))}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
            </select>
          </span>
        </label>
        <label style={{ flex: '1 1 220px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="th">Charges show as</span>
          <span className="field field-select" style={{ minHeight: 44 }}>
            <select name="chargeSign" defaultValue="auto">
              <option value="auto">Work it out for me</option>
              <option value="positive">Positive numbers</option>
              <option value="negative">Negative numbers</option>
            </select>
          </span>
        </label>
      </div>

      <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: aiAvailable ? 'pointer' : 'default' }}>
        <input type="checkbox" name="useAi" defaultChecked={aiAvailable} disabled={!aiAvailable} style={{ marginTop: 3 }} />
        <span>
          <strong>Clean up names and suggest categories with Gemini</strong>
          <span className="muted small" style={{ display: 'block' }}>
            {aiAvailable
              ? 'It turns “TST*CABO BOBS” into “Cabo Bob’s” and suggests a category only when your rules and past choices don’t know the merchant. It sends only the merchant text of each row, never amounts, dates or account names. On Gemini’s free plan, Google may use what it receives to improve its products. You review everything before it is added.'
              : 'Not set up yet: add GEMINI_API_KEY in your settings to turn this on. Names are still tidied with simple rules.'}
          </span>
        </span>
      </label>

      <label className="drop" style={{ cursor: 'pointer' }}>
        <span className="drop-ic"><Icon name="import" size={26} /></span>
        <div style={{ fontSize: 18, fontWeight: 600 }}>{names.length ? `${names.length} file${names.length === 1 ? '' : 's'} chosen` : 'Choose CSV files'}</div>
        <div className="muted small">The download from your bank’s website · up to {MAX_FILES_PER_RUN} at a time · reading is free</div>
        {names.length > 0 && <div className="small" style={{ maxWidth: 520 }}>{names.join(' · ')}</div>}
        <input type="file" name="files" accept=".csv,text/csv" multiple className="visually-hidden" onChange={(e) => onFiles(Array.from(e.target.files ?? []))} />
        <span className="btn" style={{ marginTop: 6 }}>Choose files</span>
      </label>

      {needsMapping && guess && (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12, background: 'var(--warn-soft)' }}>
          <strong>I don’t know this bank’s columns yet. Tell me which is which (once, I’ll remember it for this account).</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            {pick('Date', 'map_date', header!, false, guess.date)}
            {pick('Description', 'map_description', header!, false, guess.description)}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            {pick('Amount (one column)', 'map_amount', header!, true, guess.amount)}
            {pick('…or Debit', 'map_debit', header!, true)}
            {pick('…and Credit', 'map_credit', header!, true)}
            {pick('Card number', 'map_card', header!, true)}
          </div>
          <span className="muted small">Use either one Amount column, or Debit and Credit together.</span>
        </div>
      )}
      {header !== null && recognized && <p className="muted small" style={{ margin: 0 }}><Icon name="check" size={14} /> Columns recognized.</p>}

      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn btn-primary" type="submit" disabled={pending || names.length === 0}>{pending ? 'Reading…' : 'Read transactions'}</button>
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
                {r.payments > 0 ? ` · ${r.payments} card payment${r.payments === 1 ? '' : 's'} left out (tick to include)` : ''}
                {r.duplicates > 0 && r.statementId !== null ? ` · ${r.duplicates} already imported` : ''}
              </span>
              {r.warnings.map((w) => <span key={w} className="warn" style={{ fontWeight: 600 }}>{w}</span>)}
            </div>
          ) : (
            <div key={r.fileName} className="alert alert-error"><span><strong>{r.fileName}</strong>: {r.error}</span></div>
          ))}
        </div>
      )}
    </form>
  );
}

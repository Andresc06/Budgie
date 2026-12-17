'use client';

import { useState } from 'react';
import { ActionForm, SubmitButton } from '@/components/ActionForm';
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, type AccountType } from '@/lib/constants';
import { archiveAccountAction, saveAccountAction } from './actions';

const BANKS = ['Chase', 'American Express', 'Capital One', 'Bank of America', 'Discover', 'Other bank'];

export interface AccountValues {
  id?: number;
  name: string;
  type: AccountType;
  bank: string;
  last4: string;
  limit: string;
  importPdfs: boolean;
}

export function AccountForm({ account }: { account: AccountValues }) {
  const [type, setType] = useState<AccountType>(account.type);
  const isNew = account.id === undefined;
  const credit = type === 'credit';
  const canPdf = credit || type === 'checking';
  const banks = account.bank && !BANKS.includes(account.bank) ? [account.bank, ...BANKS] : BANKS;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <ActionForm action={saveAccountAction} closeOnOk resetOnOk={isNew} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {!isNew && <input type="hidden" name="id" value={account.id} />}
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="th">Name</span>
          <span className="field field-lg"><input name="name" defaultValue={account.name} placeholder="For example: Discover It" autoComplete="off" required /></span>
        </label>
        <div>
          <span className="th">Type</span>
          <input type="hidden" name="type" value={type} />
          <div className="seg" role="group" aria-label="Account type" style={{ marginTop: 6, flexWrap: 'wrap' }}>
            {ACCOUNT_TYPES.map((t) => <button key={t} type="button" aria-pressed={type === t} onClick={() => setType(t)}>{ACCOUNT_TYPE_LABELS[t]}</button>)}
          </div>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          {type !== 'cash' && (
            <label style={{ flex: '1 1 180px', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="th">Bank</span>
              <span className="field field-select" style={{ minHeight: 44 }}>
                <select name="bank" defaultValue={account.bank || banks[0]}>{banks.map((b) => <option key={b}>{b}</option>)}</select>
              </span>
            </label>
          )}
          {canPdf && (
            <label style={{ flex: '1 1 120px', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="th">Last 4 digits</span>
              <span className="field"><input name="last4" inputMode="numeric" maxLength={4} defaultValue={account.last4} className="num" placeholder="Optional" /></span>
            </label>
          )}
          {credit && (
            <label style={{ flex: '1 1 140px', display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span className="th">Credit limit</span>
              <span className="field"><span className="muted">$</span><input name="limit" inputMode="decimal" defaultValue={account.limit} className="num" placeholder="Optional" /></span>
            </label>
          )}
        </div>
        {canPdf ? (
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 14, cursor: 'pointer' }}>
            <input type="checkbox" name="importPdfs" defaultChecked={account.importPdfs} style={{ marginTop: 1 }} />
            <span>Import statement PDFs into this account<span className="muted small" style={{ display: 'block' }}>Last 4 digits tell apart two cards from the same bank.</span></span>
          </label>
        ) : (
          <p className="muted small" style={{ margin: 0 }}>This account is typed in by hand, so you update its balance yourself.</p>
        )}
        {!isNew && <p className="muted small" style={{ margin: 0 }}>Renaming keeps all past transactions.</p>}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
          <SubmitButton>{isNew ? 'Add account' : 'Save changes'}</SubmitButton>
        </div>
      </ActionForm>
      {!isNew && (
        <ActionForm action={archiveAccountAction} closeOnOk style={{ borderTop: '1px solid var(--rule)', paddingTop: 14 }}>
          <input type="hidden" name="id" value={account.id} />
          <p className="muted small" style={{ margin: '0 0 8px' }}>Archiving hides this account from menus and imports. Its past transactions stay in your reports.</p>
          <SubmitButton className="btn btn-sm" pendingLabel="Archiving…">Archive account</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useActionState, useEffect, useTransition } from 'react';
import { CategoryPicker } from '@/components/CategoryPicker';
import type { Group } from '@/lib/constants';
import type { TxState } from './actions';

type Action = (prev: TxState, fd: FormData) => Promise<TxState>;

export interface EditableTx {
  id?: number;
  date: string;
  amount: string;
  description: string;
  grp: Group | null;
  sub: string;
  accountId: number | null;
  note: string;
  flag?: string | null;
}

/** The form used both to edit a transaction and to add a new one. */
export function TxEditForm({ tx, categories, accounts, action, submitLabel, allowNoCategory = true, lock = 'none', closeHref }: {
  tx: EditableTx;
  categories: Record<Group, string[]>;
  accounts: { id: number; name: string }[];
  action: Action;
  submitLabel: string;
  /** When set, a Close button next to Save leads here (the list without the details panel). */
  closeHref?: string;
  allowNoCategory?: boolean;
  /** 'amount': a split purchase (amount is fixed). 'all': shared with you (amount, date and description are fixed). */
  lock?: 'none' | 'amount' | 'all';
}) {
  const [state, formAction, actionPending] = useActionState<TxState, FormData>(action, {});
  const [transitioning, startTransition] = useTransition();
  const pending = actionPending || transitioning;
  const router = useRouter();
  // The form is submitted by hand instead of through the form's `action`, because React clears every field after an
  // action finishes. That put the category and subcategory back to their first options after a save or an error.
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    startTransition(() => formAction(data));
  };
  // when the form lives in the floating card, a successful save closes it
  useEffect(() => {
    if (state.ok && closeHref) router.push(closeHref, { scroll: false });
  }, [state, closeHref, router]);
  return (
    <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {tx.id !== undefined && <input type="hidden" name="id" value={tx.id} />}
      {tx.flag && (
        <div className="alert alert-error">
          <span style={{ flex: 1 }}>{tx.flag}.</span>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', cursor: 'pointer', whiteSpace: 'nowrap' }}><input type="checkbox" name="dismissFlag" />It’s fine</label>
        </div>
      )}
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="th">Description</span>
        <span className="field"><input name="description" defaultValue={tx.description} readOnly={lock === 'all'} placeholder="Where was it?" autoComplete="off" /></span>
      </label>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
        <label style={{ flex: '1 1 140px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="th">Date</span>
          <span className="field"><input type="date" name="date" defaultValue={tx.date} required readOnly={lock === 'all'} /></span>
        </label>
        <label style={{ flex: '1 1 120px', display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="th">Amount</span>
          <span className="field"><span className="muted">$</span><input name="amount" inputMode="decimal" defaultValue={tx.amount} className="num" placeholder="0.00" required readOnly={lock !== 'none'} /></span>
        </label>
      </div>
      <CategoryPicker categories={categories} grp={tx.grp} sub={tx.sub} allowNone={allowNoCategory} />
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="th">Account</span>
        <span className="field field-select" style={{ minHeight: 44 }}>
          <select name="accountId" defaultValue={tx.accountId ?? ''}>
            <option value="">None</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </span>
      </label>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="th">Note</span>
        <textarea name="note" rows={2} defaultValue={tx.note} placeholder="Add a note" className="textarea" />
      </label>
      {state.error && <div className="alert alert-error" role="alert">{state.error}</div>}
      {state.ok && state.message && tx.id !== undefined && <div className="alert alert-ok" role="status">{state.message}</div>}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button className="btn btn-primary" type="submit" disabled={pending}>{pending ? 'Saving…' : submitLabel}</button>
        {closeHref && <Link className="btn" href={closeHref} scroll={false}>Close</Link>}
      </div>
    </form>
  );
}

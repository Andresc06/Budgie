'use client';

import { ActionForm, SubmitButton } from '@/components/ActionForm';
import { deleteBillAction, saveBillAction } from './actions';

export interface BillValues { id?: number; name: string; dueDay: string; amount: string; cycle: string }

export function BillForm({ bill }: { bill: BillValues }) {
  const isNew = bill.id === undefined;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <ActionForm action={saveBillAction} closeOnOk resetOnOk={isNew} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {!isNew && <input type="hidden" name="id" value={bill.id} />}
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}><span className="th">Name</span><span className="field field-lg"><input name="name" defaultValue={bill.name} placeholder="For example: Rent" autoComplete="off" required /></span></label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <label style={{ flex: '1 1 120px', display: 'flex', flexDirection: 'column', gap: 6 }}><span className="th">Due day of the month</span><span className="field"><input name="dueDay" inputMode="numeric" defaultValue={bill.dueDay} placeholder="1 to 31" className="num" /></span></label>
          <label style={{ flex: '1 1 140px', display: 'flex', flexDirection: 'column', gap: 6 }}><span className="th">Usual amount</span><span className="field"><span className="muted">$</span><input name="amount" inputMode="decimal" defaultValue={bill.amount} placeholder="Optional" className="num" /></span></label>
          <label style={{ flex: '1 1 140px', display: 'flex', flexDirection: 'column', gap: 6 }}><span className="th">How often</span><span className="field field-select" style={{ minHeight: 44 }}><select name="cycle" defaultValue={bill.cycle}><option>Monthly</option><option>Yearly</option></select></span></label>
        </div>
        <p className="muted small" style={{ margin: 0 }}>A bill counts as paid when you have a <strong>Bills</strong> transaction with the same name that month. Renaming keeps past payments.</p>
        <div><SubmitButton>{isNew ? 'Add bill' : 'Save bill'}</SubmitButton></div>
      </ActionForm>
      {!isNew && (
        <ActionForm action={deleteBillAction} closeOnOk style={{ borderTop: '1px solid var(--rule)', paddingTop: 14 }}>
          <input type="hidden" name="id" value={bill.id} />
          <p className="muted small" style={{ margin: '0 0 8px' }}>Removing a bill keeps its past payments.</p>
          <SubmitButton className="btn btn-sm" pendingLabel="Removing…">Remove bill</SubmitButton>
        </ActionForm>
      )}
    </div>
  );
}

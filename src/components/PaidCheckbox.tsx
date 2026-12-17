'use client';

import { setPaidAction } from '@/app/(app)/shared/actions';

/** A tick box that marks a shared item as paid back. It saves the moment it changes. */
export function PaidCheckbox({ id, paid, label }: { id: number; paid: boolean; label: string }) {
  return (
    <form action={setPaidAction} style={{ display: 'inline-flex' }}>
      <input type="hidden" name="id" value={id} />
      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 14, fontWeight: 500, minHeight: 32 }}>
        <input type="checkbox" name="paid" value="1" defaultChecked={paid} onChange={(e) => e.currentTarget.form?.requestSubmit()} />
        {label}
      </label>
    </form>
  );
}

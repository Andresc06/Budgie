'use client';

import { useActionState } from 'react';
import { writeSummaryAction, type SummaryState } from './actions';

export function SummaryButton({ hasSummary }: { hasSummary: boolean }) {
  const [state, action, pending] = useActionState<SummaryState, FormData>((p) => writeSummaryAction(p), {});
  return (
    <form action={action} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div><button className={hasSummary ? 'btn btn-sm' : 'btn btn-primary'} type="submit" disabled={pending}>{pending ? 'Writing…' : hasSummary ? 'Refresh' : 'Write my summary'}</button></div>
      {state.error && <div className="alert alert-error" role="alert">{state.error}</div>}
    </form>
  );
}

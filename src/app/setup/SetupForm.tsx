'use client';

import { useActionState } from 'react';
import type { FormState } from '@/app/login/actions';
import { createFirstProfileAction } from './actions';

export function SetupForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createFirstProfileAction, {});
  return (
    <form action={action} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="th">Your name</span>
        <span className="field field-lg"><input name="name" autoComplete="given-name" autoFocus required /></span>
      </label>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="th">Password (optional)</span>
        <span className="field field-lg"><input type="password" name="password" autoComplete="new-password" minLength={8} /></span>
      </label>
      <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <span className="th">Type it again</span>
        <span className="field field-lg"><input type="password" name="again" autoComplete="new-password" minLength={8} /></span>
      </label>
      <p className="muted small" style={{ margin: 0 }}>Leave both empty to open your budget with one click. You can add a password later in Settings.</p>
      {state.error && <p className="err" role="alert" style={{ margin: 0 }}>{state.error}</p>}
      <button className="btn btn-primary" type="submit" disabled={pending} style={{ justifyContent: 'center', minHeight: 48 }}>
        {pending ? 'Creating…' : 'Create my profile'}
      </button>
    </form>
  );
}

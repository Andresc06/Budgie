'use client';

import { useActionState } from 'react';
import { loginAction, type FormState } from './actions';

export function LoginForm({ profileId, name, hasPassword }: { profileId: number; name: string; hasPassword: boolean }) {
  const [state, action, pending] = useActionState<FormState, FormData>(loginAction, {});
  return (
    <form action={action} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <input type="hidden" name="profileId" value={profileId} />
      {hasPassword && (
        <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="th">Password for {name}</span>
          <span className="field field-lg">
            <input type="password" name="password" autoComplete="current-password" autoFocus required />
          </span>
        </label>
      )}
      {state.error && <p className="err" role="alert" style={{ margin: 0 }}>{state.error}</p>}
      <button className="btn btn-primary" type="submit" disabled={pending} style={{ justifyContent: 'center', minHeight: 48 }}>
        {pending ? 'Opening…' : hasPassword ? 'Log in' : `Open ${name}’s budget`}
      </button>
    </form>
  );
}

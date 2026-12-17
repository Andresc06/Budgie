'use client';

import { useActionState, useEffect, useRef } from 'react';
import { useFormStatus } from 'react-dom';
import type { ActionState } from '@/lib/action-state';
import { closeDialogOf } from './DialogButton';

export function SubmitButton({ children, pendingLabel = 'Saving…', className = 'btn btn-primary', disabled = false }: {
  children: React.ReactNode;
  pendingLabel?: string;
  className?: string;
  disabled?: boolean;
}) {
  const { pending } = useFormStatus();
  return <button type="submit" className={className} disabled={pending || disabled}>{pending ? pendingLabel : children}</button>;
}

/** A form that runs a server action, shows its error or success message, and can reset or close its pop-up afterwards. */
export function ActionForm({ action, children, resetOnOk = false, closeOnOk = false, hideMessage = false, style, className }: {
  action: (prev: ActionState, fd: FormData) => Promise<ActionState>;
  children: React.ReactNode;
  resetOnOk?: boolean;
  closeOnOk?: boolean;
  hideMessage?: boolean;
  style?: React.CSSProperties;
  className?: string;
}) {
  const typed = useRef<[string, string][]>([]);
  // React clears the form after every submission, even a failed one. Remember what was typed so it can be put back on an error.
  const remember = async (prev: ActionState, fd: FormData) => {
    typed.current = [...fd.entries()].filter((e): e is [string, string] => typeof e[1] === 'string');
    return action(prev, fd);
  };
  const [state, formAction] = useActionState<ActionState, FormData>(remember, {});
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!state.error) return;
    const t = setTimeout(() => {
      for (const [name, value] of typed.current) {
        const el = ref.current?.elements.namedItem(name);
        if (el instanceof HTMLInputElement && (el.type === 'password' || el.type === 'checkbox' || el.type === 'radio' || el.type === 'hidden' || el.type === 'file')) continue;
        if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) el.value = value;
      }
    }, 0);
    return () => clearTimeout(t);
  }, [state]);
  useEffect(() => {
    if (!state.ok) return;
    if (resetOnOk) ref.current?.reset();
    if (closeOnOk) closeDialogOf(ref.current);
  }, [state, resetOnOk, closeOnOk]);
  return (
    <form ref={ref} action={formAction} style={style} className={className}>
      {children}
      {state.error && <div className="alert alert-error" role="alert" style={{ marginTop: 10 }}>{state.error}</div>}
      {state.ok && state.message && !closeOnOk && !hideMessage && <div className="alert alert-ok" role="status" style={{ marginTop: 10 }}>{state.message}</div>}
    </form>
  );
}

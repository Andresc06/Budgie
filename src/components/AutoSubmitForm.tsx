'use client';

import Form from 'next/form';
import { useRef } from 'react';

/** A GET form (filters) that applies itself when you change something, so there is no Apply button to press. */
export function AutoSubmitForm({ action, children, style }: { action: string; children: React.ReactNode; style?: React.CSSProperties }) {
  const ref = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const submit = () => ref.current?.requestSubmit();
  return (
    <Form
      ref={ref}
      action={action}
      style={style}
      onChange={(e) => {
        const t = e.target as unknown as HTMLInputElement;
        if (t.type === 'search' || t.type === 'text') return; // handled while typing
        submit();
      }}
      onInput={(e) => {
        const t = e.target as unknown as HTMLInputElement;
        if (t.type !== 'search' && t.type !== 'text') return;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(submit, 350);
      }}
    >
      {children}
    </Form>
  );
}

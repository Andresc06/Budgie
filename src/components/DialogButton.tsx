'use client';

import { useRef } from 'react';
import { Icon } from './Icon';

/** A button that opens a pop-up window (the native <dialog>, so Esc closes it and focus stays inside). */
export function DialogButton({ label, title, kicker, className = 'btn btn-sm', icon, children }: {
  label: string;
  title: string;
  kicker?: string;
  className?: string;
  icon?: 'plus';
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={className} onClick={() => ref.current?.showModal()}>
        {icon && <Icon name={icon} size={18} />}{label}
      </button>
      <dialog ref={ref} className="modal-dialog" aria-label={title} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
        <div className="modal">
          <div className="modal-head">
            <div>
              {kicker && <div className="th">{kicker}</div>}
              <h2 style={{ marginTop: 4, fontSize: 22 }}>{title}</h2>
            </div>
            <button type="button" className="btn icon-btn" aria-label="Close" onClick={() => ref.current?.close()}><Icon name="x" /></button>
          </div>
          {children}
        </div>
      </dialog>
    </>
  );
}

/** Closes the pop-up window that contains the given element. */
export function closeDialogOf(el: Element | null) {
  (el?.closest('dialog') as HTMLDialogElement | null)?.close();
}

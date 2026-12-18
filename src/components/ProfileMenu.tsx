'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Icon } from './Icon';
import { Avatar } from './Avatar';

interface P { id: number; name: string; initial: string; avatar: string; symbol: string }

const Pic = ({ p }: { p: P }) => <Avatar color={p.avatar} symbol={p.symbol} initial={p.initial} />;

export function ProfileMenu({ me, others, logout, switchTo }: {
  me: P;
  others: P[];
  logout: () => Promise<void>;
  switchTo: (formData: FormData) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onClick);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onClick); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div className="who" ref={box}>
      <button type="button" className="who-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Pic p={me} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontWeight: 600 }}>{me.name}</span>
          <span style={{ display: 'block', fontSize: 12, color: 'var(--nav-sub)' }}>Switch or add a profile</span>
        </span>
        <Icon name="chevD" size={18} />
      </button>
      {open && (
        <div className="menu" role="menu">
          <div className="th mlabel">Profiles</div>
          <div className="mi" aria-current="true"><Pic p={me} /><span style={{ flex: 1 }}>{me.name}</span><span className="good" style={{ display: 'inline-flex' }}><Icon name="check" size={16} /></span></div>
          {others.map((o) => (
            <form key={o.id} action={switchTo}>
              <input type="hidden" name="profileId" value={o.id} />
              <button type="submit" className="mi" role="menuitem"><Pic p={o} /><span style={{ flex: 1 }}>Switch to {o.name}</span></button>
            </form>
          ))}
          <Link className="mi" role="menuitem" href="/add-profile" onClick={() => setOpen(false)}><Icon name="plus" size={18} />Add a profile</Link>
          <hr />
          <Link className="mi" role="menuitem" href="/settings?tab=appearance" onClick={() => setOpen(false)}><Icon name="palette" size={18} />Colors and dark mode</Link>
          <form action={logout}>
            <button type="submit" className="mi" role="menuitem"><Icon name="logout" size={18} />Log out</button>
          </form>
        </div>
      )}
    </div>
  );
}

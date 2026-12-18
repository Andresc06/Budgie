'use client';

import { AVATAR_SYMBOLS } from '@/lib/constants';
import { Avatar } from './Avatar';

/** The picker used when creating a profile and in Settings. Radio buttons, so it works without scripts. */
export function AvatarPicker({ name, value, color, onChange }: { name: string; value: string; color: string; onChange?: (symbol: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Picture" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
      {AVATAR_SYMBOLS.map((s) => (
        <label key={s} className="avatar-opt" title={s}>
          <input type="radio" name={name} value={s} defaultChecked={s === value} onChange={() => onChange?.(s)} />
          <Avatar color={color} symbol={s} initial="" size={44} />
          <span className="visually-hidden">{s}</span>
        </label>
      ))}
    </div>
  );
}

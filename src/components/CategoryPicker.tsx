'use client';

import { useState } from 'react';
import { GROUPS, type Group } from '@/lib/constants';

type Cats = Record<Group, string[]>;

/** A category group plus its subcategories. Changing the group offers that group's subcategories. */
export function CategoryPicker({ categories, grp = null, sub = '', allowNone = false, compact = false, grpName = 'grp', subName = 'sub' }: {
  categories: Cats;
  grp?: Group | null;
  sub?: string;
  allowNone?: boolean;
  compact?: boolean;
  grpName?: string;
  subName?: string;
}) {
  const [g, setG] = useState<Group | ''>(grp ?? (allowNone ? '' : GROUPS[1]));
  const [s, setS] = useState(sub);
  const subs = g ? categories[g] : [];

  const onGroup = (next: Group | '') => {
    setG(next);
    setS(next ? categories[next][0] ?? '' : '');
  };

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, flex: 1 }}>
      <label style={{ flex: '1 1 130px', display: 'flex', flexDirection: 'column', gap: compact ? 0 : 6 }}>
        {!compact && <span className="th">Category</span>}
        <span className="field field-select" style={{ minHeight: 44 }}>
          <select name={grpName} value={g} onChange={(e) => onGroup(e.target.value as Group | '')} aria-label="Category">
            {allowNone && <option value="">Not categorized</option>}
            {GROUPS.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
        </span>
      </label>
      {g && subs.length > 0 ? (
        <label style={{ flex: '1 1 150px', display: 'flex', flexDirection: 'column', gap: compact ? 0 : 6 }}>
          {!compact && <span className="th">Subcategory</span>}
          <span className="field field-select" style={{ minHeight: 44 }}>
            <select name={subName} value={subs.includes(s) ? s : ''} onChange={(e) => setS(e.target.value)} aria-label="Subcategory">
              {!subs.includes(s) && <option value="" disabled>{s ? `${s} (not in your list)` : 'Choose…'}</option>}
              {subs.map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </span>
        </label>
      ) : (
        <input type="hidden" name={subName} value="" />
      )}
    </div>
  );
}

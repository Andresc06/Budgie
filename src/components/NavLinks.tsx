'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon, type IconName } from './Icon';

export interface NavItem {
  key: IconName;
  label: string;
  href?: string;
  badge?: number;
  badgeLabel?: string;
}

export function NavLinks({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <div className="nav-list">
      {items.map((it) => {
        if (!it.href) {
          return (
            <span key={it.label} className="nav-link soon" aria-disabled="true">
              <Icon name={it.key} />
              <span style={{ flex: 1 }}>{it.label}</span>
              <span className="soon-tag">Soon</span>
            </span>
          );
        }
        const active = path === it.href || path.startsWith(it.href + '/');
        return (
          <Link key={it.label} href={it.href} className="nav-link" aria-current={active ? 'page' : undefined}>
            <Icon name={it.key} />
            <span style={{ flex: 1 }}>{it.label}</span>
            {it.badge ? <span className="badge" aria-label={it.badgeLabel}>{it.badge}</span> : null}
          </Link>
        );
      })}
    </div>
  );
}

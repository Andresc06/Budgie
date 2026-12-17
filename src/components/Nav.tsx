import Link from 'next/link';
import type { Profile } from '@/lib/db/repo/profiles';
import { logoutAction, switchProfileAction } from '@/app/login/actions';
import { Icon } from './Icon';
import { Logo } from './Logo';
import { NavLinks, type NavItem } from './NavLinks';
import { ProfileMenu } from './ProfileMenu';

export function Nav({ me, others, needCategory, waiting, newShared }: { me: Profile; others: Profile[]; needCategory: number; waiting: number; newShared: number }) {
  const items: NavItem[] = [
    { key: 'overview', label: 'Overview', href: '/overview' },
    { key: 'transactions', label: 'Transactions', href: '/transactions', badge: needCategory, badgeLabel: `${needCategory} transactions need a category` },
    { key: 'import', label: 'Import', href: '/import', badge: waiting, badgeLabel: `${waiting} statements to review` },
    { key: 'shared', label: 'Shared', href: '/shared', badge: newShared, badgeLabel: `${newShared} new shared items` },
    { key: 'savings', label: 'Savings & Net worth', href: '/savings' },
    { key: 'bills', label: 'Bills & Subscriptions', href: '/bills' },
    { key: 'ask', label: 'Ask', href: '/ask' },
    { key: 'settings', label: 'Settings', href: '/settings' },
  ];
  return (
    <nav className="nav" aria-label="Main">
      <Link className="brand" href="/overview">
        <Logo />
        <span className="brand-name">Budgie</span>
      </Link>
      <ProfileMenu me={me} others={others} logout={logoutAction} switchTo={switchProfileAction} />
      <NavLinks items={items} />
      <div className="nav-note">
        <Icon name="lock" size={18} />
        <span>Your budget is private to you.{others.length ? ` ${others.map((o) => o.name).join(', ')} only sees what you share.` : ''}</span>
      </div>
    </nav>
  );
}

import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db/client';
import { listProfiles } from '@/lib/db/repo/profiles';
import { getCurrentProfile } from '@/lib/auth/guard';
import { Icon } from '@/components/Icon';
import { Logo } from '@/components/Logo';
import { Avatar } from '@/components/Avatar';
import { LoginForm } from './LoginForm';
import { isDemo } from '@/lib/demo-mode';
import { ensureDemo } from '@/lib/demo';
import { todayIso } from '@/lib/dates';
import { startDemoAction } from './actions';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Log in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ p?: string }> }) {
  if (isDemo()) await ensureDemo(getDb(), todayIso());
  const profiles = await listProfiles(getDb());
  if (profiles.length === 0) redirect('/setup');
  if (await getCurrentProfile()) redirect('/overview');

  const { p } = await searchParams;
  const selected = profiles.find((x) => String(x.id) === p) ?? (profiles.length === 1 ? profiles[0] : null);

  return (
    <main className="login-page" data-palette={selected?.palette ?? 'budgie'} data-mode={selected && selected.mode !== 'auto' ? selected.mode : undefined}>
      <div className="login-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'center' }}>
          <Logo />
          <span className="brand-name" style={{ color: 'var(--ink)' }}>Budgie</span>
        </div>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: 28 }}>
          {isDemo() && (
            <form action={startDemoAction} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <p className="muted small" style={{ margin: 0, textAlign: 'center' }}>This is a public demo with made-up data. Nothing here is real, and nothing you do is kept.</p>
              <button className="btn btn-primary" type="submit" style={{ justifyContent: 'center', minHeight: 48 }}>Try the demo</button>
            </form>
          )}
          <h1 style={{ fontSize: 26, textAlign: 'center' }}>Who’s using Budgie?</h1>
          <div className="tiles">
            {profiles.map((pr) => (
              <Link key={pr.id} href={`/login?p=${pr.id}`} className="tile" aria-current={selected?.id === pr.id ? 'true' : undefined} replace>
                <Avatar color={pr.avatar} symbol={pr.symbol} initial={pr.initial} size={44} />
                {pr.name}
              </Link>
            ))}
          </div>
          {selected ? (
            <LoginForm profileId={selected.id} name={selected.name} hasPassword={selected.hasPassword} />
          ) : (
            <p className="muted small" style={{ margin: 0, textAlign: 'center' }}>Choose your profile to continue.</p>
          )}
        </div>
        <p className="muted small" style={{ margin: 0, display: 'flex', gap: 6, justifyContent: 'center', alignItems: 'center' }}>
          <Icon name="lock" size={14} /> Each budget is private to its owner
        </p>
      </div>
    </main>
  );
}

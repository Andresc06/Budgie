import { redirect } from 'next/navigation';
import { getDb } from '@/lib/db/client';
import { listProfiles } from '@/lib/db/repo/profiles';
import { Logo } from '@/components/Logo';
import { SetupForm } from './SetupForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Welcome' };

export default async function SetupPage() {
  if ((await listProfiles(getDb())).length > 0) redirect('/login');
  return (
    <main className="login-page">
      <div className="login-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, justifyContent: 'center' }}>
          <Logo />
          <span className="brand-name" style={{ color: 'var(--ink)' }}>Budgie</span>
        </div>
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: 28 }}>
          <div>
            <h1 style={{ fontSize: 26 }}>Welcome</h1>
            <p className="sub">Let’s create your profile. Everything you add is private to your profile.</p>
          </div>
          <SetupForm />
        </div>
      </div>
    </main>
  );
}

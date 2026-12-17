import Link from 'next/link';
import { Logo } from '@/components/Logo';

export const metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <main style={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
        <Logo size={56} />
        <h1 style={{ fontSize: 28 }}>This page flew off</h1>
        <p className="muted">The address may be wrong, or the page was moved.</p>
        <Link className="btn btn-primary" href="/">Back to Budgie</Link>
      </div>
    </main>
  );
}

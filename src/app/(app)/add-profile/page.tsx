import Link from 'next/link';
import { requireProfile } from '@/lib/auth/guard';
import { Wizard } from './Wizard';

export const metadata = { title: 'Add a profile' };

export default async function AddProfilePage() {
  const me = await requireProfile();
  return (
    <>
      <header className="head">
        <div>
          <h1>Add a profile</h1>
          <p className="sub">For someone you share bills with. They get their own budget and password.</p>
        </div>
        <Link className="btn" href="/settings?tab=profiles">Cancel</Link>
      </header>
      <Wizard myName={me.name} />
    </>
  );
}

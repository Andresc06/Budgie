import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { listProfiles } from '@/lib/db/repo/profiles';
import { countUncategorized } from '@/lib/db/repo/transactions';
import { listStatements } from '@/lib/db/repo/statements';
import { countNewSplits } from '@/lib/db/repo/splits';
import { Nav } from '@/components/Nav';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireProfile();
  const db = getDb();
  const [profiles, needCategory, review, newShared] = await Promise.all([
    listProfiles(db), countUncategorized(db, me.id), listStatements(db, me.id, { status: 'review' }), countNewSplits(db, me.id),
  ]);
  const others = profiles.filter((p) => p.id !== me.id);
  return (
    <div className="app">
      <Nav me={me} others={others} needCategory={needCategory} waiting={review.length} newShared={newShared} />
      <main className="main">
        <div className="wrap">{children}</div>
      </main>
    </div>
  );
}

import { existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Link from 'next/link';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { monthKey, todayIso } from '@/lib/dates';
import { isMonth } from '@/lib/month';
import { AccountsTab, AppearanceTab, BudgetTab, CategoriesTab, DataTab, ProfilesTab, RulesTab } from './tabs';

export const metadata = { title: 'Settings' };

const TABS = [
  ['categories', 'Categories'],
  ['accounts', 'Accounts'],
  ['rules', 'Rules'],
  ['budget', 'Budget amounts'],
  ['appearance', 'Appearance'],
  ['profiles', 'Profiles'],
  ['data', 'Data & keys'],
] as const;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string; bm?: string; created?: string }> }) {
  const me = await requireProfile();
  const sp = await searchParams;
  const tab = TABS.find(([k]) => k === sp.tab)?.[0] ?? 'categories';
  const current = monthKey(todayIso());
  const month = isMonth(sp.bm) ? sp.bm : current;

  let backups: string[] = [];
  let dbPath = '';
  let hosted = false;
  if (tab === 'data') {
    const db = getDb();
    dbPath = db.name;
    hosted = !db.isLocalFile;
    const dir = join(dirname(dbPath), 'backups');
    if (!hosted && existsSync(dir)) backups = readdirSync(dir).filter((f) => f.endsWith('.db')).sort().reverse();
  }

  return (
    <>
      <header>
        <h1>Settings</h1>
        <p className="sub">{me.name}’s settings. Changes here only affect your own profile.</p>
      </header>
      <div className="seg" role="tablist" aria-label="Settings sections" style={{ alignSelf: 'flex-start', flexWrap: 'wrap' }}>
        {TABS.map(([k, l]) => (
          <Link key={k} href={`/settings?tab=${k}`} role="tab" aria-selected={tab === k}>{l}</Link>
        ))}
      </div>
      {sp.created && <div className="alert alert-ok" role="status">{sp.created}’s profile is ready. They can pick it on the login screen and log in with the password you just set.</div>}
      {tab === 'categories' && <CategoriesTab me={me} />}
      {tab === 'accounts' && <AccountsTab me={me} />}
      {tab === 'rules' && <RulesTab me={me} />}
      {tab === 'budget' && <BudgetTab me={me} month={month} current={current} />}
      {tab === 'appearance' && <AppearanceTab me={me} />}
      {tab === 'profiles' && <ProfilesTab me={me} />}
      {tab === 'data' && <DataTab dbPath={dbPath} backups={backups} hosted={hosted} />}
    </>
  );
}

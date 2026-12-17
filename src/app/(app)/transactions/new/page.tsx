import Link from 'next/link';
import { getDb } from '@/lib/db/client';
import { requireProfile } from '@/lib/auth/guard';
import { todayIso } from '@/lib/dates';
import { listCategories } from '@/lib/db/repo/setup';
import { listAccounts } from '@/lib/db/repo/accounts';
import { TxEditForm } from '../TxEditForm';
import { createTransactionAction } from '../actions';

export const metadata = { title: 'Add transaction' };

export default async function NewTransactionPage() {
  const me = await requireProfile();
  const db = getDb();
  return (
    <>
      <header className="head">
        <div>
          <h1>Add a transaction</h1>
          <p className="sub">For a refund, type the amount with a minus sign, like −18.99.</p>
        </div>
        <Link className="btn" href="/transactions">Cancel</Link>
      </header>
      <section className="card" style={{ maxWidth: 640 }}>
        <TxEditForm
          tx={{ date: todayIso(), amount: '', description: '', grp: 'Expenses', sub: (await listCategories(db, me.id)).Expenses[0] ?? '', accountId: null, note: '' }}
          categories={await listCategories(db, me.id)}
          accounts={await listAccounts(db, me.id)}
          action={createTransactionAction}
          submitLabel="Add transaction"
        />
      </section>
    </>
  );
}

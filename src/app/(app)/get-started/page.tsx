import Link from 'next/link';
import { requireProfile } from '@/lib/auth/guard';
import { ImportForm } from '@/components/ImportForm';
import { startWithDefaultCategoriesAction } from '@/app/data-actions';

export const metadata = { title: 'Get started' };

export default async function GetStarted() {
  const me = await requireProfile();
  return (
    <>
      <header>
        <h1>Welcome, {me.name}</h1>
        <p className="sub">How would you like to start? You can always change this later.</p>
      </header>
      <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }} aria-labelledby="gs-import">
        <div>
          <h2 id="gs-import">Bring in my Budget spreadsheet</h2>
          <p className="sub">Reads your categories, accounts, bills, savings goals and every transaction. It is saved only to your own budget.</p>
        </div>
        <ImportForm />
      </section>
      <div className="row">
        <section className="card" style={{ flex: '1 1 320px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <h2>Start with common categories</h2>
            <p className="sub">Groceries, Rent, Paycheck and so on. Rename or add your own any time.</p>
          </div>
          <form action={startWithDefaultCategoriesAction}><button className="btn" type="submit">Use common categories</button></form>
        </section>
        <section className="card" style={{ flex: '1 1 320px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <h2>I’ll set it up myself</h2>
            <p className="sub">Start empty and add your own categories and accounts in Settings.</p>
          </div>
          <div><Link className="btn" href="/overview">Skip for now</Link></div>
        </section>
      </div>
    </>
  );
}

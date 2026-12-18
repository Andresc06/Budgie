import type { Db } from '@/lib/db/client';
import { DEMO_PROFILE } from '@/lib/demo-mode';
import { addMonths, daysInMonth, monthKey } from '@/lib/dates';
import { createProfile } from '@/lib/db/repo/profiles';
import { addCategory, seedDefaultCategories } from '@/lib/db/repo/setup';
import { createAccount } from '@/lib/db/repo/accounts';
import { createTransaction } from '@/lib/db/repo/transactions';
import { createSplit } from '@/lib/db/repo/splits';
import { createBill } from '@/lib/db/repo/bills';
import { createGoal } from '@/lib/db/repo/goals';
import { setBudget } from '@/lib/db/repo/budgets';
import { setBalance } from '@/lib/db/repo/balances';
import { setSavingsTarget } from '@/lib/db/repo/profiles';

// A tiny seeded random generator, so the demo looks the same every time it starts.
function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MERCHANTS: Record<string, string[]> = {
  Groceries: ['Fresh Market', 'Green Basket', 'Corner Grocer'],
  'Eating Out': ['Taco Corner', 'Noodle House', 'Blue Door Cafe', 'Pizza Place'],
  Gas: ['Quick Fuel', 'Mile Gas'],
  Shopping: ['Home Goods Co', 'Book Barn', 'Gadget Hub'],
  Entertainment: ['Cinema 9', 'Arcade Night'],
  Health: ['City Pharmacy'],
};

const iso = (month: string, day: number) => `${month}-${String(day).padStart(2, '0')}`;

/** Fills an empty database with two made-up profiles and about six months of believable budget data. */
export async function seedDemo(db: Db, today: string): Promise<void> {
  const rand = rng(2026);
  const between = (lo: number, hi: number) => Math.round(lo + rand() * (hi - lo));
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];

  const me = await createProfile(db, { name: DEMO_PROFILE, password: '', palette: 'budgie', symbol: 'bird', avatar: '#FFD84A' });
  const sam = await createProfile(db, { name: 'Sam', password: '', palette: 'plum', symbol: 'fox', avatar: '#FF9E7D' });
  for (const p of [me, sam]) await seedDefaultCategories(db, p.id);
  await addCategory(db, me.id, 'Income', 'Paycheck');
  await addCategory(db, me.id, 'Income', 'Side project');
  await addCategory(db, me.id, 'Savings', 'Vacation');
  await setSavingsTarget(db, me.id, 20);

  const card = await createAccount(db, me.id, { name: 'Everyday Card', type: 'credit', bank: 'Demo Bank', last4: '4242', creditLimitCents: 500000 });
  const checking = await createAccount(db, me.id, { name: 'Main Checking', type: 'checking', bank: 'Demo Bank' });
  const savings = await createAccount(db, me.id, { name: 'Rainy Day Savings', type: 'savings', bank: 'Demo Bank' });

  const current = monthKey(today);
  const day = Number(today.slice(8));
  const plans: Record<string, number> = { Groceries: 45000, 'Eating Out': 30000, Gas: 14000, Entertainment: 12000, Health: 8000 };
  const bills: [string, number, number][] = [['Rent', 1, 120000], ['Electricity', 12, 7800], ['Internet', 15, 6000], ['Mobile', 18, 4500], ['Subscriptions', 21, 1599]];

  const add = (date: string, grp: 'Income' | 'Expenses' | 'Bills' | 'Savings', sub: string, amountCents: number, description: string, accountId: number) =>
    createTransaction(db, me.id, { date, grp, sub, amountCents, description, accountId, source: 'demo' });
  const shared: number[] = [];

  for (let back = 5; back >= 0; back--) {
    const month = addMonths(current, -back);
    const last = month === current ? day : daysInMonth(month);
    const ok = (d: number) => d <= last;
    for (const [sub, planned] of Object.entries(plans)) await setBudget(db, me.id, month, 'Expenses', sub, planned);
    for (const [sub, , amount] of bills) await setBudget(db, me.id, month, 'Bills', sub, amount);

    if (ok(1)) await add(iso(month, 1), 'Income', 'Paycheck', 260000, 'Paycheck', checking.id);
    if (ok(15)) await add(iso(month, 15), 'Income', 'Paycheck', 260000, 'Paycheck', checking.id);
    if (back % 2 === 0 && ok(20)) await add(iso(month, 20), 'Income', 'Side project', between(15000, 40000), 'Freelance invoice', checking.id);
    for (const [sub, due, amount] of bills) if (ok(due)) await add(iso(month, due), 'Bills', sub, sub === 'Electricity' ? amount + between(-1500, 3000) : amount, sub === 'Subscriptions' ? 'StreamBox' : sub, card.id);
    if (ok(21)) await add(iso(month, 21), 'Bills', 'Subscriptions', 1099, 'Tune Stream', card.id); // a second small subscription
    if (ok(5)) await add(iso(month, 5), 'Savings', 'Emergency fund', 30000, 'Transfer to savings', checking.id);
    if (ok(6)) await add(iso(month, 6), 'Savings', 'Vacation', 15000, 'Vacation fund', checking.id);

    // normal spending, spread over the month
    const heavyEatingOut = month === current ? 1.9 : 1; // this month eating out runs hot, so the heads-up has something to say
    const spikeShopping = month === current;
    for (let d = 1; d <= last; d++) {
      if (rand() < 0.2) await add(iso(month, d), 'Expenses', 'Groceries', between(2200, 9500), pick(MERCHANTS.Groceries), card.id);
      if (rand() < 0.22 * heavyEatingOut) {
        const tx = await add(iso(month, d), 'Expenses', 'Eating Out', between(1400, 6800), pick(MERCHANTS['Eating Out']), card.id);
        if (month === current && shared.length < 2 && tx.amountCents > 4000) shared.push(tx.id);
      }
      if (rand() < 0.1) await add(iso(month, d), 'Expenses', 'Gas', between(3200, 5600), pick(MERCHANTS.Gas), card.id);
      if (rand() < 0.07) await add(iso(month, d), 'Expenses', 'Shopping', between(1500, 7000), pick(MERCHANTS.Shopping), card.id);
      if (rand() < 0.05) await add(iso(month, d), 'Expenses', 'Entertainment', between(1200, 4500), pick(MERCHANTS.Entertainment), card.id);
      if (rand() < 0.03) await add(iso(month, d), 'Expenses', 'Health', between(1800, 6500), pick(MERCHANTS.Health), card.id);
    }
    if (spikeShopping && ok(9)) await add(iso(month, 9), 'Expenses', 'Shopping', 64900, 'Gadget Hub', card.id); // one big purchase
  }

  for (const id of shared) await createSplit(db, me.id, id, { otherId: sam.id, method: 'equal' });

  await createBill(db, me.id, { name: 'Rent', dueDay: 1, amountCents: 120000 });
  await createBill(db, me.id, { name: 'Electricity', dueDay: 12, amountCents: 7800 });
  await createBill(db, me.id, { name: 'Internet', dueDay: 15, amountCents: 6000 });
  await createBill(db, me.id, { name: 'Mobile', dueDay: 18, amountCents: 4500 });
  await createGoal(db, me.id, { name: 'Emergency fund', targetCents: 600000, startingCents: 120000, monthlyCents: 30000 });
  await createGoal(db, me.id, { name: 'Vacation', targetCents: 250000, monthlyCents: 15000 });

  await setBalance(db, me.id, checking.id, today, 438000);
  await setBalance(db, me.id, savings.id, today, 1850000);
  await setBalance(db, me.id, card.id, today, 96000);
}

let ready: Promise<void> | null = null;
/** Seeds the demo data the first time it is needed (and only once). */
export function ensureDemo(db: Db, today: string): Promise<void> {
  ready ??= (async () => {
    const n = (await db.prepare('SELECT COUNT(*) AS n FROM profiles').get() as { n: number }).n;
    if (n === 0) await seedDemo(db, today);
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

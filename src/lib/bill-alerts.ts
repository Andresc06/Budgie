import { formatCents } from '@/lib/money';
import { subscriptionKey } from '@/lib/subscriptions';
import type { BillMonthItem, DetectedSubscription } from '@/lib/db/repo/bills';

export interface BillAlert {
  id: string;
  /** Identifies this exact situation (the id plus the new price / due date / last charge), for dismissing it. */
  key: string;
  kind: 'price-up' | 'not-seen' | 'stale';
  title: string;
  text: string;
  billId?: number;
  subKey?: string;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const short = (iso: string) => `${MON[Number(iso.slice(5, 7)) - 1]} ${Number(iso.slice(8, 10))}`;
const dayNumber = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86400000;

/** The things on the Bills page that deserve a look: higher prices, bills that haven't shown up, subscriptions that stopped. */
export function buildAlerts(o: { month: string; today: string; items: BillMonthItem[]; subs: DetectedSubscription[] }): BillAlert[] {
  const out: BillAlert[] = [];
  for (const it of o.items) {
    if (!it.priceUp) continue;
    const yearly = (it.priceUp.toCents - it.priceUp.fromCents) * (it.bill.cycle === 'Yearly' ? 1 : 12);
    out.push({ id: `bill-${it.bill.id}-price`, key: `bill-${it.bill.id}-price:${it.priceUp.toCents}`, kind: 'price-up', title: `${it.bill.name} went up`, billId: it.bill.id,
      text: `from ${formatCents(it.priceUp.fromCents)} to ${formatCents(it.priceUp.toCents)} (+${formatCents(yearly)} a year).` });
  }
  for (const s of o.subs) {
    const covered = o.items.some((it) => it.priceUp && (it.bill.name === s.sub || subscriptionKey(it.bill.name) === s.key));
    if (s.priceChange && s.active && !covered) {
      out.push({ id: `sub-${s.key}-price`, key: `sub-${s.key}-price:${s.priceChange.toCents}`, kind: 'price-up', title: `${s.name} went up`, subKey: s.key,
        text: `from ${formatCents(s.priceChange.fromCents)} to ${formatCents(s.priceChange.toCents)} (+${formatCents((s.priceChange.toCents - s.priceChange.fromCents) * (s.every === 'month' ? 12 : 1))} a year).` });
    }
  }
  if (o.month === o.today.slice(0, 7)) {
    for (const it of o.items) {
      if (it.status === 'late' && it.dueDate) out.push({ id: `bill-${it.bill.id}-late`, key: `bill-${it.bill.id}-late:${it.dueDate}`, kind: 'not-seen', title: it.bill.name, billId: it.bill.id, text: `was due ${short(it.dueDate)} and has not shown up yet.` });
    }
  }
  for (const s of o.subs) {
    if (!s.active && !s.inBills && dayNumber(o.today) - dayNumber(s.lastDate) <= 200) {
      out.push({ id: `sub-${s.key}-stale`, key: `sub-${s.key}-stale:${s.lastDate}`, kind: 'stale', title: s.name, subKey: s.key, text: `has not charged you since ${short(s.lastDate)}. Cancelled, or paid from another card?` });
    }
  }
  return out;
}

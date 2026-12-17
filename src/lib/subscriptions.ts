export interface SubTx {
  date: string;
  description: string;
  /** The Bills subcategory, if it has one. */
  sub: string;
  amountCents: number;
}

export interface DetectedSub {
  key: string;
  name: string;
  sub: string;
  every: 'month' | 'year';
  amountCents: number;
  lastDate: string;
  count: number;
  perYearCents: number;
  /** Still being charged on schedule. */
  active: boolean;
  /** The latest charge is different from the one before it. */
  priceChange: { fromCents: number; toCents: number } | null;
}

/** "SPOTIFY  USA #8123" and "Spotify USA" are the same merchant. */
export const subscriptionKey = (description: string): string =>
  description.toLowerCase().replace(/[0-9]/g, ' ').replace(/[^a-z\s]/g, ' ').replace(/\s+/g, ' ').trim();

const dayNumber = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86400000;
const median = (n: number[]) => { const s = [...n].sort((a, b) => a - b); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * Finds charges that repeat on a schedule: about once a month (at least 3 charges) or once a year (at least 2),
 * for roughly the same amount. Shopping with changing amounts and one-offs are ignored.
 */
export function detectSubscriptions(txs: SubTx[], today: string): DetectedSub[] {
  const groups = new Map<string, SubTx[]>();
  for (const t of txs) {
    if (t.amountCents <= 0) continue;
    const key = subscriptionKey(t.description);
    if (key.length < 2) continue;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(t);
  }

  const found: DetectedSub[] = [];
  for (const [key, all] of groups) {
    const sorted = [...all].sort((a, b) => a.date.localeCompare(b.date));
    // a second charge within 10 days is a duplicate or a retry, not another period
    const list: SubTx[] = [];
    for (const t of sorted) if (!list.length || dayNumber(t.date) - dayNumber(list[list.length - 1].date) > 10) list.push(t);
    if (list.length < 2) continue;

    const gaps = list.slice(1).map((t, i) => dayNumber(t.date) - dayNumber(list[i].date));
    const mid = median(gaps);
    const share = (lo: number, hi: number) => gaps.filter((g) => g >= lo && g <= hi).length / gaps.length;
    let every: 'month' | 'year' | null = null;
    if (list.length >= 3 && mid >= 26 && mid <= 35 && share(24, 38) >= 0.7) every = 'month';
    else if (mid >= 350 && mid <= 380 && share(335, 395) === 1) every = 'year';
    if (!every) continue;

    const typical = median(list.map((t) => t.amountCents));
    if (list.filter((t) => Math.abs(t.amountCents - typical) <= typical * 0.15).length / list.length < 0.7) continue;

    const last = list[list.length - 1];
    const before = list[list.length - 2];
    const names = new Map<string, number>();
    for (const t of list) names.set(t.description.trim(), (names.get(t.description.trim()) ?? 0) + 1);
    const name = [...names.entries()].sort((a, b) => b[1] - a[1])[0][0];
    const sub = [...list].reverse().find((t) => t.sub)?.sub ?? '';
    const daysSince = dayNumber(today) - dayNumber(last.date);
    found.push({
      key, name, sub, every, amountCents: last.amountCents, lastDate: last.date, count: list.length,
      perYearCents: every === 'month' ? last.amountCents * 12 : last.amountCents,
      active: daysSince <= (every === 'month' ? 45 : 400),
      priceChange: before.amountCents !== last.amountCents ? { fromCents: before.amountCents, toCents: last.amountCents } : null,
    });
  }
  return found.sort((a, b) => b.perYearCents - a.perYearCents || a.name.localeCompare(b.name));
}

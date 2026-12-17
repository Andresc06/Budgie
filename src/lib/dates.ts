/** Days are ISO strings ("2026-09-04"), months are "2026-09". No time zones involved. */

const pad = (n: number) => String(n).padStart(2, '0');

/** Excel dates arrive as UTC-midnight Date objects, so read the UTC parts. */
export function isoFromUtc(d: Date): string {
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function monthKey(iso: string): string {
  return iso.slice(0, 7);
}

export function addMonths(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`;
}

/** [first day of the month, first day of the next month), for range queries. */
export function monthBounds(month: string): [string, string] {
  return [`${month}-01`, `${addMonths(month, 1)}-01`];
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && isoFromUtc(d) === s;
}

/**
 * Today's date as an ISO day. It uses the time zone named in BUDGIE_TIMEZONE (for example America/Chicago), because a hosted
 * server runs on UTC and would otherwise call it tomorrow every evening. Without the setting, the server's own time zone is used.
 */
export function todayIso(now = new Date(), timeZone = process.env.BUDGIE_TIMEZONE): string {
  if (timeZone) {
    try {
      // the 'en-CA' format is YYYY-MM-DD
      return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
    } catch { /* an unknown time zone name: fall back to the server's */ }
  }
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

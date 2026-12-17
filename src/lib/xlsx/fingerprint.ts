import { createHash } from 'node:crypto';

export interface FingerprintRow {
  date: string;
  grp: string | null;
  sub: string;
  amountCents: number;
  description: string;
  account: string | null;
}

/**
 * A stable ID for each row of a file, so importing the same file twice adds nothing.
 * Two genuinely identical purchases (same day, same amount, same text) get "#1" and "#2",
 * so both are kept. The fingerprint is saved once and never changes, even if you later edit the row in the app.
 */
export function assignFingerprints(rows: FingerprintRow[]): string[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const key = [r.date, r.grp ?? '', r.sub, r.amountCents, r.description.trim().toLowerCase(), r.account ?? ''].join('|');
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return createHash('sha1').update(`${key}#${n}`).digest('hex');
  });
}

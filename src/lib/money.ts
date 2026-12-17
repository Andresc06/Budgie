/** Money is always stored and calculated as whole cents (integers), never as floats. */

/** Reads a spreadsheet number or something a person typed ("$1,234.56") into cents. Returns null if it is not a number. */
export function toCents(input: unknown): number | null {
  let n: number;
  if (typeof input === 'number') {
    n = input;
  } else if (typeof input === 'string') {
    const cleaned = input.replace(/[$,\s]/g, '');
    if (cleaned === '' || !/^[-+]?(\d+\.?\d*|\.\d+)$/.test(cleaned)) return null;
    n = Number(cleaned);
  } else {
    return null;
  }
  if (!Number.isFinite(n)) return null;
  // Round half away from zero, correcting binary float error (1.005 * 100 = 100.49999999999999).
  const scaled = Number((Math.abs(n) * 100).toPrecision(15));
  return (n < 0 ? -1 : 1) * Math.round(scaled) || 0;
}

/** "$1,234.56", or "−$12.50" for negatives (a real minus sign, easier to read than a hyphen). */
export function formatCents(cents: number): string {
  const abs = Math.abs(cents);
  const text = (abs / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (cents < 0 ? '−' : '') + '$' + text;
}

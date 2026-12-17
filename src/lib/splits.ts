import { AppError } from '@/lib/errors';
import { toCents } from '@/lib/money';

export const SPLIT_METHODS = ['equal', 'amount', 'percent', 'all'] as const;
export type SplitMethod = (typeof SPLIT_METHODS)[number];

export const isSplitMethod = (v: unknown): v is SplitMethod => typeof v === 'string' && (SPLIT_METHODS as readonly string[]).includes(v);

/**
 * The other person's part of a purchase, in cents (same sign as the purchase, so a split refund gives money back to both).
 * equal: half, and the payer keeps the odd cent · amount: a dollar amount for them · percent: their percent, rounded down · all: everything is theirs.
 */
export function computeShare(method: SplitMethod, value: string, totalCents: number): number {
  if (!Number.isInteger(totalCents) || totalCents === 0) throw new AppError('A purchase of zero can’t be split.');
  const sign = totalCents < 0 ? -1 : 1;
  const total = Math.abs(totalCents);
  let share: number;
  switch (method) {
    case 'equal':
      share = Math.floor(total / 2);
      break;
    case 'all':
      share = total;
      break;
    case 'amount': {
      const c = toCents(value);
      if (c === null || c < 0) throw new AppError('Enter their part as an amount, like 25.00.');
      if (c > total) throw new AppError('Their part is more than the whole purchase.');
      share = c;
      break;
    }
    case 'percent': {
      const p = Number(String(value).replace('%', '').trim());
      if (value.trim() === '' || !Number.isFinite(p)) throw new AppError('Enter their percent, like 40.');
      if (p < 0 || p > 100) throw new AppError('The percent must be between 0 and 100.');
      share = Math.floor((total * p) / 100);
      break;
    }
    default:
      throw new AppError('Choose how to split.');
  }
  return sign * share;
}

/** A short label for lists: "Equal", "Custom amount", "40%", "Full amount". */
export function methodLabel(method: SplitMethod, value: string): string {
  if (method === 'equal') return 'Equal';
  if (method === 'all') return 'Full amount';
  if (method === 'percent') return `${Number(value.replace('%', ''))}% / ${100 - Number(value.replace('%', ''))}%`;
  return 'Custom amount';
}

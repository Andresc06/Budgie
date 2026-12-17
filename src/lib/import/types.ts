import type { Group } from '@/lib/constants';

export const KINDS = ['purchase', 'refund', 'payment', 'fee', 'interest', 'other_credit'] as const;
export type Kind = (typeof KINDS)[number];

export const BANKS = ['Chase', 'American Express', 'Capital One', 'Bank of America', 'Other'] as const;
export type Bank = (typeof BANKS)[number];

export interface ExtractedTx {
  date: string;
  raw_description: string;
  description: string;
  amount: number; // dollars; positive = money spent, negative = money back
  kind: Kind;
  category: Group;
  subcategory: string;
  confident: boolean;
}

/** What Claude reads off one statement PDF. */
export interface Extraction {
  bank: Bank;
  account_last4: string | null;
  statement_period: { start: string; end: string };
  statement_totals: { purchases: number | null; payments_credits: number | null; fees: number | null; interest: number | null };
  balance: { new_balance: number | null; minimum_payment_due: number | null; payment_due_date: string | null; credit_limit: number | null };
  transactions: ExtractedTx[];
}

/** "If the merchant text contains X, use this category." */
export interface Rule {
  id: number;
  contains: string;
  grp: Group;
  sub: string;
  /** Split equally with this profile when a statement line matches. */
  splitWithId?: number | null;
}

/** Where fees and interest go. */
export type FeeTarget = { grp: Group; sub: string } | null;

export const DEFAULT_FEE_TARGET = { grp: 'Expenses', sub: 'Others' } as const;

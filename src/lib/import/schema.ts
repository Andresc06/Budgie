import { GROUPS } from '@/lib/constants';
import type { CategoryMap } from '@/lib/db/repo/setup';
import { BANKS, KINDS } from './types';

/**
 * The JSON shape Claude must answer in. Each category group gets its own branch whose subcategory list holds
 * only that group's own subcategories, so Claude cannot return a pair that does not exist in your budget.
 * (Structured output rejects keywords such as minimum/pattern, and every object must be closed.)
 */
export function buildSchema(categories: CategoryMap): Record<string, unknown> {
  const date = { type: 'string', format: 'date' };
  const nullableNumber = { anyOf: [{ type: 'number' }, { type: 'null' }] };
  const nullableDate = { anyOf: [date, { type: 'null' }] };

  const branches = GROUPS.map((grp) => {
    const subs = categories[grp];
    return {
      type: 'object',
      properties: {
        date,
        raw_description: { type: 'string' },
        description: { type: 'string' },
        amount: { type: 'number' },
        kind: { type: 'string', enum: [...KINDS] },
        category: { type: 'string', enum: [grp] },
        subcategory: { type: 'string', enum: subs.length ? subs : [''] },
        confident: { type: 'boolean' },
      },
      required: ['date', 'raw_description', 'description', 'amount', 'kind', 'category', 'subcategory', 'confident'],
      additionalProperties: false,
    };
  });

  return {
    type: 'object',
    properties: {
      bank: { type: 'string', enum: [...BANKS] },
      account_last4: { anyOf: [{ type: 'string' }, { type: 'null' }] },
      statement_period: { type: 'object', properties: { start: date, end: date }, required: ['start', 'end'], additionalProperties: false },
      statement_totals: {
        type: 'object',
        properties: { purchases: nullableNumber, payments_credits: nullableNumber, fees: nullableNumber, interest: nullableNumber },
        required: ['purchases', 'payments_credits', 'fees', 'interest'],
        additionalProperties: false,
      },
      balance: {
        type: 'object',
        properties: { new_balance: nullableNumber, minimum_payment_due: nullableNumber, payment_due_date: nullableDate, credit_limit: nullableNumber },
        required: ['new_balance', 'minimum_payment_due', 'payment_due_date', 'credit_limit'],
        additionalProperties: false,
      },
      transactions: { type: 'array', items: { anyOf: branches } },
    },
    required: ['bank', 'account_last4', 'statement_period', 'statement_totals', 'balance', 'transactions'],
    additionalProperties: false,
  };
}

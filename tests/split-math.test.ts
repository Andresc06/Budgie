import { describe, it, expect } from 'vitest';
import { computeShare } from '@/lib/splits';

describe('computeShare (the other person’s part, in cents)', () => {
  it('equal: half, and the payer keeps the odd cent', () => {
    expect(computeShare('equal', '', 2501)).toBe(1250); // $25.01 → she $12.50, you $12.51
    expect(computeShare('equal', '', 8000)).toBe(4000);
  });
  it('amount: the Calvin Klein example, $25 of an $80 charge', () => {
    expect(computeShare('amount', '25', 8000)).toBe(2500);
    expect(computeShare('amount', '$25.50', 8000)).toBe(2550);
  });
  it('percent: rounds down to the cent', () => {
    expect(computeShare('percent', '40', 9635)).toBe(3854);
    expect(computeShare('percent', '0', 1000)).toBe(0);
    expect(computeShare('percent', '100', 1000)).toBe(1000);
  });
  it('all: the whole purchase is theirs', () => {
    expect(computeShare('all', '', 10857)).toBe(10857);
  });
  it('keeps the sign for refunds, so a split refund gives money back to both', () => {
    expect(computeShare('equal', '', -1899)).toBe(-949);
    expect(computeShare('amount', '5', -2000)).toBe(-500);
    expect(computeShare('all', '', -500)).toBe(-500);
  });
  it('refuses an amount bigger than the purchase, a bad percent, or text that is not a number', () => {
    expect(() => computeShare('amount', '90', 8000)).toThrow(/more than/i);
    expect(() => computeShare('amount', 'abc', 8000)).toThrow(/amount/i);
    expect(() => computeShare('amount', '-5', 8000)).toThrow(/amount/i);
    expect(() => computeShare('percent', '101', 8000)).toThrow(/0 and 100/);
    expect(() => computeShare('percent', 'x', 8000)).toThrow(/percent/i);
    expect(() => computeShare('weird' as never, '', 8000)).toThrow();
  });
  it('refuses a split of nothing', () => {
    expect(() => computeShare('equal', '', 0)).toThrow(/zero/i);
  });
});

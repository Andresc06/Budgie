import { describe, it, expect } from 'vitest';
import { toCents, formatCents } from '@/lib/money';

describe('toCents', () => {
  it('converts a spreadsheet float without float drift', () => {
    expect(toCents(885.42)).toBe(88542);
    expect(toCents(0.1 + 0.2)).toBe(30);
  });
  it('reads user-typed text with a dollar sign and thousands commas', () => {
    expect(toCents('1,234.56')).toBe(123456);
    expect(toCents('$12')).toBe(1200);
    expect(toCents('  7.5 ')).toBe(750);
  });
  it('keeps the sign for refunds', () => {
    expect(toCents(-18.99)).toBe(-1899);
    expect(toCents('-5.20')).toBe(-520);
  });
  it('returns null for anything that is not a number', () => {
    expect(toCents('')).toBeNull();
    expect(toCents('abc')).toBeNull();
    expect(toCents(null)).toBeNull();
    expect(toCents(Number.NaN)).toBeNull();
  });
});

describe('formatCents', () => {
  it('formats dollars with commas and two decimals', () => {
    expect(formatCents(123456)).toBe('$1,234.56');
    expect(formatCents(0)).toBe('$0.00');
  });
  it('shows a real minus sign for negative amounts', () => {
    expect(formatCents(-1250)).toBe('−$12.50');
  });
});

describe('toCents half-cent rounding', () => {
  it('rounds half-cent inputs away from zero despite float error', () => {
    expect(toCents('1.005')).toBe(101);
    expect(toCents(1.005)).toBe(101);
    expect(toCents('-1.005')).toBe(-101);
    expect(toCents('0.004')).toBe(0);
  });
});

describe('statement and CSV amounts use the shared toCents', () => {
  it('a CSV amount of 1.005 becomes 101 cents', async () => {
    const { readCsv } = await import('@/lib/import/csv');
    const r = readCsv('Date,Description,Amount\n2026-01-02,Shop,1.005\n');
    expect(r.rows[0].amountCents).toBe(101);
  });
});

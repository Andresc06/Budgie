import { describe, it, expect } from 'vitest';
import { detectMapping, mappingFits, parseAmount, parseCsv, parseDate, readCsv } from '@/lib/import/csv';

const DEBIT_CREDIT = `Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit
2026-11-29,2026-11-30,1234,AMAZON PRIME*AB1,Other Services,7.57,
2026-11-28,2026-11-30,1234,TARGET T-2409,Merchandise,33.09,
2026-11-27,2026-11-28,1234,CAPITAL ONE MOBILE PYMT,Payment/Credit,,100.00
2026-11-26,2026-11-27,1234,RETURN TARGET,Merchandise,,12.50
`;
const SIGNED = `Date,Description,Amount
11/29/2026,AUTOPAY PAYMENT - THANK YOU,-582.69
11/28/2026,AMAZON MARKETPLACE,31.21
11/27/2026,"GROCERY, INC ""MAIN""",1234.50
`;

describe('parseCsv', () => {
  it('handles quotes, commas inside quotes, doubled quotes, CRLF and a byte-order mark', () => {
    const rows = parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n');
    expect(rows).toEqual([['a', 'b'], ['x, y', 'say "hi"']]);
  });
  it('ignores blank lines', () => { expect(parseCsv('a,b\n\n1,2\n')).toEqual([['a', 'b'], ['1', '2']]); });
});

describe('parseAmount and parseDate', () => {
  it('reads common money formats', () => {
    expect(parseAmount('$1,234.50')).toBe(1234.5);
    expect(parseAmount('-12.00')).toBe(-12);
    expect(parseAmount('(12.00)')).toBe(-12);
    expect(parseAmount('12.00-')).toBe(-12);
    expect(parseAmount('')).toBe(0);
    expect(parseAmount('abc')).toBeNull();
  });
  it('reads common date formats and rejects impossible ones', () => {
    expect(parseDate('2026-11-29')).toBe('2026-11-29');
    expect(parseDate('11/29/2026')).toBe('2026-11-29');
    expect(parseDate('1/5/26')).toBe('2026-01-05');
    expect(parseDate('2026/11/29')).toBe('2026-11-29');
    expect(parseDate('2026-02-30')).toBeNull();
    expect(parseDate('hello')).toBeNull();
  });
});

describe('detectMapping', () => {
  it('uses the posting date, not the transaction date', () => {
    expect(detectMapping(['Transaction Date', 'Posted Date', 'Card No.', 'Description', 'Category', 'Debit', 'Credit'])).toEqual({ date: 'Posted Date', description: 'Description', debit: 'Debit', credit: 'Credit', card: 'Card No.' });
  });
  it('recognizes a single signed Amount column', () => { expect(detectMapping(['Date', 'Description', 'Amount'])).toEqual({ date: 'Date', description: 'Description', amount: 'Amount' }); });
  it('gives up (null) when it cannot find the essentials', () => {
    expect(detectMapping(['When', 'What', 'How much'])).toBeNull();
    expect(detectMapping(['Date', 'Description'])).toBeNull();
  });
  it('knows when a saved mapping no longer fits the file', () => {
    expect(mappingFits(['Date', 'Description', 'Amount'], { date: 'Date', description: 'Description', amount: 'Amount' })).toBe(true);
    expect(mappingFits(['Date', 'Desc'], { date: 'Date', description: 'Description', amount: 'Amount' })).toBe(false);
  });
});

describe('readCsv', () => {
  it('Debit/Credit file: debits are spending, credits are money back, and the card number is found', () => {
    const r = readCsv(DEBIT_CREDIT);
    expect(r.rows.map((x) => [x.date, x.amountCents])).toEqual([['2026-11-30', 757], ['2026-11-30', 3309], ['2026-11-28', -10000], ['2026-11-27', -1250]]);
    expect(r.cards).toEqual(['1234']);
    expect(r.problems).toEqual([]);
  });
  it('uses the posting date for each row, and the transaction date when the posting date is blank (pending)', () => {
    const csv = 'Transaction Date,Post Date,Description,Amount\n11/20/2026,11/22/2026,SHOP,5.00\n11/25/2026,,PENDING SHOP,7.00\n';
    expect(readCsv(csv).rows.map((x) => x.date)).toEqual(['2026-11-22', '2026-11-25']);
  });
  it('signed file where charges are positive (auto)', () => {
    const r = readCsv(SIGNED);
    expect(r.rows.map((x) => x.amountCents)).toEqual([-58269, 3121, 123450]);
    expect(r.rows[2].description).toBe('GROCERY, INC "MAIN"');
  });
  it('signed file where charges are negative: auto flips them, and so does choosing it', () => {
    const csv = 'Date,Description,Amount\n11/28/2026,COFFEE,-4.50\n11/27/2026,SHOP,-20.00\n11/26/2026,PAYMENT,100.00\n';
    expect(readCsv(csv).rows.map((x) => x.amountCents)).toEqual([450, 2000, -10000]);
    expect(readCsv(csv, { chargeSign: 'negative' }).rows.map((x) => x.amountCents)).toEqual([450, 2000, -10000]);
    expect(readCsv(csv, { chargeSign: 'positive' }).rows.map((x) => x.amountCents)).toEqual([-450, -2000, 10000]);
  });
  it('skips unreadable rows with a plain message and keeps the rest', () => {
    const r = readCsv('Date,Description,Amount\nnot a date,X,5.00\n11/01/2026,Y,abc\n11/02/2026,Z,3.00\n');
    expect(r.rows).toHaveLength(1);
    expect(r.problems).toHaveLength(2);
    expect(r.problems[0]).toMatch(/Line 2/);
  });
  it('uses a saved mapping for a file it would not recognize', () => {
    const csv = 'When,What,How much\n2026-11-01,TEA,3.00\n';
    expect(readCsv(csv).mapping).toBeNull();
    const r = readCsv(csv, { mapping: { date: 'When', description: 'What', amount: 'How much' } });
    expect(r.rows.map((x) => x.amountCents)).toEqual([300]);
  });
  it('returns no mapping for an empty or header-only file', () => {
    expect(readCsv('').rows).toEqual([]);
    expect(readCsv('Date,Description,Amount\n').rows).toEqual([]);
  });
});

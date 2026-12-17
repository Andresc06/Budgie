import { describe, it, expect } from 'vitest';
import { isoFromUtc, monthKey, addMonths, monthBounds, daysInMonth, monthLabel, isIsoDate } from '@/lib/dates';

describe('dates', () => {
  it('turns a UTC midnight Date (what Excel gives us) into an ISO day', () => {
    expect(isoFromUtc(new Date(Date.UTC(2026, 8, 4)))).toBe('2026-09-04');
  });
  it('gets the month of an ISO day', () => {
    expect(monthKey('2026-09-04')).toBe('2026-09');
  });
  it('moves across year boundaries', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });
  it('gives the first day of the month and of the next month', () => {
    expect(monthBounds('2026-02')).toEqual(['2026-02-01', '2026-03-01']);
    expect(monthBounds('2026-12')).toEqual(['2026-12-01', '2027-01-01']);
  });
  it('knows leap years', () => {
    expect(daysInMonth('2024-02')).toBe(29);
    expect(daysInMonth('2026-02')).toBe(28);
  });
  it('labels months for people', () => {
    expect(monthLabel('2026-11')).toBe('November 2026');
  });
  it('validates ISO days', () => {
    expect(isIsoDate('2026-02-30')).toBe(false);
    expect(isIsoDate('2026-09-04')).toBe(true);
    expect(isIsoDate('09/04/2026')).toBe(false);
  });
});

describe('todayIso with a time zone', () => {
  // 03:30 UTC on Dec 17 is still the evening of Dec 16 in Chicago (UTC-6)
  const instant = new Date('2026-12-17T03:30:00Z');
  it('uses the named time zone, not the server’s', async () => {
    const { todayIso } = await import('@/lib/dates');
    expect(todayIso(instant, 'America/Chicago')).toBe('2026-12-16');
    expect(todayIso(instant, 'UTC')).toBe('2026-12-17');
    expect(todayIso(instant, 'Pacific/Auckland')).toBe('2026-12-17');
  });
  it('falls back to the server’s own day for an unknown time zone name', async () => {
    const { todayIso } = await import('@/lib/dates');
    expect(todayIso(instant, 'Not/AZone')).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

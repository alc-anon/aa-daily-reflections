import { describe, expect, it } from 'vitest';
import { localToUtc, nextSendAt } from '../src/schedule';

const iso = (t: number) => new Date(t).toISOString();

describe('localToUtc', () => {
  it('handles standard and daylight time', () => {
    expect(iso(localToUtc(2026, 1, 15, 7, 30, 'America/Toronto'))).toBe('2026-01-15T12:30:00.000Z');
    expect(iso(localToUtc(2026, 7, 15, 7, 30, 'America/Toronto'))).toBe('2026-07-15T11:30:00.000Z');
    expect(iso(localToUtc(2026, 7, 15, 7, 30, 'Asia/Tokyo'))).toBe('2026-07-14T22:30:00.000Z');
    expect(iso(localToUtc(2026, 7, 15, 7, 30, 'Asia/Kolkata'))).toBe('2026-07-15T02:00:00.000Z');
  });

  it('moves a time skipped by spring-forward to just after the gap', () => {
    // 2026-03-08 02:30 doesn't exist in Toronto; 03:30 EDT = 07:30Z.
    expect(iso(localToUtc(2026, 3, 8, 2, 30, 'America/Toronto'))).toBe('2026-03-08T07:30:00.000Z');
  });
});

describe('nextSendAt', () => {
  const everyDay = [0, 1, 2, 3, 4, 5, 6];

  it('returns later today when the time has not passed', () => {
    const now = Date.parse('2026-11-28T10:00:00Z'); // 05:00 in Toronto, Saturday
    expect(iso(nextSendAt({ time: '07:30', days: everyDay, tz: 'America/Toronto' }, now)))
      .toBe('2026-11-28T12:30:00.000Z');
  });

  it('returns tomorrow when the time has passed', () => {
    const now = Date.parse('2026-11-28T13:00:00Z'); // 08:00 in Toronto
    expect(iso(nextSendAt({ time: '07:30', days: everyDay, tz: 'America/Toronto' }, now)))
      .toBe('2026-11-29T12:30:00.000Z');
  });

  it('is strictly after `after`, so a just-sent reminder moves on', () => {
    const sent = Date.parse('2026-11-28T12:30:00Z');
    expect(iso(nextSendAt({ time: '07:30', days: everyDay, tz: 'America/Toronto' }, sent)))
      .toBe('2026-11-29T12:30:00.000Z');
  });

  it('skips days that are not selected', () => {
    // Saturday 2026-11-28; weekdays only -> Monday 2026-11-30.
    const now = Date.parse('2026-11-28T10:00:00Z');
    expect(iso(nextSendAt({ time: '07:30', days: [1, 2, 3, 4, 5], tz: 'America/Toronto' }, now)))
      .toBe('2026-11-30T12:30:00.000Z');
  });

  it('uses the local date, not the UTC date', () => {
    // 2026-11-28T03:00Z is still Friday evening (22:00) in Toronto.
    const now = Date.parse('2026-11-28T03:00:00Z');
    expect(iso(nextSendAt({ time: '23:00', days: [5], tz: 'America/Toronto' }, now)))
      .toBe('2026-11-28T04:00:00.000Z');
  });

  it('wraps a full week for a single day that just passed', () => {
    const now = Date.parse('2026-11-28T13:00:00Z'); // Saturday 08:00 Toronto
    expect(iso(nextSendAt({ time: '07:30', days: [6], tz: 'America/Toronto' }, now)))
      .toBe('2026-12-05T12:30:00.000Z');
  });

  it('keeps the local time across a DST change', () => {
    const now = Date.parse('2026-10-31T12:00:00Z'); // Sat, after 07:30 EDT
    expect(iso(nextSendAt({ time: '07:30', days: everyDay, tz: 'America/Toronto' }, now)))
      .toBe('2026-11-01T12:30:00.000Z'); // Sunday is EST
  });
});

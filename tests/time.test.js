import { describe, expect, it } from 'vitest';

import { UsageError } from '../src/errors.js';
import { MAX_HISTORIC_WINDOW, formatAgo, formatTimestamp, parseTime, splitRange } from '../src/time.js';
import { NOW } from './helpers.js';

const NOW_SEC = NOW / 1000;
const localMidnight = (offsetDays = 0) => {
  const d = new Date(NOW);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offsetDays);
  return d.getTime() / 1000;
};

describe('parseTime', () => {
  it.each([
    ['now', NOW_SEC],
    ['NOW', NOW_SEC],
    ['90m', NOW_SEC - 5400],
    ['6h', NOW_SEC - 21600],
    ['6h ago', NOW_SEC - 21600],
    ['-2d', NOW_SEC - 172800],
    ['1w', NOW_SEC - 604800],
    ['30s', NOW_SEC - 30],
    ['1734912000', 1734912000],
  ])('parses %s', (input, expected) => {
    expect(parseTime(input, NOW)).toBe(expected);
  });

  it('parses today and yesterday as local midnight', () => {
    expect(parseTime('today', NOW)).toBe(localMidnight());
    expect(parseTime('yesterday', NOW)).toBe(localMidnight(-1));
  });

  it('parses a date as local midnight', () => {
    expect(parseTime('2026-12-01', NOW)).toBe(new Date(2026, 11, 1).getTime() / 1000);
  });

  it('parses date-times, local or with a zone', () => {
    expect(parseTime('2026-12-01T06:30', NOW)).toBe(new Date(2026, 11, 1, 6, 30).getTime() / 1000);
    expect(parseTime('2026-12-01 06:30', NOW)).toBe(new Date(2026, 11, 1, 6, 30).getTime() / 1000);
    expect(parseTime('2026-12-01T06:30:00Z', NOW)).toBe(Date.UTC(2026, 11, 1, 6, 30) / 1000);
    expect(parseTime('2026-12-01T06:30:00+02:00', NOW)).toBe(Date.UTC(2026, 11, 1, 4, 30) / 1000);
  });

  it('rejects millisecond timestamps with a specific message', () => {
    expect(() => parseTime('1734912000000', NOW, '--from')).toThrow(/--from "1734912000000" looks like milliseconds/);
  });

  it.each(['soon', '2026-13-01', '2026-02-30', '2026-12-01T99:99', '', '5y'])('rejects %j', (input) => {
    expect(() => parseTime(input, NOW, '--to')).toThrow(UsageError);
  });
});

describe('splitRange', () => {
  it('returns one window for 24 hours or less', () => {
    expect(splitRange(0, MAX_HISTORIC_WINDOW)).toEqual([[0, MAX_HISTORIC_WINDOW]]);
    expect(splitRange(100, 200)).toEqual([[100, 200]]);
  });

  it('splits longer ranges into consecutive windows', () => {
    const day = MAX_HISTORIC_WINDOW;
    expect(splitRange(0, 2 * day + 10)).toEqual([[0, day], [day, 2 * day], [2 * day, 2 * day + 10]]);
  });

  it('returns no windows for an empty range', () => {
    expect(splitRange(5, 5)).toEqual([]);
  });
});

describe('formatTimestamp', () => {
  it('formats local date and time', () => {
    const ts = new Date(2026, 0, 2, 3, 4).getTime() / 1000;
    expect(formatTimestamp(ts)).toBe('2026-01-02 03:04');
  });

  it('returns an empty string for a non-number', () => {
    expect(formatTimestamp(undefined)).toBe('');
    expect(formatTimestamp(Number.NaN)).toBe('');
  });
});

describe('formatAgo', () => {
  it.each([
    [10, 'just now'],
    [180, '3 min ago'],
    [7200, '2 h ago'],
    [172800, '2 d ago'],
    [-50, 'just now'],
  ])('%i seconds ago is "%s"', (secondsAgo, expected) => {
    expect(formatAgo(NOW_SEC - secondsAgo, NOW)).toBe(expected);
  });
});

import { UsageError } from './errors.js';

/** The longest window the historic endpoint accepts in one request. */
export const MAX_HISTORIC_WINDOW = 24 * 60 * 60;

const UNIT_SECONDS = { s: 1, m: 60, h: 3600, d: 86400, w: 604800 };

/**
 * Parses a time given on the command line into a Unix timestamp in seconds.
 *
 * Accepts:
 *   - `now`, `today` (local midnight), `yesterday` (local midnight a day ago)
 *   - a duration ago: `90m`, `6h`, `2d`, `1w` (optionally `6h ago` or `-6h`)
 *   - a Unix timestamp in seconds: `1734912000`
 *   - an ISO 8601 date or date-time: `2026-12-01` (local midnight), `2026-12-01T06:00`, `2026-12-01T06:00Z`
 *
 * @param {string} input The text the user typed.
 * @param {number} nowMs The current time in milliseconds.
 * @param {string} name The option name, used in error messages.
 * @returns {number} Unix timestamp in seconds.
 */
export function parseTime(input, nowMs, name = 'time') {
  const text = String(input).trim().toLowerCase();
  const nowSec = Math.floor(nowMs / 1000);

  if (text === 'now') {
    return nowSec;
  }
  if (text === 'today' || text === 'yesterday') {
    const midnight = new Date(nowMs);
    midnight.setHours(0, 0, 0, 0);
    if (text === 'yesterday') {
      midnight.setDate(midnight.getDate() - 1);
    }
    return Math.floor(midnight.getTime() / 1000);
  }

  const relative = /^-?(\d+)\s*([smhdw])(?:\s+ago)?$/.exec(text);
  if (relative) {
    return nowSec - Number(relative[1]) * UNIT_SECONDS[relative[2]];
  }

  if (/^\d+$/.test(text)) {
    const seconds = Number(text);
    if (seconds > 99_999_999_999) {
      throw new UsageError(`${name} "${input}" looks like milliseconds. Give a Unix timestamp in seconds.`);
    }
    return seconds;
  }

  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (dateOnly) {
    const [, y, m, d] = dateOnly.map(Number);
    const local = new Date(y, m - 1, d);
    if (local.getFullYear() === y && local.getMonth() === m - 1 && local.getDate() === d) {
      return Math.floor(local.getTime() / 1000);
    }
  } else if (/^\d{4}-\d{2}-\d{2}[t ]\d{2}:\d{2}/.test(text)) {
    const ms = Date.parse(String(input).trim().replace(' ', 'T'));
    if (!Number.isNaN(ms)) {
      return Math.floor(ms / 1000);
    }
  }

  throw new UsageError(
    `${name} "${input}" is not a time wlbot understands.`,
    { hint: 'Use a duration ago (6h, 2d), now, today, yesterday, a date (2026-12-01), a date-time (2026-12-01T06:00) or a Unix timestamp in seconds.' },
  );
}

/**
 * Splits (start, end] into consecutive windows no longer than `max` seconds.
 * The historic endpoint treats each window as (start, end], so windows never overlap.
 */
export function splitRange(start, end, max = MAX_HISTORIC_WINDOW) {
  const windows = [];
  for (let from = start; from < end; from += max) {
    windows.push([from, Math.min(from + max, end)]);
  }
  return windows;
}

/** Formats a Unix timestamp as a local date and time, e.g. "2026-12-23 14:05". */
export function formatTimestamp(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds)) {
    return '';
  }
  const d = new Date(seconds * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Describes how long ago a Unix timestamp was, e.g. "3 min ago". */
export function formatAgo(seconds, nowMs) {
  const diff = Math.max(0, Math.round(nowMs / 1000 - seconds));
  if (diff < 60) {
    return 'just now';
  }
  if (diff < 3600) {
    return `${Math.floor(diff / 60)} min ago`;
  }
  if (diff < 86400) {
    return `${Math.floor(diff / 3600)} h ago`;
  }
  return `${Math.floor(diff / 86400)} d ago`;
}

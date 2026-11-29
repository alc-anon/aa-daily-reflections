// Computes when a reminder is next due, in the subscriber's own time zone.
// Storing the local wall time + IANA zone (rather than a fixed UTC time) keeps
// reminders at the same local time across daylight-saving changes.

export interface Schedule {
  time: string;   // "HH:MM", local wall time
  days: number[]; // weekdays, 0 = Sunday … 6 = Saturday
  tz: string;     // IANA time zone
}

interface Parts { y: number; m: number; d: number; h: number; mi: number; s: number }

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23',
      year: 'numeric', month: 'numeric', day: 'numeric',
      hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    formatters.set(tz, f);
  }
  return f;
}

function zonedParts(ts: number, tz: string): Parts {
  const out: Record<string, number> = {};
  for (const p of formatter(tz).formatToParts(new Date(ts))) {
    if (p.type !== 'literal') out[p.type] = Number(p.value);
  }
  return { y: out.year, m: out.month, d: out.day, h: out.hour % 24, mi: out.minute, s: out.second };
}

/** Offset of `tz` from UTC at instant `ts`, in ms (e.g. -5h for EST). */
function offsetAt(ts: number, tz: string): number {
  const p = zonedParts(ts, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  return asUtc - Math.floor(ts / 1000) * 1000;
}

/**
 * UTC instant for a local wall time in `tz`. If the wall time doesn't exist
 * (skipped by a spring-forward transition) this lands just after the gap.
 */
export function localToUtc(y: number, m: number, d: number, h: number, mi: number, tz: string): number {
  const guess = Date.UTC(y, m - 1, d, h, mi);
  const off1 = offsetAt(guess, tz);
  const t1 = guess - off1;
  const off2 = offsetAt(t1, tz);
  if (off2 === off1) return t1;
  const t2 = guess - off2;
  const p = zonedParts(t2, tz);
  return p.h === h && p.mi === mi ? t2 : t1;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    formatter(tz);
    return true;
  } catch {
    return false;
  }
}

/** The first reminder instant strictly after `after` (epoch ms). */
export function nextSendAt(s: Schedule, after: number): number {
  const [h, mi] = s.time.split(':').map(Number);
  const today = zonedParts(after, s.tz);
  for (let i = 0; i <= 7; i++) {
    const day = new Date(Date.UTC(today.y, today.m - 1, today.d + i));
    if (!s.days.includes(day.getUTCDay())) continue;
    const t = localToUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), h, mi, s.tz);
    if (t > after) return t;
  }
  throw new Error('Schedule has no valid days');
}

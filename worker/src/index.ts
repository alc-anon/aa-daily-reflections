// AA Daily Reflections — reminder notifications.
//
// HTTP API (called by the GitHub Pages site):
//   GET    /vapid-public-key  -> { key }
//   POST   /subscriptions     { subscription, time, days, tz, lang } -> { nextSendAt }
//   DELETE /subscriptions     { endpoint }
//   POST   /test              { endpoint }  sends one reminder right away
//
// Cron (every minute): sends a push to every subscription whose next_send_at
// has passed, then schedules its next reminder.

import { isValidTimeZone, nextSendAt, type Schedule } from './schedule';
import { b64urlDecode, buildPushRequest, loadVapid, type Vapid } from './webpush';

export interface Env {
  DB: D1Database;
  ALLOWED_ORIGINS: string;
  VAPID_SUBJECT: string;
  VAPID_PRIVATE_JWK: string;
}

interface Row {
  endpoint: string;
  p256dh: string;
  auth: string;
  time: string;
  days: string;
  tz: string;
  lang: string;
  next_send_at: number;
}

const LANGS = ['en', 'de', 'es', 'fr', 'ja', 'pt-br', 'ru'];
// A reminder this late (e.g. after an outage) is skipped rather than sent.
const STALE_AFTER_MS = 60 * 60 * 1000;
// Workers on the free plan allow 50 subrequests per invocation; anything left
// over is picked up on the next tick.
const MAX_PER_TICK = 45;

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

let vapid: Promise<Vapid> | undefined;
function getVapid(env: Env): Promise<Vapid> {
  return vapid ??= loadVapid(env.VAPID_PRIVATE_JWK, env.VAPID_SUBJECT);
}

// ---------------------------------------------------------------- validation

function parseSchedule(body: Record<string, unknown>): Schedule {
  const { time, days, tz } = body;
  if (typeof time !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new HttpError(400, 'time must be "HH:MM"');
  }
  if (!Array.isArray(days) || days.length === 0 || days.length > 7 ||
      !days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6)) {
    throw new HttpError(400, 'days must be a non-empty array of weekdays 0-6');
  }
  if (typeof tz !== 'string' || tz.length > 64 || !isValidTimeZone(tz)) {
    throw new HttpError(400, 'tz must be an IANA time zone');
  }
  return { time, days: [...new Set(days as number[])].sort(), tz };
}

function parseEndpoint(value: unknown): string {
  if (typeof value !== 'string' || value.length > 2048) throw new HttpError(400, 'invalid endpoint');
  let url: URL;
  try { url = new URL(value); } catch { throw new HttpError(400, 'invalid endpoint'); }
  if (url.protocol !== 'https:') throw new HttpError(400, 'endpoint must be https');
  return value;
}

function parseKey(value: unknown, bytes: number, name: string): string {
  try {
    if (typeof value === 'string' && value.length < 200 && b64urlDecode(value).length === bytes) return value;
  } catch { /* fall through */ }
  throw new HttpError(400, `invalid keys.${name}`);
}

async function readJson(req: Request): Promise<Record<string, unknown>> {
  const text = await req.text();
  if (text.length > 8192) throw new HttpError(413, 'body too large');
  try {
    const body = JSON.parse(text);
    if (body && typeof body === 'object') return body;
  } catch { /* fall through */ }
  throw new HttpError(400, 'body must be a JSON object');
}

// --------------------------------------------------------------------- push

async function sendReminder(env: Env, row: Row): Promise<Response> {
  return fetch(await buildPushRequest(row, JSON.stringify({ lang: row.lang }), await getVapid(env)));
}

/** Push service says the subscription is gone; it will never work again. */
function isExpired(res: Response): boolean {
  return res.status === 404 || res.status === 410;
}

async function runTick(env: Env, now = Date.now()): Promise<void> {
  const { results } = await env.DB.prepare(
    'SELECT * FROM subscriptions WHERE next_send_at <= ? ORDER BY next_send_at LIMIT ?',
  ).bind(now, MAX_PER_TICK).all<Row>();
  if (!results.length) return;

  const statements: D1PreparedStatement[] = [];

  await Promise.all(results.map(async (row) => {
    const schedule: Schedule = { time: row.time, days: JSON.parse(row.days), tz: row.tz };
    if (now - row.next_send_at <= STALE_AFTER_MS) {
      try {
        const res = await sendReminder(env, row);
        if (isExpired(res)) {
          statements.push(env.DB.prepare('DELETE FROM subscriptions WHERE endpoint = ?').bind(row.endpoint));
          return;
        }
        if (!res.ok) console.warn('push failed', res.status, new URL(row.endpoint).host, await res.text());
      } catch (err) {
        console.error('push error', new URL(row.endpoint).host, err);
      }
    }
    statements.push(env.DB.prepare(
      'UPDATE subscriptions SET next_send_at = ? WHERE endpoint = ?',
    ).bind(nextSendAt(schedule, now), row.endpoint));
  }));

  if (statements.length) await env.DB.batch(statements);
}

// --------------------------------------------------------------------- HTTP

async function handle(req: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(req.url);

  if (pathname === '/vapid-public-key' && req.method === 'GET') {
    return json({ key: (await getVapid(env)).publicKey });
  }

  if (pathname === '/subscriptions' && req.method === 'POST') {
    const body = await readJson(req);
    const sub = body.subscription as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | undefined;
    if (!sub || typeof sub !== 'object') throw new HttpError(400, 'subscription is required');
    const endpoint = parseEndpoint(sub.endpoint);
    const p256dh = parseKey(sub.keys?.p256dh, 65, 'p256dh');
    const auth = parseKey(sub.keys?.auth, 16, 'auth');
    const schedule = parseSchedule(body);
    const lang = typeof body.lang === 'string' && LANGS.includes(body.lang) ? body.lang : 'en';

    const now = Date.now();
    const next = nextSendAt(schedule, now);
    await env.DB.prepare(
      `INSERT INTO subscriptions (endpoint, p256dh, auth, time, days, tz, lang, next_send_at, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)
       ON CONFLICT (endpoint) DO UPDATE SET
         p256dh = ?2, auth = ?3, time = ?4, days = ?5, tz = ?6, lang = ?7, next_send_at = ?8, updated_at = ?9`,
    ).bind(endpoint, p256dh, auth, schedule.time, JSON.stringify(schedule.days), schedule.tz, lang, next, now).run();
    return json({ nextSendAt: next });
  }

  if (pathname === '/subscriptions' && req.method === 'DELETE') {
    const endpoint = parseEndpoint((await readJson(req)).endpoint);
    await env.DB.prepare('DELETE FROM subscriptions WHERE endpoint = ?').bind(endpoint).run();
    return json({ ok: true });
  }

  if (pathname === '/test' && req.method === 'POST') {
    const endpoint = parseEndpoint((await readJson(req)).endpoint);
    const row = await env.DB.prepare('SELECT * FROM subscriptions WHERE endpoint = ?').bind(endpoint).first<Row>();
    if (!row) throw new HttpError(404, 'subscription not found');
    const res = await sendReminder(env, row);
    if (isExpired(res)) {
      await env.DB.prepare('DELETE FROM subscriptions WHERE endpoint = ?').bind(endpoint).run();
      throw new HttpError(410, 'subscription expired');
    }
    if (!res.ok) throw new HttpError(502, `push service returned ${res.status}`);
    return json({ ok: true });
  }

  throw new HttpError(404, 'not found');
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json' },
  });
}

function withCors(res: Response, origin: string | null): Response {
  if (!origin) return res;
  const out = new Response(res.body, res);
  out.headers.set('Access-Control-Allow-Origin', origin);
  out.headers.set('Vary', 'Origin');
  return out;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const origin = req.headers.get('Origin');
    const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
    if (origin && !allowed.includes(origin)) return json({ error: 'origin not allowed' }, 403);

    if (req.method === 'OPTIONS') {
      return withCors(new Response(null, {
        status: 204,
        headers: {
          'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400',
        },
      }), origin);
    }

    try {
      return withCors(await handle(req, env), origin);
    } catch (err) {
      if (err instanceof HttpError) return withCors(json({ error: err.message }, err.status), origin);
      console.error(err);
      return withCors(json({ error: 'internal error' }, 500), origin);
    }
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(runTick(env));
  },
} satisfies ExportedHandler<Env>;

import { readFileSync } from 'node:fs';
import { createECDH, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker, { type Env } from '../src/index';

// Just enough of the D1 API, backed by an in-memory SQLite database, to run
// the worker's real SQL and migration.
function fakeD1(): D1Database {
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../migrations/0001_subscriptions.sql', import.meta.url), 'utf8'));
  const stmt = (sql: string, params: unknown[] = []): any => ({
    bind: (...p: unknown[]) => stmt(sql, p),
    all: async () => ({ results: db.prepare(sql).all(...(params as any[])) }),
    first: async () => db.prepare(sql).get(...(params as any[])) ?? null,
    run: async () => { db.prepare(sql).run(...(params as any[])); return { success: true }; },
  });
  return {
    prepare: (sql: string) => stmt(sql),
    batch: async (stmts: any[]) => Promise.all(stmts.map((s) => s.run())),
  } as unknown as D1Database;
}

const ORIGIN = 'https://alc-anon.github.io';
let env: Env;
const ctx = { waitUntil: () => {}, passThroughOnException: () => {} } as unknown as ExecutionContext;

function call(method: string, path: string, body?: unknown, origin = ORIGIN) {
  return worker.fetch!(new Request('https://notify.example' + path, {
    method,
    headers: { 'Content-Type': 'application/json', Origin: origin },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as any, env, ctx);
}

function subscription(endpoint = 'https://push.example.com/' + randomBytes(8).toString('hex')) {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  return {
    endpoint,
    keys: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: randomBytes(16).toString('base64url') },
  };
}

async function tick(at: number) {
  vi.setSystemTime(at);
  const pending: Promise<unknown>[] = [];
  await worker.scheduled!({} as any, env, { waitUntil: (p: Promise<unknown>) => pending.push(p) } as any);
  await Promise.all(pending);
}

beforeEach(async () => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
  env = {
    DB: fakeD1(),
    ALLOWED_ORIGINS: ORIGIN,
    VAPID_SUBJECT: 'mailto:test@example.com',
    VAPID_PRIVATE_JWK: JSON.stringify(await crypto.subtle.exportKey('jwk', pair.privateKey)),
  };
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.parse('2026-11-28T10:00:00Z')); // Saturday, 05:00 in Toronto
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('HTTP API', () => {
  it('serves the VAPID public key with CORS', async () => {
    const res = await call('GET', '/vapid-public-key');
    expect(res.status).toBe(200);
    expect(res.headers.get('Access-Control-Allow-Origin')).toBe(ORIGIN);
    expect((await res.json() as any).key).toMatch(/^B[\w-]{86}$/);
  });

  it('rejects other origins', async () => {
    expect((await call('GET', '/vapid-public-key', undefined, 'https://evil.example')).status).toBe(403);
  });

  it('answers CORS preflight', async () => {
    const res = await call('OPTIONS', '/subscriptions');
    expect(res.status).toBe(204);
    expect(res.headers.get('Access-Control-Allow-Methods')).toContain('DELETE');
  });

  it('validates subscriptions', async () => {
    const base = { subscription: subscription(), time: '07:30', days: [1], tz: 'America/Toronto', lang: 'en' };
    expect((await call('POST', '/subscriptions', { ...base, time: '7:30' })).status).toBe(400);
    expect((await call('POST', '/subscriptions', { ...base, days: [] })).status).toBe(400);
    expect((await call('POST', '/subscriptions', { ...base, days: [7] })).status).toBe(400);
    expect((await call('POST', '/subscriptions', { ...base, tz: 'Mars/Olympus' })).status).toBe(400);
    expect((await call('POST', '/subscriptions', { ...base, subscription: { ...base.subscription, endpoint: 'http://x' } })).status).toBe(400);
    expect((await call('POST', '/subscriptions', { ...base, subscription: { ...base.subscription, keys: { p256dh: 'abc', auth: 'abc' } } })).status).toBe(400);
  });
});

describe('reminders', () => {
  it('sends at the scheduled local time, reschedules, and updates in place', async () => {
    const sent: Request[] = [];
    vi.stubGlobal('fetch', async (req: Request) => { sent.push(req); return new Response(null, { status: 201 }); });

    const sub = subscription();
    let res = await call('POST', '/subscriptions', { subscription: sub, time: '07:30', days: [0, 6], tz: 'America/Toronto', lang: 'fr' });
    expect(await res.json()).toEqual({ nextSendAt: Date.parse('2026-11-28T12:30:00Z') });

    await tick(Date.parse('2026-11-28T12:29:00Z'));
    expect(sent).toHaveLength(0);

    await tick(Date.parse('2026-11-28T12:30:05Z'));
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(sub.endpoint);
    expect(sent[0].headers.get('Authorization')).toMatch(/^vapid t=/);

    // Already sent; the next one is Sunday.
    await tick(Date.parse('2026-11-28T12:31:00Z'));
    expect(sent).toHaveLength(1);

    // Re-saving the same endpoint updates rather than duplicates.
    res = await call('POST', '/subscriptions', { subscription: sub, time: '08:00', days: [0], tz: 'America/Toronto', lang: 'fr' });
    expect(await res.json()).toEqual({ nextSendAt: Date.parse('2026-11-29T13:00:00Z') });
    await tick(Date.parse('2026-11-29T13:00:00Z'));
    expect(sent).toHaveLength(2);
  });

  it('skips stale reminders instead of sending them late', async () => {
    const fetchSpy = vi.fn(async () => new Response(null, { status: 201 }));
    vi.stubGlobal('fetch', fetchSpy);
    await call('POST', '/subscriptions', { subscription: subscription(), time: '07:30', days: [6], tz: 'America/Toronto' });
    await tick(Date.parse('2026-11-28T15:00:00Z')); // 2.5h late
    expect(fetchSpy).not.toHaveBeenCalled();
    await tick(Date.parse('2026-12-05T12:30:00Z'));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('deletes subscriptions the push service reports as gone', async () => {
    vi.stubGlobal('fetch', async () => new Response(null, { status: 410 }));
    const sub = subscription();
    await call('POST', '/subscriptions', { subscription: sub, time: '07:30', days: [6], tz: 'America/Toronto' });
    await tick(Date.parse('2026-11-28T12:30:00Z'));
    expect((await call('POST', '/test', { endpoint: sub.endpoint })).status).toBe(404);
  });

  it('unsubscribes and sends test reminders', async () => {
    const fetchSpy = vi.fn(async () => new Response(null, { status: 201 }));
    vi.stubGlobal('fetch', fetchSpy);
    const sub = subscription();
    await call('POST', '/subscriptions', { subscription: sub, time: '07:30', days: [6], tz: 'America/Toronto' });
    expect((await call('POST', '/test', { endpoint: sub.endpoint })).status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect((await call('DELETE', '/subscriptions', { endpoint: sub.endpoint })).status).toBe(200);
    expect((await call('POST', '/test', { endpoint: sub.endpoint })).status).toBe(404);
  });
});

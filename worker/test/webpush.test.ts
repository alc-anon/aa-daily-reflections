import { createECDH, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
// Reference implementation used by the `web-push` npm package.
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — no type definitions
import ece from 'http_ece';
import { b64urlDecode, b64urlEncode, buildPushRequest, encryptPayload, loadVapid, vapidJwt } from '../src/webpush';

async function makeVapid() {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { vapid: await loadVapid(JSON.stringify(jwk), 'mailto:test@example.com'), pair };
}

function makeReceiver() {
  const ecdh = createECDH('prime256v1');
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh, auth,
    sub: { p256dh: ecdh.getPublicKey().toString('base64url'), auth: auth.toString('base64url') },
  };
}

describe('encryptPayload', () => {
  it('produces aes128gcm that the reference implementation decrypts', async () => {
    const r = makeReceiver();
    const message = JSON.stringify({ lang: 'ja', note: 'こんにちは' });
    const body = await encryptPayload(r.sub, new TextEncoder().encode(message));
    const plain = ece.decrypt(Buffer.from(body), {
      version: 'aes128gcm', privateKey: r.ecdh, authSecret: r.auth,
    });
    expect(plain.toString('utf8')).toBe(message);
  });
});

describe('VAPID', () => {
  it('derives the public key and signs a verifiable JWT', async () => {
    const { vapid, pair } = await makeVapid();
    const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
    expect(vapid.publicKey).toBe(b64urlEncode(raw));

    const jwt = await vapidJwt(vapid, 'https://fcm.googleapis.com', Date.parse('2026-01-01T00:00:00Z'));
    const [h, c, s] = jwt.split('.');
    const ok = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' }, pair.publicKey, b64urlDecode(s), new TextEncoder().encode(h + '.' + c));
    expect(ok).toBe(true);
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(c)));
    expect(claims).toEqual({ aud: 'https://fcm.googleapis.com', exp: 1767225600 + 43200, sub: 'mailto:test@example.com' });
  });

  it('builds a push request with the required headers', async () => {
    const { vapid } = await makeVapid();
    const r = makeReceiver();
    const req = await buildPushRequest(
      { endpoint: 'https://push.example.com/abc', ...r.sub }, '{"lang":"en"}', vapid);
    expect(req.method).toBe('POST');
    expect(req.headers.get('Content-Encoding')).toBe('aes128gcm');
    expect(req.headers.get('TTL')).toBe('21600');
    expect(req.headers.get('Topic')).toBe('daily');
    expect(req.headers.get('Authorization')).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${vapid.publicKey}$`));
  });
});

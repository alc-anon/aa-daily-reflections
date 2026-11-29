// Generates a VAPID key pair for Web Push.
//   Private key (JWK) -> `npx wrangler secret put VAPID_PRIVATE_JWK`
// The public key is derived from it by the worker and served at
// GET /vapid-public-key, so the web app needs no extra configuration.
const { webcrypto } = await import('node:crypto');
const pair = await webcrypto.subtle.generateKey(
  { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const jwk = await webcrypto.subtle.exportKey('jwk', pair.privateKey);
const raw = new Uint8Array(await webcrypto.subtle.exportKey('raw', pair.publicKey));
const b64url = Buffer.from(raw).toString('base64url');
console.log('VAPID_PRIVATE_JWK (keep secret):');
console.log(JSON.stringify({ kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, d: jwk.d }));
console.log('\nPublic key (for reference):');
console.log(b64url);

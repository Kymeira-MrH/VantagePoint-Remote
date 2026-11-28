'use strict';
// Verifies the Cloudflare Access JWT (Cf-Access-Jwt-Assertion). Trusting only the email header would let
// anyone in if the engineer forgot to switch Access on, so the signature, audience, issuer and expiry are checked.

const CERT_CACHE_MS = 60 * 60 * 1000;

function decodePart(part) {
  return JSON.parse(Buffer.from(part, 'base64url').toString('utf8'));
}

async function importKey(jwk) {
  return crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
}

/**
 * @param {string|null} jwt
 * @param {{teamDomain: string, aud: string, getKeys: () => Promise<object[]>, now?: () => number}} opts
 * @returns {Promise<string|null>} lower-cased email, or null when not valid
 */
async function verifyAccessJwt(jwt, { teamDomain, aud, getKeys, now = Date.now }) {
  try {
    if (typeof jwt !== 'string') return null;
    const parts = jwt.split('.');
    if (parts.length !== 3) return null;
    const header = decodePart(parts[0]);
    const claims = decodePart(parts[1]);
    if (header.alg !== 'RS256' || typeof header.kid !== 'string') return null;
    const jwk = (await getKeys()).find((k) => k.kid === header.kid);
    if (!jwk) return null;
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', await importKey(jwk),
      Buffer.from(parts[2], 'base64url'), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!audiences.includes(aud)) return null;
    if (claims.iss !== `https://${teamDomain}`) return null;
    if (typeof claims.exp !== 'number' || claims.exp * 1000 <= now()) return null;
    return typeof claims.email === 'string' ? claims.email.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** Fetches and caches the team's signing keys. */
function createKeyFetcher(teamDomain, fetchFn = fetch) {
  let cache = { keys: [], at: 0 };
  return async function getKeys() {
    if (cache.keys.length && Date.now() - cache.at < CERT_CACHE_MS) return cache.keys;
    const res = await fetchFn(`https://${teamDomain}/cdn-cgi/access/certs`);
    if (!res.ok) throw new Error(`Access certs ${res.status}`);
    const { keys } = await res.json();
    cache = { keys: Array.isArray(keys) ? keys : [], at: Date.now() };
    return cache.keys;
  };
}

module.exports = { verifyAccessJwt, createKeyFetcher };

'use strict';
// Username + password sign-in for the engineer's admin page (no Cloudflare Access needed).
// The session cookie is "<expiry>.<HMAC-SHA256(password, expiry)>", so changing the password signs everyone out.

const COOKIE_NAME = 'vpr_admin';
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const enc = new TextEncoder();

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison of two strings via their SHA-256 digests. */
async function safeEqual(a, b) {
  const [da, db] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const x = new Uint8Array(da);
  const y = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** @returns {Promise<{value: string, header: string}>} */
async function makeSessionCookie(password, now = Date.now()) {
  const exp = now + SESSION_MS;
  const value = `${exp}.${await hmacHex(password, `vpr-session:${exp}`)}`;
  const header = `${COOKIE_NAME}=${value}; Path=/remote/admin; Max-Age=${SESSION_MS / 1000}; HttpOnly; Secure; SameSite=Strict`;
  return { value, header };
}

function clearSessionCookie() {
  return `${COOKIE_NAME}=; Path=/remote/admin; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

/** @returns {Promise<boolean>} true when the Cookie header holds a valid, unexpired session */
async function readSessionCookie(cookieHeader, password, now = Date.now()) {
  if (typeof cookieHeader !== 'string' || !password) return false;
  const found = cookieHeader.split(';').map((c) => c.trim()).find((c) => c.startsWith(`${COOKIE_NAME}=`));
  if (!found) return false;
  const [expText, sig] = found.slice(COOKIE_NAME.length + 1).split('.');
  const exp = Number(expText);
  if (!Number.isFinite(exp) || exp <= now || !sig) return false;
  return safeEqual(sig, await hmacHex(password, `vpr-session:${exp}`));
}

/** @param {{user?: string, password?: string}} given @param {{user: string, password: string}} expected */
async function checkCredentials(given, expected) {
  const user = typeof given.user === 'string' ? given.user.trim().toLowerCase() : '';
  const password = typeof given.password === 'string' ? given.password : '';
  if (!user || !password || !expected.password) return false;
  const [userOk, passOk] = await Promise.all([
    safeEqual(user, expected.user.trim().toLowerCase()),
    safeEqual(password, expected.password),
  ]);
  return userOk && passOk;
}

module.exports = { makeSessionCookie, readSessionCookie, clearSessionCookie, checkCredentials, COOKIE_NAME };

'use strict';

const MINUTE = 60 * 1000;
const FIFTEEN_MIN = 15 * MINUTE;

/** Expand an IPv6 address to 8 hextets; null when it is not IPv6. */
function ipv6Hextets(ip) {
  if (!ip.includes(':')) return null;
  const [head, tail = ''] = ip.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  if (ip.includes('::')) {
    const fill = 8 - a.length - b.length;
    if (fill < 0) return null;
    return [...a, ...Array(fill).fill('0'), ...b].map((h) => h.toLowerCase().replace(/^0+(?=.)/, ''));
  }
  return a.length === 8 ? a.map((h) => h.toLowerCase().replace(/^0+(?=.)/, '')) : null;
}

/** One counter per IPv4 address, or per IPv6 /64 (a single user usually controls a whole /64). */
function clientKey(ip) {
  const v6 = ipv6Hextets(String(ip));
  return v6 ? `${v6.slice(0, 4).join(':')}::/64` : String(ip);
}

/**
 * Blocks an address after too many wrong codes, and pauses code entry for everyone when wrong codes
 * pile up site-wide (stops guessing spread over many addresses).
 * @param {{max?: number, windowMs?: number, blockMs?: number, globalMax?: number,
 *   globalPauseMs?: number, now?: () => number}} [opts]
 */
function createLimiter({
  max = 5, windowMs = FIFTEEN_MIN, blockMs = FIFTEEN_MIN, globalMax = 30, globalPauseMs = 5 * MINUTE, now = Date.now,
} = {}) {
  let fails = new Map(); // key -> timestamps within window
  let blockedUntil = new Map(); // key -> time
  let globalFails = []; // timestamps within window, all addresses
  let pausedUntil = 0;

  function prune(t) {
    fails = new Map([...fails].map(([k, ts]) => [k, ts.filter((x) => t - x < windowMs)]).filter(([, ts]) => ts.length > 0));
    blockedUntil = new Map([...blockedUntil].filter(([, until]) => until > t));
    globalFails = globalFails.filter((x) => t - x < windowMs);
  }

  function isBlocked(ip) {
    const t = now();
    if (t < pausedUntil) return true;
    const until = blockedUntil.get(clientKey(ip));
    return until !== undefined && t < until;
  }

  function fail(ip) {
    const t = now();
    prune(t);
    const key = clientKey(ip);
    const next = [...(fails.get(key) || []), t];
    if (next.length >= max) {
      blockedUntil = new Map(blockedUntil).set(key, t + blockMs);
      fails = new Map(fails);
      fails.delete(key);
    } else {
      fails = new Map(fails).set(key, next);
    }
    globalFails = [...globalFails, t];
    if (globalFails.length >= globalMax) {
      pausedUntil = t + globalPauseMs;
      globalFails = [];
    }
  }

  return { isBlocked, fail };
}

module.exports = { createLimiter, clientKey };

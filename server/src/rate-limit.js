'use strict';

const FIFTEEN_MIN = 15 * 60 * 1000;

/**
 * Blocks an IP after too many wrong codes.
 * @param {{max?: number, windowMs?: number, blockMs?: number, now?: () => number}} [opts]
 */
function createLimiter({ max = 5, windowMs = FIFTEEN_MIN, blockMs = FIFTEEN_MIN, now = Date.now } = {}) {
  const fails = new Map(); // ip -> timestamps within window
  const blockedUntil = new Map(); // ip -> time

  function isBlocked(ip) {
    const until = blockedUntil.get(ip);
    if (until === undefined) return false;
    if (now() < until) return true;
    blockedUntil.delete(ip);
    return false;
  }

  function fail(ip) {
    const t = now();
    const recent = (fails.get(ip) || []).filter((x) => t - x < windowMs);
    const next = [...recent, t];
    if (next.length >= max) {
      blockedUntil.set(ip, t + blockMs);
      fails.delete(ip);
      return;
    }
    fails.set(ip, next);
  }

  return { isBlocked, fail };
}

module.exports = { createLimiter };

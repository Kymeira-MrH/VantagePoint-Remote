'use strict';
const crypto = require('node:crypto');

const CODE_SPACE = 1_000_000;
const CODE_LENGTH = 6;
const DEFAULT_TTL_MS = 15 * 60 * 1000;

/**
 * Single-use 6-digit codes the engineer reads to a client.
 * @param {{ttlMs?: number, now?: () => number}} [opts]
 */
function createCodeStore({ ttlMs = DEFAULT_TTL_MS, now = Date.now } = {}) {
  const live = new Map(); // code -> expiresAt

  function prune() {
    const t = now();
    for (const [code, expiresAt] of live) if (expiresAt <= t) live.delete(code);
  }

  function issue() {
    prune();
    if (live.size >= CODE_SPACE / 2) throw new Error('Too many live codes');
    let code;
    do {
      code = String(crypto.randomInt(0, CODE_SPACE)).padStart(CODE_LENGTH, '0');
    } while (live.has(code));
    const expiresAt = now() + ttlMs;
    live.set(code, expiresAt);
    return { code, expiresAt };
  }

  function redeem(input) {
    prune();
    if (typeof input !== 'string') return { ok: false };
    const code = input.replace(/\D/g, '');
    if (code.length !== CODE_LENGTH || !live.has(code)) return { ok: false };
    live.delete(code);
    return { ok: true };
  }

  return { issue, redeem };
}

module.exports = { createCodeStore };

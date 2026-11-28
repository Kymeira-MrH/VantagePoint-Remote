'use strict';
const crypto = require('node:crypto');

const CODE_SPACE = 1_000_000;
const CODE_LENGTH = 6;
const CODE_RE = /^\d{6}$/;
const DEFAULT_TTL_MS = 15 * 60 * 1000;

/**
 * Single-use 6-digit codes the engineer reads to a client.
 * `initial` restores saved [code, expiresAt] pairs; `onChange` receives them after every change,
 * so codes survive a restart of the hosting process.
 * @param {{ttlMs?: number, now?: () => number, initial?: Array<[string, number]>,
 *   onChange?: (entries: Array<[string, number]>) => void}} [opts]
 */
function createCodeStore({ ttlMs = DEFAULT_TTL_MS, now = Date.now, initial = [], onChange = () => {} } = {}) {
  const t0 = now();
  let live = new Map(
    (Array.isArray(initial) ? initial : [])
      .filter((e) => Array.isArray(e) && CODE_RE.test(e[0]) && typeof e[1] === 'number' && e[1] > t0),
  );

  const save = () => onChange([...live.entries()]);

  function prune() {
    const t = now();
    const next = new Map([...live].filter(([, expiresAt]) => expiresAt > t));
    const changed = next.size !== live.size;
    live = next;
    return changed;
  }

  function issue() {
    prune();
    if (live.size >= CODE_SPACE / 2) throw new Error('Too many live codes');
    let code;
    do {
      code = String(crypto.randomInt(0, CODE_SPACE)).padStart(CODE_LENGTH, '0');
    } while (live.has(code));
    const expiresAt = now() + ttlMs;
    live = new Map(live).set(code, expiresAt);
    save();
    return { code, expiresAt };
  }

  function redeem(input) {
    const pruned = prune();
    const code = typeof input === 'string' ? input.replace(/\D/g, '') : '';
    if (code.length !== CODE_LENGTH || !live.has(code)) {
      if (pruned) save();
      return { ok: false };
    }
    const next = new Map(live);
    next.delete(code);
    live = next;
    save();
    return { ok: true };
  }

  return { issue, redeem };
}

module.exports = { createCodeStore };

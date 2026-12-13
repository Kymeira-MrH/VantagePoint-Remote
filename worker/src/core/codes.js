'use strict';
const crypto = require('node:crypto');

const CODE_SPACE = 1_000_000;
const CODE_LENGTH = 6;
const CODE_RE = /^\d{6}$/;
const DEFAULT_TTL_MS = 15 * 60 * 1000;
const REF_RE = /^[A-Za-z0-9_-]{1,64}$/; // who the code is for (e.g. a VP Admin client id)

/**
 * Single-use 6-digit codes the engineer reads to a client.
 * `initial` restores saved [code, expiresAt, ref?] entries; `onChange` receives them after every change,
 * so codes survive a restart of the hosting process. A code may carry a `ref` (who it is for).
 * @param {{ttlMs?: number, now?: () => number, initial?: Array<Array>,
 *   onChange?: (entries: Array<Array>) => void}} [opts]
 */
function createCodeStore({ ttlMs = DEFAULT_TTL_MS, now = Date.now, initial = [], onChange = () => {} } = {}) {
  const t0 = now();
  let live = new Map(
    (Array.isArray(initial) ? initial : [])
      .filter((e) => Array.isArray(e) && CODE_RE.test(e[0]) && typeof e[1] === 'number' && e[1] > t0)
      .map(([code, expiresAt, ref]) => [code, { expiresAt, ref: REF_RE.test(ref ?? '') ? ref : null }]),
  );

  const save = () => onChange([...live].map(([code, v]) => (v.ref ? [code, v.expiresAt, v.ref] : [code, v.expiresAt])));

  function prune() {
    const t = now();
    const next = new Map([...live].filter(([, v]) => v.expiresAt > t));
    const changed = next.size !== live.size;
    live = next;
    return changed;
  }

  function issue(ref = null) {
    if (ref !== null && !REF_RE.test(String(ref))) throw new Error('Bad ref');
    prune();
    if (live.size >= CODE_SPACE / 2) throw new Error('Too many live codes');
    let code;
    do {
      code = String(crypto.randomInt(0, CODE_SPACE)).padStart(CODE_LENGTH, '0');
    } while (live.has(code));
    const expiresAt = now() + ttlMs;
    live = new Map(live).set(code, { expiresAt, ref });
    save();
    return ref ? { code, expiresAt, ref } : { code, expiresAt };
  }

  function redeem(input) {
    const pruned = prune();
    const code = typeof input === 'string' ? input.replace(/\D/g, '') : '';
    if (code.length !== CODE_LENGTH || !live.has(code)) {
      if (pruned) save();
      return { ok: false };
    }
    const { ref } = live.get(code);
    const next = new Map(live);
    next.delete(code);
    live = next;
    save();
    return ref ? { ok: true, ref } : { ok: true };
  }

  return { issue, redeem };
}

module.exports = { createCodeStore, REF_RE };

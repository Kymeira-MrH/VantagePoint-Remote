'use strict';
const crypto = require('node:crypto');

const TWO_HOURS = 2 * 60 * 60 * 1000;
const MAX_FIELD = 128;
const TOKEN_RE = /^[A-Za-z0-9_-]{22}$/; // 16 random bytes, base64url: short enough for the RustDesk file name
const FIELDS = Object.freeze({ id: 'rustdeskId', hostname: 'hostname', username: 'username', os: 'os' });

function cleanField(value) {
  return typeof value === 'string' && value !== '' ? value.slice(0, MAX_FIELD) : undefined;
}

/** Fields RustDesk reported that we keep; everything else in the body is ignored. */
function pickReported(body) {
  const out = {};
  if (!body || typeof body !== 'object') return out;
  for (const [from, to] of Object.entries(FIELDS)) {
    const v = cleanField(body[from]);
    if (v !== undefined) out[to] = v;
  }
  return out;
}

function restoreKept(list) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((s) => s && typeof s.token === 'string' && TOKEN_RE.test(s.token) && s.mode === 'keep')
    .map((s) => Object.freeze({ ...s, expiresAt: null, askingUntil: Number(s.askingUntil) || 0 }));
}

/**
 * Remote support sessions, storage-agnostic. Kept clients are handed to onKeptChange for the
 * caller to persist; events go to onLog. A session is "asking for help" while askingUntil > now.
 * @param {{now?: () => number, onceTtlMs?: number, askTtlMs?: number, kept?: object[],
 *   onKeptChange?: (list: object[]) => void, onLog?: (line: object) => void}} opts
 */
function createSessionCore({
  now = Date.now, onceTtlMs = TWO_HOURS, askTtlMs = TWO_HOURS, kept = [],
  onKeptChange = () => {}, onLog = () => {},
} = {}) {
  let sessions = new Map(restoreKept(kept).map((s) => [s.token, s]));

  function log(event, s, extra = {}) {
    onLog({ t: new Date(now()).toISOString(), event, token8: s.token.slice(0, 8), mode: s.mode, ...extra });
  }

  function keptChanged() {
    onKeptChange([...sessions.values()].filter((s) => s.mode === 'keep').map((s) => ({ ...s })));
  }

  function put(s) {
    sessions = new Map(sessions).set(s.token, s);
  }

  function expireOld() {
    const t = now();
    const next = new Map();
    for (const [token, s] of sessions) {
      if (s.expiresAt !== null && s.expiresAt <= t) log('expired', s);
      else next.set(token, s);
    }
    sessions = next;
  }

  function create(mode) {
    if (mode !== 'once' && mode !== 'keep') throw new Error(`unknown mode: ${mode}`);
    const t = now();
    const expiresAt = mode === 'once' ? t + onceTtlMs : null;
    const s = Object.freeze({
      token: crypto.randomBytes(16).toString('base64url'),
      mode,
      createdAt: t,
      expiresAt,
      askingUntil: mode === 'once' ? expiresAt : t + askTtlMs,
    });
    put(s);
    log('created', s);
    if (mode === 'keep') keptChanged();
    return { ...s };
  }

  function get(token) {
    expireOld();
    const s = sessions.get(token);
    return s ? { ...s } : undefined;
  }

  function report(token, kind, body) {
    expireOld();
    const s = sessions.get(token);
    if (!s || (kind !== 'sysinfo' && kind !== 'heartbeat')) return false;
    const updated = Object.freeze({ ...s, ...pickReported(body), lastSeen: now() });
    put(updated);
    if (s.lastSeen === undefined) log('first-report', updated, { hostname: updated.hostname, rustdeskId: updated.rustdeskId });
    const identityChanged = updated.hostname !== s.hostname || updated.rustdeskId !== s.rustdeskId;
    if (updated.mode === 'keep' && (s.lastSeen === undefined || identityChanged)) keptChanged();
    return true;
  }

  /** A kept client entered a valid code: show them as asking for help. */
  function ask(token) {
    expireOld();
    const s = sessions.get(token);
    if (!s || s.mode !== 'keep') return false;
    const updated = Object.freeze({ ...s, askingUntil: now() + askTtlMs });
    put(updated);
    log('asked', updated, { hostname: updated.hostname });
    keptChanged();
    return true;
  }

  function list({ askingOnly = false } = {}) {
    expireOld();
    const t = now();
    return [...sessions.values()]
      .filter((s) => !askingOnly || s.askingUntil > t)
      .map((s) => ({ ...s }))
      .sort((a, b) => (b.lastSeen ?? b.createdAt) - (a.lastSeen ?? a.createdAt));
  }

  function remove(token) {
    expireOld();
    const s = sessions.get(token);
    if (!s) return false;
    const next = new Map(sessions);
    next.delete(token);
    sessions = next;
    log('removed', s);
    if (s.mode === 'keep') keptChanged();
    return true;
  }

  return { create, get, report, ask, list, remove };
}

module.exports = { createSessionCore, TOKEN_RE };

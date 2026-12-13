'use strict';
const crypto = require('node:crypto');
const { REF_RE } = require('./codes.js');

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

const LABEL_MAX = 60;

function restoreSaved(list, t) {
  if (!Array.isArray(list)) return [];
  return list
    .filter((s) => s && typeof s.token === 'string' && TOKEN_RE.test(s.token))
    .filter((s) => s.mode === 'keep' || (s.mode === 'once' && typeof s.expiresAt === 'number' && s.expiresAt > t))
    .map((s) => Object.freeze({
      ...s,
      expiresAt: s.mode === 'keep' ? null : s.expiresAt,
      askingUntil: Number(s.askingUntil) || 0,
    }));
}

/**
 * Remote support sessions, storage-agnostic. All live sessions (kept and use-once) are handed to
 * onSave for the caller to persist, so a restart loses nothing; events go to onLog.
 * A session is "asking for help" while askingUntil > now.
 * @param {{now?: () => number, onceTtlMs?: number, askTtlMs?: number, saved?: object[],
 *   onSave?: (list: object[]) => void, onLog?: (line: object) => void}} opts
 */
function createSessionCore({
  now = Date.now, onceTtlMs = TWO_HOURS, askTtlMs = TWO_HOURS, saved = [],
  onSave = () => {}, onLog = () => {},
} = {}) {
  let sessions = new Map(restoreSaved(saved, now()).map((s) => [s.token, s]));

  function log(event, s, extra = {}) {
    onLog({ t: new Date(now()).toISOString(), event, token8: s.token.slice(0, 8), mode: s.mode, ...extra });
  }

  function saveAll() {
    onSave([...sessions.values()].map((s) => ({ ...s })));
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
    const changed = next.size !== sessions.size;
    sessions = next;
    if (changed) saveAll();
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
    saveAll();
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
    if (s.lastSeen === undefined || identityChanged) saveAll();
    return true;
  }

  /**
   * A returning client entered a valid code: show their earlier session as asking for help again.
   * Kept sessions are asked for askTtlMs; a still-valid use-once session is also extended, so a RustDesk
   * that is already open on their PC (reporting to that session) appears on the engineer's page.
   */
  function ask(token) {
    expireOld();
    const s = sessions.get(token);
    if (!s) return false;
    const t = now();
    const updated = Object.freeze(s.mode === 'keep'
      ? { ...s, askingUntil: t + askTtlMs }
      : { ...s, expiresAt: t + onceTtlMs, askingUntil: t + onceTtlMs });
    put(updated);
    log('asked', updated, { hostname: updated.hostname });
    saveAll();
    return true;
  }

  /**
   * An installed VP Remote reports by its RustDesk ID (no session token). Only PCs already on file are
   * updated; an unknown ID never creates an entry. Returns how many sessions were updated.
   */
  function reportById(rustdeskId, kind, body) {
    expireOld();
    if (typeof rustdeskId !== 'string' || rustdeskId === '' || (kind !== 'sysinfo' && kind !== 'heartbeat')) return 0;
    let count = 0;
    let identityChanged = false;
    for (const s of [...sessions.values()]) {
      if (s.rustdeskId !== rustdeskId) continue;
      const fields = pickReported(body);
      delete fields.rustdeskId;
      const updated = Object.freeze({ ...s, ...fields, lastSeen: now() });
      if (updated.hostname !== s.hostname) identityChanged = true;
      put(updated);
      count += 1;
    }
    if (identityChanged) saveAll();
    return count;
  }

  /** The engineer finished helping: stop showing this client as asking for help (client stays on file). */
  function done(token) {
    expireOld();
    const s = sessions.get(token);
    if (!s) return false;
    const updated = Object.freeze({ ...s, askingUntil: 0 });
    put(updated);
    log('done', updated, { hostname: updated.hostname });
    saveAll();
    return true;
  }

  /** The client typed the ID shown in their RustDesk window (when automatic reporting is not possible). */
  function identify(token, rustdeskId) {
    expireOld();
    const s = sessions.get(token);
    if (!s) return false;
    const updated = Object.freeze({ ...s, rustdeskId, lastSeen: now() });
    put(updated);
    log('identified', updated, { hostname: updated.hostname, rustdeskId });
    saveAll();
    return true;
  }

  /** Say who this PC belongs to (e.g. a VP Admin client id); null clears it. */
  function setRef(token, ref) {
    expireOld();
    const s = sessions.get(token);
    if (!s || (ref !== null && !REF_RE.test(String(ref)))) return false;
    const updated = Object.freeze({ ...s, clientRef: ref });
    put(updated);
    saveAll();
    return true;
  }

  /** The engineer puts a PC back by its RustDesk ID (its installed app then reports to this entry). */
  function addKnown(rustdeskId, label) {
    const id = String(rustdeskId ?? '').replace(/\D/g, '');
    if (!/^\d{9,10}$/.test(id)) return null;
    expireOld();
    const existing = [...sessions.values()].find((s) => s.mode === 'keep' && s.rustdeskId === id);
    const s = existing ?? create('keep');
    if (!existing) put(Object.freeze({ ...sessions.get(s.token), rustdeskId: id }));
    if (!setLabel(s.token, label)) saveAll();
    return sessions.get(s.token);
  }

  /** Give a PC a name the engineer recognises (e.g. "Svetlana's laptop"); '' or null clears it. */
  function setLabel(token, label) {
    expireOld();
    const s = sessions.get(token);
    const text = label == null ? '' : String(label).trim();
    if (!s || text.length > LABEL_MAX || /[\u0000-\u001f\u007f]/.test(text)) return false;
    put(Object.freeze({ ...s, label: text || null }));
    saveAll();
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
    saveAll();
    return true;
  }

  return { create, get, report, reportById, ask, done, identify, setRef, setLabel, addKnown, list, remove };
}

module.exports = { createSessionCore, TOKEN_RE };

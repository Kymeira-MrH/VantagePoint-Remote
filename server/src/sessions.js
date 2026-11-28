'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const TWO_HOURS = 2 * 60 * 60 * 1000;
const MAX_FIELD = 128;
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

function readKept(file) {
  try {
    const list = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(list) ? list.filter((s) => s && typeof s.token === 'string' && s.mode === 'keep') : [];
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw new Error(`kept.json unreadable: ${err.message}`);
  }
}

/**
 * Remote support sessions. Use-once sessions live in memory for onceTtlMs;
 * kept clients persist in <dataDir>/kept.json. Events go to <dataDir>/sessions.log.
 * @param {{dataDir: string, now?: () => number, onceTtlMs?: number}} opts
 */
function createSessionStore({ dataDir, now = Date.now, onceTtlMs = TWO_HOURS }) {
  fs.mkdirSync(dataDir, { recursive: true });
  const keptFile = path.join(dataDir, 'kept.json');
  const logFile = path.join(dataDir, 'sessions.log');
  let sessions = new Map(readKept(keptFile).map((s) => [s.token, Object.freeze({ ...s })]));

  function log(event, s, extra = {}) {
    const line = { t: new Date(now()).toISOString(), event, token8: s.token.slice(0, 8), mode: s.mode, ...extra };
    fs.appendFileSync(logFile, `${JSON.stringify(line)}\n`);
  }

  function saveKept() {
    const kept = [...sessions.values()].filter((s) => s.mode === 'keep');
    const tmp = `${keptFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(kept, null, 2));
    fs.renameSync(tmp, keptFile);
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
    const s = Object.freeze({
      token: crypto.randomBytes(32).toString('hex'),
      mode,
      createdAt: t,
      expiresAt: mode === 'once' ? t + onceTtlMs : null,
    });
    sessions = new Map(sessions).set(s.token, s);
    log('created', s);
    if (mode === 'keep') saveKept();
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
    sessions = new Map(sessions).set(token, updated);
    if (s.lastSeen === undefined) log('first-report', updated, { hostname: updated.hostname, rustdeskId: updated.rustdeskId });
    const identityChanged = updated.hostname !== s.hostname || updated.rustdeskId !== s.rustdeskId;
    if (updated.mode === 'keep' && (s.lastSeen === undefined || identityChanged)) saveKept();
    return true;
  }

  function list() {
    expireOld();
    return [...sessions.values()]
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
    if (s.mode === 'keep') saveKept();
    return true;
  }

  return { create, get, report, list, remove };
}

module.exports = { createSessionStore };

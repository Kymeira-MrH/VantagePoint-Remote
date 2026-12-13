'use strict';
const { encodeRustdeskName } = require('./core/rustdesk-name');
const { isOpenNow } = require('./settings');

const PREFIX = '/api/remote';
const BODY_LIMIT = 16384;
const MSG = Object.freeze({
  badCode: 'Code not valid. Check the 6 digits with your engineer.',
  tooMany: 'Too many tries. Please wait 15 minutes or ring your engineer.',
  badMode: 'Choose Use once or Keep on this PC.',
});
const REPORT_PREFIX = '/r'; // short: it is inside the RustDesk file name
const { TOKEN_RE } = require('./core/sessions');
const REPORT_RE = /^\/r\/([A-Za-z0-9_-]{22})\/api\/(sysinfo|heartbeat|sysinfo_ver|audit\/conn)$/;
const RUSTDESK_ID_RE = /^\d{9,10}$/;
// Installed VP Remote reports at the api root by its RustDesk ID (api-server is built into the app).
const ROOT_REPORT_RE = /^\/api\/(sysinfo|heartbeat|sysinfo_ver|audit\/conn)$/;
const DOWNLOAD_RE = /^\/download\/([^/]+)$/;

// RustDesk skips re-uploading sysinfo when this matches what it stored, so make it differ per instance.
// Created on first use: Workers forbid random values at global scope.
let sysinfoVer = null;
const getSysinfoVer = () => (sysinfoVer ||= crypto.randomUUID());

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(status, obj, headers = {}) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  });
}

/** Reads at most BODY_LIMIT bytes; refuses larger bodies without buffering them. */
async function readCapped(request) {
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > BODY_LIMIT) throw new HttpError(413, 'Request too large');
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > BODY_LIMIT) {
      await reader.cancel().catch(() => {});
      throw new HttpError(413, 'Request too large');
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks.map((c) => Buffer.from(c))));
}

async function readJson(request) {
  const text = await readCapped(request);
  if (text.trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
}

function corsHeaders(request, settings) {
  const origin = request.headers.get('origin');
  if (!origin || !settings.allowedOrigins.includes(origin)) return {};
  return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
}

function clientIp(request) {
  return request.headers.get('cf-connecting-ip') || 'unknown';
}

const RUNNING_MS = 45000; // the app reports about every 15 s
const isRunning = (s) => typeof s.lastSeen === 'number' && Date.now() - s.lastSeen < RUNNING_MS;

async function postCode(request, { settings, hub }, cors) {
  const ip = clientIp(request);
  if (hub.limiter.isBlocked(ip)) return json(429, { error: MSG.tooMany }, cors);
  const body = await readJson(request);
  if (body.mode !== 'once' && body.mode !== 'keep') return json(400, { error: MSG.badMode }, cors);
  const redeemed = hub.codes.redeem(body.code);
  if (!redeemed.ok) {
    hub.limiter.fail(ip);
    return json(400, { error: MSG.badCode }, cors);
  }
  // A code made for a client files this PC under that client.
  const tag = (t) => { if (redeemed.ref) hub.sessions.setRef(t, redeemed.ref); };
  const token = (v) => (typeof v === 'string' && TOKEN_RE.test(v) ? v : null);
  // Known PC = kept entry with a RustDesk ID. "All done, nothing to download" only while its app is
  // actually running (reported recently). Installed but not running: ask them to start it from the
  // Start menu, with the app again (SAME entry) only as a fallback.
  for (const t of [token(body.keepToken), token(body.lastToken)]) {
    const s = t ? hub.sessions.get(t) : undefined;
    if (!s || s.mode !== 'keep' || !hub.sessions.ask(t)) continue;
    tag(t);
    if (s.rustdeskId && isRunning(s)) return json(200, { open: true, keepToken: t }, cors);
    if (s.rustdeskId) return json(200, { start: true, download: `${PREFIX}/download/${t}`, keepToken: t, lastToken: t }, cors);
    if (t === token(body.keepToken)) {
      return json(200, { download: `${PREFIX}/download/${t}`, keepToken: t, lastToken: t }, cors);
    }
  }
  // A use-once app still open on their PC reports to their previous session: flag that one too.
  if (token(body.lastToken)) hub.sessions.ask(token(body.lastToken));
  const session = hub.sessions.create(body.mode);
  tag(session.token);
  const download = `${PREFIX}/download/${session.token}`;
  return json(200, body.mode === 'keep'
    ? { download, keepToken: session.token, lastToken: session.token }
    : { download, lastToken: session.token }, cors);
}

/** Downloads are opened by the browser, so failures must be a page the client can read and leave. */
function downloadErrorPage(status, message) {
  const html = `<!doctype html><html lang="en-GB"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Remote support</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#1a1816;color:#ece7de;font:16px/1.5 system-ui,sans-serif;padding:16px}
main{max-width:420px}a{color:#f5b335}</style></head>
<body><main><h1>Download not available</h1><p>${message}</p><p><a href="#" onclick="history.back();return false">Go back</a></p></main></body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function download(token, { settings, hub, getExe }) {
  if (!TOKEN_RE.test(token) || !hub.sessions.get(token)) {
    return downloadErrorPage(404, 'This download link has expired. Please ring your engineer for a new code.');
  }
  const exe = await getExe();
  if (!exe) return downloadErrorPage(503, 'The download is not available right now. Please ring your engineer.');
  const name = encodeRustdeskName(`${settings.publicBaseUrl}${REPORT_PREFIX}/${token}`, settings.appFilePrefix);
  return new Response(exe.body, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.microsoft.portable-executable',
      'Content-Disposition': `attachment; filename="${name}"`,
      'Content-Length': String(exe.size),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

async function report(request, hub, token, kind) {
  if (kind === 'sysinfo_ver') return new Response(getSysinfoVer(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  if (kind === 'audit/conn') return json(200, {}); // RustDesk connection events: acknowledged
  const body = await readJson(request).catch(() => ({}));
  // A forgotten or expired entry: the app keeps reporting to its old address, so match it to a
  // saved PC by RustDesk ID instead (an unknown ID changes nothing).
  if (!hub.sessions.get(token)) {
    hub.sessions.reportById(typeof body.id === 'string' ? body.id : String(body.id || ''), kind, body);
    return json(200, {});
  }
  hub.sessions.report(token, kind, body);
  return json(200, {});
}

async function reportRoot(request, hub, kind) {
  if (kind === 'sysinfo_ver') return new Response(getSysinfoVer(), { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  if (kind === 'audit/conn') return json(200, {});
  const body = await readJson(request).catch(() => ({}));
  const id = typeof body.id === 'string' ? body.id : String(body.id || '');
  hub.sessions.reportById(id, kind, body);
  return json(200, {});
}

/** The client typed the ID from their RustDesk window: attach it to their session. */
async function claim(request, { hub }, cors) {
  const body = await readJson(request);
  const token = typeof body.token === 'string' && TOKEN_RE.test(body.token) ? body.token : null;
  const id = String(body.id || '').replace(/\D/g, '');
  if (!RUSTDESK_ID_RE.test(id)) return json(400, { error: 'That does not look like a RustDesk ID. It is the 9 or 10 digits under "ID" in RustDesk.' }, cors);
  if (!token || !hub.sessions.identify(token, id)) return json(404, { error: 'Session not found. Please ask your engineer for a new code.' }, cors);
  return json(200, { ok: true }, cors);
}

function status(settings, cors) {
  return json(200, {
    open: isOpenNow(settings.hours),
    engineer: { ...settings.engineer },
    brand: { ...settings.brand },
    poweredBy: settings.poweredBy,
    website: settings.allowedOrigins[0],
    appName: settings.appName,
  }, cors);
}

async function route(request, deps) {
  const { settings, hub } = deps;
  const cors = corsHeaders(request, settings);
  const fullPath = new URL(request.url).pathname;
  const method = request.method;
  const root = ROOT_REPORT_RE.exec(fullPath);
  if (method === 'POST' && root) return reportRoot(request, hub, root[1]);
  const rp = REPORT_RE.exec(fullPath);
  if (method === 'POST' && rp) return report(request, hub, rp[1], rp[2]);
  if (!fullPath.startsWith(`${PREFIX}/`)) return json(404, { error: 'Not found' }, cors);
  const path = fullPath.slice(PREFIX.length);
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: { ...cors, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' } });
  }
  if (method === 'GET' && path === '/status') return status(settings, cors);
  if (method === 'POST' && path === '/claim') return claim(request, deps, cors);
  if (method === 'POST' && path === '/code') return postCode(request, deps, cors);
  const dl = DOWNLOAD_RE.exec(path);
  if (method === 'GET' && dl) return download(dl[1], deps);
  return json(404, { error: 'Not found' }, cors);
}

/**
 * Public routes under /api/remote for the website box, downloads and RustDesk reports.
 * @param {Request} request
 * @param {{settings: object, hub: {codes: object, limiter: object, sessions: object},
 *   getExe: () => Promise<{body: ReadableStream, size: number} | null>}} deps
 * @returns {Promise<Response>}
 */
async function handlePublic(request, deps) {
  try {
    return await route(request, deps);
  } catch (err) {
    const cors = corsHeaders(request, deps.settings);
    if (err instanceof HttpError) return json(err.status, { error: err.message }, cors);
    console.error('handlePublic error', err);
    return json(500, { error: 'Server error' }, cors);
  }
}

/** The bare remote address has no page of its own: send visitors to the engineer's website. */
function homeRedirect(settings) {
  return new Response(null, { status: 302, headers: { Location: settings.allowedOrigins[0], 'Cache-Control': 'no-store' } });
}

module.exports = { handlePublic, homeRedirect, PREFIX, REPORT_PREFIX };

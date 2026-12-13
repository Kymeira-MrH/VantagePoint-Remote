'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { handlePublic } = require('../src/public');
const { readSettings } = require('../src/settings');
const { createCodeStore } = require('../src/core/codes');
const { createLimiter } = require('../src/core/rate-limit');
const { createSessionCore } = require('../src/core/sessions');
const { decodeRustdeskName } = require('../src/core/rustdesk-name');

const BASE = 'https://remote.example.com';
const EXE = new TextEncoder().encode('MZ-fake-rustdesk');
const SETTINGS = readSettings({
  PUBLIC_BASE_URL: BASE, ALLOWED_ORIGINS: 'https://www.example.com', ENGINEER_NAME: 'Ashley',
  ENGINEER_PHONE: '01234 567890', BRAND_TITLE: 'Boondock Remote Support', HOURS: '0-6 00:00-23:59',
  ADMIN_EMAILS: 'a@example.com', RUSTDESK_SHA256: 'x', ACCESS_TEAM_DOMAIN: 't.cloudflareaccess.com', ACCESS_AUD: 'a',
});

function setup({ exe = true } = {}) {
  const hub = { codes: createCodeStore(), limiter: createLimiter(), sessions: createSessionCore() };
  const getExe = async () => (exe ? { body: new Blob([EXE]).stream(), size: EXE.length } : null);
  const call = (path, init = {}) => handlePublic(new Request(`${BASE}${path}`, init), { settings: SETTINGS, hub, getExe });
  const postJson = (path, body, headers = {}) => call(path, {
    method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': '203.0.113.1', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  return { hub, call, postJson };
}

test('status shape', async () => {
  const { call } = setup();
  const res = await call('/api/remote/status');
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    open: true,
    engineer: { name: 'Ashley', phone: '01234 567890' },
    brand: { title: 'Boondock Remote Support', logoUrl: '', accent: '#f5b335', theme: 'amber' },
    poweredBy: true,
    website: 'https://www.example.com',
    appName: 'RustDesk',
  });
});

test('good code (once) returns a download whose file reports to this session', async () => {
  const { hub, call, postJson } = setup();
  const res = await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'once' });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.match(body.download, /^\/api\/remote\/download\/[A-Za-z0-9_-]{22}$/);
  assert.equal(body.keepToken, undefined);
  const token = body.download.split('/').pop();
  const dl = await call(body.download);
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get('content-type'), 'application/vnd.microsoft.portable-executable');
  const name = /filename="([^"]+)"/.exec(dl.headers.get('content-disposition'))[1];
  assert.equal(decodeRustdeskName(name).api, `${BASE}/r/${token}`);
  assert.deepEqual(new Uint8Array(await dl.arrayBuffer()), EXE);
});

test('keep mode returns the keep token with the download', async () => {
  const { hub, postJson } = setup();
  const body = await (await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'keep' })).json();
  assert.equal(body.keepToken, body.download.split('/').pop());
  assert.equal(hub.sessions.get(body.keepToken).mode, 'keep');
});

test('returning kept client with a valid code: no download, asking for help', async () => {
  const { hub, postJson } = setup();
  const kept = hub.sessions.create('keep');
  hub.sessions.report(kept.token, 'heartbeat', { id: '452258284' }); // its app is running
  const res = await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'keep', keepToken: kept.token });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { open: true, keepToken: kept.token });
  assert.ok(hub.sessions.list({ askingOnly: true }).some((s) => s.token === kept.token));
});

test('returning kept client with a wrong code is refused', async () => {
  const { hub, postJson } = setup();
  const kept = hub.sessions.create('keep');
  const res = await postJson('/api/remote/code', { code: '000000', mode: 'keep', keepToken: kept.token });
  assert.equal(res.status, 400);
});

test('removed keep token is treated as a new client (download offered)', async () => {
  const { hub, postJson } = setup();
  const kept = hub.sessions.create('keep');
  hub.sessions.remove(kept.token);
  const body = await (await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'keep', keepToken: kept.token })).json();
  assert.match(body.download, /^\/api\/remote\/download\//);
  assert.notEqual(body.keepToken, kept.token);
});

test('download works twice for the same token (browser retry)', async () => {
  const { hub, call } = setup();
  const s = hub.sessions.create('once');
  assert.equal((await call(`/api/remote/download/${s.token}`)).status, 200);
  assert.equal((await call(`/api/remote/download/${s.token}`)).status, 200);
});

test('unknown download token 404; missing exe 503', async () => {
  const a = setup();
  assert.equal((await a.call(`/api/remote/download/${'Abc_-0123456789xyzABCD'}`)).status, 404);
  const b = setup({ exe: false });
  const s = b.hub.sessions.create('once');
  assert.equal((await b.call(`/api/remote/download/${s.token}`)).status, 503);
});

test('wrong code 400 and 6th wrong from same IP 429', async () => {
  const { hub, postJson } = setup();
  for (let i = 0; i < 5; i++) {
    const res = await postJson('/api/remote/code', { code: '000000', mode: 'once' });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'Code not valid. Check the 6 digits with your engineer.');
  }
  const blocked = await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'once' });
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).error, 'Too many tries. Please wait 15 minutes or ring your engineer.');
  const other = await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'once' }, { 'cf-connecting-ip': '203.0.113.2' });
  assert.equal(other.status, 200);
});

test('bad mode, invalid JSON and oversize body are rejected', async () => {
  const { hub, postJson } = setup();
  assert.equal((await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'forever' })).status, 400);
  assert.equal((await postJson('/api/remote/code', '{not json')).status, 400);
  assert.equal((await postJson('/api/remote/code', JSON.stringify({ code: '1'.repeat(17000) }))).status, 413);
});

test('RustDesk reports attach to the session; unknown token still 200 {}', async () => {
  const { hub, postJson } = setup();
  const s = hub.sessions.create('once');
  const res = await postJson(`/r/${s.token}/api/sysinfo`, { id: '123456789', hostname: 'TEST-PC' });
  assert.deepEqual(await res.json(), {});
  assert.equal(hub.sessions.get(s.token).hostname, 'TEST-PC');
  const unk = await postJson(`/r/${'Zbc_-0123456789xyzABCD'}/api/heartbeat`, { id: '1' });
  assert.equal(unk.status, 200);
  assert.deepEqual(await unk.json(), {});
});

test('sysinfo_ver returns a non-empty value', async () => {
  const { hub, postJson } = setup();
  const s = hub.sessions.create('once');
  const text = await (await postJson(`/r/${s.token}/api/sysinfo_ver`, '')).text();
  assert.ok(text.length > 0 && text !== '{}');
});

test('CORS only for allowed origins; preflight 204', async () => {
  const { call } = setup();
  const good = await call('/api/remote/status', { headers: { origin: 'https://www.example.com' } });
  assert.equal(good.headers.get('access-control-allow-origin'), 'https://www.example.com');
  const bad = await call('/api/remote/status', { headers: { origin: 'https://evil.example' } });
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
  const pre = await call('/api/remote/code', { method: 'OPTIONS', headers: { origin: 'https://www.example.com' } });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-methods'), /POST/);
});

test('anything else is 404', async () => {
  const { call } = setup();
  assert.equal((await call('/api/remote/new-code', { method: 'POST' })).status, 404);
  assert.equal((await call('/api/remote/sessions')).status, 404);
});

test('a body declared over 16 KB is refused before reading', async () => {
  const { call } = setup();
  let read = false;
  const body = new ReadableStream({ pull(c) { read = true; c.enqueue(new Uint8Array(1024)); c.close(); } }, { highWaterMark: 0 });
  const res = await call('/api/remote/code', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': '200000000' }, body, duplex: 'half' });
  assert.equal(res.status, 413);
  assert.equal(read, false);
});

test('an undeclared oversize body is cut off at the limit', async () => {
  const { call } = setup();
  let sent = 0;
  const body = new ReadableStream({ pull(c) { sent += 65536; if (sent > 10_000_000) { c.close(); return; } c.enqueue(new Uint8Array(65536)); } });
  const res = await call('/api/remote/code', { method: 'POST', headers: { 'content-type': 'application/json' }, body, duplex: 'half' });
  assert.equal(res.status, 413);
  assert.ok(sent < 1_000_000, `read ${sent} bytes`);
});

test('a report to a forgotten entry counts for the saved PC with the same RustDesk ID', async () => {
  const { hub, call } = setup();
  const saved = hub.sessions.addKnown('452258284', "Svetlana's laptop");
  const post = (path, body) => call(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const res = await post('/r/Qbc_-0123456789xyzABCD/api/heartbeat', { id: '452258284' });
  assert.equal(res.status, 200);
  assert.ok(hub.sessions.get(saved.token).lastSeen > 0, 'saved PC is now seen');
  await post('/r/Qbc_-0123456789xyzABCD/api/heartbeat', { id: '999999999' });
  assert.equal(hub.sessions.list().length, 1, 'an unknown ID creates nothing');
});

test('a failed download shows a readable page, not raw JSON', async () => {
  const a = setup();
  const res = await a.call('/api/remote/download/Abc_-0123456789xyzABCD');
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /text\/html/);
  const html = await res.text();
  assert.match(html, /ring your engineer/i);
  assert.match(html, /history\.back\(\)/);
  const b = setup({ exe: false });
  const s = b.hub.sessions.create('once');
  const res2 = await b.call(`/api/remote/download/${s.token}`);
  assert.equal(res2.status, 503);
  assert.match(res2.headers.get('content-type'), /text\/html/);
});

test('the bare address forwards visitors to the engineer website', () => {
  const { homeRedirect } = require('../src/public');
  const res = homeRedirect(SETTINGS);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), 'https://www.example.com');
});

test('returning use-once client: previous session asking again AND a fresh download', async () => {
  const { hub, postJson } = setup();
  const prev = hub.sessions.create('once');
  hub.sessions.report(prev.token, 'sysinfo', { id: '452258284', hostname: 'LAPTOP' });
  const body = await (await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'once', lastToken: prev.token })).json();
  assert.match(body.download, /^\/api\/remote\/download\//);
  assert.notEqual(body.download.split('/').pop(), prev.token);
  assert.equal(body.lastToken, body.download.split('/').pop());
  assert.ok(hub.sessions.list({ askingOnly: true }).some((s) => s.token === prev.token));
});

test('a use-once token sent as keepToken does not skip the download', async () => {
  const { hub, postJson } = setup();
  const prev = hub.sessions.create('once');
  const body = await (await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'once', keepToken: prev.token })).json();
  assert.match(body.download, /^\/api\/remote\/download\//);
});

test('wrong code never re-flags a previous session', async () => {
  const { hub, postJson } = setup();
  const prev = hub.sessions.create('once');
  const before = hub.sessions.get(prev.token).askingUntil;
  await postJson('/api/remote/code', { code: '000000', mode: 'once', lastToken: prev.token });
  assert.equal(hub.sessions.get(prev.token).askingUntil, before);
});

test('client can tell us their RustDesk ID when automatic reporting fails', async () => {
  const { hub, postJson } = setup();
  const s = hub.sessions.create('keep');
  const res = await postJson('/api/remote/claim', { token: s.token, id: '452 258 284' });
  assert.equal(res.status, 200);
  const got = hub.sessions.get(s.token);
  assert.equal(got.rustdeskId, '452258284');
  assert.ok(got.lastSeen, 'counts as seen so the engineer gets Connect');
  assert.ok(hub.sessions.list({ askingOnly: true }).some((x) => x.token === s.token));
});

test('claim refuses a bad ID or unknown session', async () => {
  const { hub, postJson } = setup();
  const s = hub.sessions.create('keep');
  assert.equal((await postJson('/api/remote/claim', { token: s.token, id: '12ab' })).status, 400);
  assert.equal((await postJson('/api/remote/claim', { token: 'Qbc_-0123456789xyzABCD', id: '452258284' })).status, 404);
});

test("RustDesk's connection audit messages are accepted", async () => {
  const { hub, postJson } = setup();
  const s = hub.sessions.create('once');
  const res = await postJson(`/r/${s.token}/api/audit/conn`, { action: 'new', id: '1' });
  assert.equal(res.status, 200);
});

test('browser only remembers the previous visit of an installed PC: treated as that installed client', async () => {
  const { hub, postJson } = setup();
  const prev = hub.sessions.create('keep');
  hub.sessions.report(prev.token, 'sysinfo', { id: '452258284', hostname: 'LAPTOP' });
  hub.sessions.done(prev.token);
  const body = await (await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'keep', lastToken: prev.token })).json();
  assert.deepEqual(body, { open: true, keepToken: prev.token });
  assert.equal(hub.sessions.list().length, 1, 'no new entry created');
  assert.ok(hub.sessions.list({ askingOnly: true }).some((s) => s.token === prev.token));
});

test('previous visit that never got an ID still gets a fresh download', async () => {
  const { hub, postJson } = setup();
  const prev = hub.sessions.create('keep');
  const body = await (await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'keep', lastToken: prev.token })).json();
  assert.match(body.download, /^\/api\/remote\/download\//);
});

test('installed VP Remote reports at /api/heartbeat by ID: known client marked online', async () => {
  const { hub, postJson } = setup();
  const s = hub.sessions.create('keep');
  hub.sessions.report(s.token, 'sysinfo', { id: '452258284', hostname: 'LAPTOP' });
  const before = hub.sessions.get(s.token).lastSeen;
  await new Promise((r) => setTimeout(r, 5));
  const res = await postJson('/api/heartbeat', { id: '452258284', uuid: 'x', ver: 1 });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {});
  assert.ok(hub.sessions.get(s.token).lastSeen > before);
});

test('root /api/sysinfo, /api/sysinfo_ver and /api/audit/conn are answered', async () => {
  const { postJson } = setup();
  assert.equal((await postJson('/api/sysinfo', { id: '1', hostname: 'X' })).status, 200);
  assert.ok((await (await postJson('/api/sysinfo_ver', '')).text()).length > 0);
  assert.equal((await postJson('/api/audit/conn', { id: '1' })).status, 200);
});

test('unknown ID reporting at root creates nothing', async () => {
  const { hub, postJson } = setup();
  await postJson('/api/sysinfo', { id: '777777777', hostname: 'STRANGER' });
  assert.equal(hub.sessions.list().length, 0);
});

// Owner laptop test 29 Nov: the laptop's old ID was on file but nothing was running on it, so the box
// said "all done" and Connect failed ("offline or does not exist"). Known is not the same as running.
test('known PC whose app is not running: told to start it, with a download as a fallback (same entry)', async () => {
  const { hub, postJson } = setup();
  let t = Date.now() - 10 * 60 * 1000;
  hub.sessions = createSessionCore({ now: () => t });
  const prev = hub.sessions.create('keep');
  hub.sessions.report(prev.token, 'sysinfo', { id: '452258284', hostname: 'svetlana-lp' });
  t = Date.now();
  for (const key of ['keepToken', 'lastToken']) {
    const body = await (await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'keep', [key]: prev.token })).json();
    assert.equal(body.open, undefined, key);
    assert.equal(body.start, true, key);
    assert.equal(body.download, `/api/remote/download/${prev.token}`, key);
    assert.equal(body.keepToken, prev.token, key);
  }
  assert.equal(hub.sessions.list().length, 1, 'no new entry created');
});

test('known PC whose app reported in the last minute: no download', async () => {
  const { hub, postJson } = setup();
  const prev = hub.sessions.create('keep');
  hub.sessions.report(prev.token, 'heartbeat', { id: '452258284' });
  const body = await (await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'keep', keepToken: prev.token })).json();
  assert.deepEqual(body, { open: true, keepToken: prev.token });
});

test('a code made for a client files the new PC under that client', async () => {
  const { hub, postJson } = setup();
  const body = await (await postJson('/api/remote/code', { code: hub.codes.issue('client-1').code, mode: 'keep' })).json();
  assert.equal(hub.sessions.get(body.keepToken).clientRef, 'client-1');
});

test('a returning kept PC is filed under the client the new code was made for', async () => {
  const { hub, postJson } = setup();
  const kept = hub.sessions.create('keep');
  hub.sessions.report(kept.token, 'heartbeat', { id: '452258284' });
  await postJson('/api/remote/code', { code: hub.codes.issue('client-2').code, mode: 'keep', keepToken: kept.token });
  assert.equal(hub.sessions.get(kept.token).clientRef, 'client-2');
});

test('a plain code leaves the PC unfiled', async () => {
  const { hub, postJson } = setup();
  const body = await (await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'once' })).json();
  assert.equal(hub.sessions.get(body.lastToken).clientRef, undefined);
});

test('a PC known but never seen with an ID still just gets a download (no "start it")', async () => {
  const { hub, postJson } = setup();
  const prev = hub.sessions.create('keep');
  const body = await (await postJson('/api/remote/code', { code: hub.codes.issue().code, mode: 'keep', keepToken: prev.token })).json();
  assert.equal(body.start, undefined);
  assert.equal(body.download, `/api/remote/download/${prev.token}`);
});

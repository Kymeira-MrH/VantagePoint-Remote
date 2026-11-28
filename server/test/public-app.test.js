'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createPublicServer } = require('../src/public-app');
const { createCodeStore } = require('../src/codes');
const { createLimiter } = require('../src/rate-limit');
const { createSessionStore } = require('../src/sessions');
const { decodeRustdeskName } = require('../src/rustdesk-name');
const { makeConfig, listen } = require('./helpers');

async function start({ active = true } = {}) {
  const config = makeConfig();
  const deps = {
    config,
    codes: createCodeStore(),
    limiter: createLimiter(),
    sessions: createSessionStore({ dataDir: config.dataDir }),
    checkLicence: async () => ({ active }),
    isOpenNow: () => true,
  };
  const srv = await listen(createPublicServer(deps));
  return { ...deps, ...srv };
}

const post = (url, body, headers = {}) =>
  fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('status shape', async (t) => {
  const app = await start();
  t.after(app.close);
  const res = await fetch(`${app.base}/api/status`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    online: true,
    open: true,
    engineer: { name: 'Ashley', phone: '01234 567890' },
    brand: { title: 'Boondock Remote Support', logoUrl: '', accent: '#f5b335' },
  });
});

test('good code returns a download URL whose file reports to this session', async (t) => {
  const app = await start();
  t.after(app.close);
  const { code } = app.codes.issue();
  const res = await post(`${app.base}/api/code`, { code, mode: 'once' });
  assert.equal(res.status, 200);
  const { download } = await res.json();
  assert.match(download, /^\/download\/[0-9a-f]{64}$/);
  const token = download.split('/').pop();
  assert.equal(app.sessions.get(token).mode, 'once');

  const dl = await fetch(`${app.base}${download}`);
  assert.equal(dl.status, 200);
  assert.equal(dl.headers.get('content-type'), 'application/vnd.microsoft.portable-executable');
  const name = /filename="([^"]+)"/.exec(dl.headers.get('content-disposition'))[1];
  assert.equal(decodeRustdeskName(name).api, `https://remote.example.com/c/${token}`);
  assert.deepEqual(Buffer.from(await dl.arrayBuffer()), fs.readFileSync(app.config.rustdeskExe));
});

test('keep mode creates a kept session', async (t) => {
  const app = await start();
  t.after(app.close);
  const { code } = app.codes.issue();
  const { download } = await (await post(`${app.base}/api/code`, { code, mode: 'keep' })).json();
  assert.equal(app.sessions.get(download.split('/').pop()).mode, 'keep');
});

test('unknown download token is 404', async (t) => {
  const app = await start();
  t.after(app.close);
  assert.equal((await fetch(`${app.base}/download/${'a'.repeat(64)}`)).status, 404);
});

test('wrong code 400 and 6th wrong from same IP 429', async (t) => {
  const app = await start();
  t.after(app.close);
  const ip = { 'cf-connecting-ip': '203.0.113.7' };
  for (let i = 0; i < 5; i++) {
    const res = await post(`${app.base}/api/code`, { code: '000000', mode: 'once' }, ip);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'Code not valid. Check the 6 digits with your engineer.');
  }
  const blocked = await post(`${app.base}/api/code`, { code: app.codes.issue().code, mode: 'once' }, ip);
  assert.equal(blocked.status, 429);
  assert.equal((await blocked.json()).error, 'Too many tries. Please wait 15 minutes or ring your engineer.');
  const other = await post(`${app.base}/api/code`, { code: app.codes.issue().code, mode: 'once' }, { 'cf-connecting-ip': '203.0.113.8' });
  assert.equal(other.status, 200);
});

test('bad mode is 400', async (t) => {
  const app = await start();
  t.after(app.close);
  const res = await post(`${app.base}/api/code`, { code: app.codes.issue().code, mode: 'forever' });
  assert.equal(res.status, 400);
});

test('licence inactive -> code 503 and status online false', async (t) => {
  const app = await start({ active: false });
  t.after(app.close);
  const res = await post(`${app.base}/api/code`, { code: app.codes.issue().code, mode: 'once' });
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'Remote support is offline. Please ring your engineer.');
  assert.equal((await (await fetch(`${app.base}/api/status`)).json()).online, false);
});

test('RustDesk sysinfo report attaches to the session', async (t) => {
  const app = await start();
  t.after(app.close);
  const s = app.sessions.create('once');
  const res = await post(`${app.base}/c/${s.token}/api/sysinfo`, { id: '123456789', hostname: 'TEST-PC' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {});
  assert.equal(app.sessions.get(s.token).hostname, 'TEST-PC');
  const hb = await post(`${app.base}/c/${s.token}/api/heartbeat`, { id: '123456789' });
  assert.deepEqual(await hb.json(), {});
});

test('report to unknown token still 200 {}', async (t) => {
  const app = await start();
  t.after(app.close);
  const res = await post(`${app.base}/c/${'b'.repeat(64)}/api/heartbeat`, { id: '1' });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {});
  assert.equal(app.sessions.list().length, 0);
});

test('sysinfo_ver returns a value that differs from an empty stored version', async (t) => {
  const app = await start();
  t.after(app.close);
  const s = app.sessions.create('once');
  const res = await post(`${app.base}/c/${s.token}/api/sysinfo_ver`, '');
  assert.equal(res.status, 200);
  const text = await res.text();
  assert.notEqual(text, '');
  assert.notEqual(text, '{}');
});

test('CORS header present for allowed origin, absent for others', async (t) => {
  const app = await start();
  t.after(app.close);
  const good = await fetch(`${app.base}/api/status`, { headers: { origin: 'https://www.example.com' } });
  assert.equal(good.headers.get('access-control-allow-origin'), 'https://www.example.com');
  const bad = await fetch(`${app.base}/api/status`, { headers: { origin: 'https://evil.example' } });
  assert.equal(bad.headers.get('access-control-allow-origin'), null);
  const pre = await fetch(`${app.base}/api/code`, { method: 'OPTIONS', headers: { origin: 'https://www.example.com', 'access-control-request-method': 'POST' } });
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get('access-control-allow-methods'), /POST/);
});

test('engineer routes are not served publicly', async (t) => {
  const app = await start();
  t.after(app.close);
  for (const p of ['/engineer', '/', '/api/new-code', '/api/sessions']) {
    assert.equal((await fetch(`${app.base}${p}`)).status, 404, p);
  }
  assert.equal((await post(`${app.base}/api/new-code`, {})).status, 404);
});

test('body over 16 KB -> 413', async (t) => {
  const app = await start();
  t.after(app.close);
  const res = await post(`${app.base}/api/code`, JSON.stringify({ code: '1'.repeat(17000) }));
  assert.equal(res.status, 413);
});

test('invalid JSON -> 400', async (t) => {
  const app = await start();
  t.after(app.close);
  assert.equal((await post(`${app.base}/api/code`, '{not json')).status, 400);
});

'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { handleAdmin } = require('../src/admin');
const { readSettings } = require('../src/settings');
const { createCodeStore } = require('../src/core/codes');
const { createLimiter } = require('../src/core/rate-limit');
const { createSessionCore } = require('../src/core/sessions');

const BASE = 'https://remote.example.com';
const ENV = {
  PUBLIC_BASE_URL: BASE, ALLOWED_ORIGINS: 'https://www.example.com', ENGINEER_NAME: 'Ashley',
  ENGINEER_PHONE: '01234 567890', BRAND_TITLE: 'Boondock Remote Support', HOURS: '1-5 09:00-17:30',
  ADMIN_EMAILS: 'ashley@example.com', RUSTDESK_SHA256: 'x',
  ACCESS_TEAM_DOMAIN: 'boondock.cloudflareaccess.com', ACCESS_AUD: 'aud-1',
};

function setup({ env = ENV, email = 'ashley@example.com' } = {}) {
  const settings = readSettings(env);
  const hub = { codes: createCodeStore(), limiter: createLimiter(), sessions: createSessionCore() };
  const verify = async (jwt) => (jwt === 'valid-jwt' ? email : null);
  const serveAsset = async () => new Response('<html>admin</html>', { headers: { 'Content-Type': 'text/html' } });
  const call = (path, init = {}, jwt = 'valid-jwt') => handleAdmin(
    new Request(`${BASE}${path}`, { ...init, headers: { ...(jwt ? { 'cf-access-jwt-assertion': jwt } : {}), ...(init.headers || {}) } }),
    { settings, hub, verify, serveAsset },
  );
  return { hub, call };
}

test('no Access token -> 403 and no data', async () => {
  const { call } = setup();
  const res = await call('/remote/admin/api/sessions', {}, null);
  assert.equal(res.status, 403);
  assert.ok(!(await res.text()).includes('token'));
  assert.equal((await call('/remote/admin/', {}, null)).status, 403);
});

test('a spoofed email header without a valid token is refused', async () => {
  const { call } = setup();
  const res = await call('/remote/admin/api/sessions', { headers: { 'cf-access-authenticated-user-email': 'ashley@example.com' } }, 'forged');
  assert.equal(res.status, 403);
});

test('signed-in email not in ADMIN_EMAILS -> 403', async () => {
  const { call } = setup({ email: 'someone@else.com' });
  assert.equal((await call('/remote/admin/api/sessions')).status, 403);
});

test('DEV_NO_AUTH=1 allows local use without Access', async () => {
  const env = { ...ENV, DEV_NO_AUTH: '1', PUBLIC_BASE_URL: 'http://127.0.0.1:8787', ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: '' };
  const { call } = setup({ env });
  assert.equal((await call('/remote/admin/api/sessions', {}, null)).status, 200);
});

test('missing Access settings: the site still starts, and the admin page stays locked', async () => {
  const env = { ...ENV, ACCESS_AUD: '', ACCESS_TEAM_DOMAIN: '' };
  const s = readSettings(env);
  assert.equal(s.accessAud, '');
  const { call } = setup({ env });
  assert.equal((await call('/remote/admin/api/sessions')).status, 403);
});

test('page is served to the engineer', async () => {
  const { call } = setup();
  const res = await call('/remote/admin/');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /admin/);
});

test('new code is redeemable by the client', async () => {
  const { hub, call } = setup();
  const res = await call('/remote/admin/api/new-code', { method: 'POST' });
  assert.equal(res.status, 200);
  const { code, expiresAt } = await res.json();
  assert.match(code, /^\d{6}$/);
  assert.ok(expiresAt > Date.now());
  assert.deepEqual(hub.codes.redeem(code), { ok: true });
});

test('sessions lists clients asking for help and all kept clients', async () => {
  const { hub, call } = setup();
  const once = hub.sessions.create('once');
  hub.sessions.report(once.token, 'sysinfo', { id: '111', hostname: 'ONCE-PC' });
  const kept = hub.sessions.create('keep');
  const body = await (await call('/remote/admin/api/sessions')).json();
  assert.deepEqual(body.asking.map((s) => s.token).sort(), [once.token, kept.token].sort());
  assert.deepEqual(body.kept.map((s) => s.token), [kept.token]);
  assert.equal(body.asking.find((s) => s.token === once.token).hostname, 'ONCE-PC');
});

test('delete removes a kept client', async () => {
  const { hub, call } = setup();
  const kept = hub.sessions.create('keep');
  assert.equal((await call(`/remote/admin/api/sessions/${kept.token}`, { method: 'DELETE' })).status, 204);
  assert.equal(hub.sessions.get(kept.token), undefined);
  assert.equal((await call(`/remote/admin/api/sessions/${kept.token}`, { method: 'DELETE' })).status, 404);
});

test('cross-site POST is refused', async () => {
  const { call } = setup();
  const res = await call('/remote/admin/api/new-code', { method: 'POST', headers: { origin: 'https://evil.example' } });
  assert.equal(res.status, 403);
});

test('session log is shown newest first, at most 100 lines', async () => {
  const { hub, call } = setup();
  const lines = Array.from({ length: 150 }, (_, i) => ({ t: `2026-11-28T10:${String(i % 60).padStart(2, '0')}:00Z`, event: 'created', token8: `tok${i}`, mode: 'once' }));
  hub.log = () => lines;
  const res = await call('/remote/admin/api/log');
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.length, 100);
  assert.equal(body[0].token8, 'tok149');
});

test('session log needs the engineer login', async () => {
  const { call } = setup();
  assert.equal((await call('/remote/admin/api/log', {}, null)).status, 403);
});

test('password mode: only the signed-in admin user gets in', async () => {
  const env = { ...ENV, ADMIN_PASSWORD: 'a long secret pass', ADMIN_USER: 'hak', ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: '' };
  const ok = setup({ env, email: 'hak' });
  assert.equal((await ok.call('/remote/admin/api/sessions')).status, 200);
  const other = setup({ env, email: 'someone' });
  assert.equal((await other.call('/remote/admin/api/sessions')).status, 403);
});

test('no password and no Access emails: the admin page stays locked', async () => {
  const env = { ...ENV, ADMIN_EMAILS: '', ADMIN_PASSWORD: '', ACCESS_TEAM_DOMAIN: '', ACCESS_AUD: '' };
  const { call } = setup({ env, email: 'admin' });
  assert.equal((await call('/remote/admin/api/sessions')).status, 403);
});

test('Done ends a request for help', async () => {
  const { hub, call } = setup();
  const s = hub.sessions.create('keep');
  const res = await call(`/remote/admin/api/sessions/${s.token}/done`, { method: 'POST' });
  assert.equal(res.status, 204);
  assert.equal(hub.sessions.list({ askingOnly: true }).length, 0);
  assert.ok(hub.sessions.get(s.token));
});

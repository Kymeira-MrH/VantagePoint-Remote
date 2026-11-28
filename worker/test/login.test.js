'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { handleLogin } = require('../src/login');
const { createLimiter } = require('../src/core/rate-limit');
const { readSessionCookie, COOKIE_NAME } = require('../src/password-auth');

const SETTINGS = Object.freeze({ adminUser: 'hak', adminPassword: 'a long secret pass' });

function setup() {
  const limiter = createLimiter();
  const login = (user, password, ip = '203.0.113.5') => handleLogin(new Request('https://remote.example.com/remote/admin/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'cf-connecting-ip': ip },
    body: new URLSearchParams({ user, password }).toString(),
  }), { settings: SETTINGS, limiter });
  return { login, limiter };
}

test('right username and password: redirect to the admin page with a session cookie', async () => {
  const { login } = setup();
  const res = await login('Hak', 'a long secret pass');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/remote/admin/');
  const cookie = res.headers.get('set-cookie');
  const value = cookie.split(';')[0];
  assert.ok(value.startsWith(`${COOKIE_NAME}=`));
  assert.equal(await readSessionCookie(value, SETTINGS.adminPassword), true);
});

test('wrong password: back to the sign-in page with an error, no cookie', async () => {
  const { login } = setup();
  const res = await login('hak', 'nope');
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/remote/admin/login?e=1');
  assert.equal(res.headers.get('set-cookie'), null);
});

test('5 wrong tries lock sign-in from that address, even with the right password', async () => {
  const { login } = setup();
  for (let i = 0; i < 5; i++) await login('hak', 'nope');
  const res = await login('hak', 'a long secret pass');
  assert.equal(res.headers.get('location'), '/remote/admin/login?e=locked');
  assert.equal(res.headers.get('set-cookie'), null);
  const other = await login('hak', 'a long secret pass', '198.51.100.9');
  assert.equal(other.headers.get('location'), '/remote/admin/');
});

test('no password configured: sign-in is refused', async () => {
  const res = await handleLogin(new Request('https://remote.example.com/remote/admin/login', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'user=hak&password=x',
  }), { settings: { adminUser: 'hak', adminPassword: '' }, limiter: createLimiter() });
  assert.equal(res.headers.get('location'), '/remote/admin/login?e=setup');
});

test('sign out clears the session and returns to the website', () => {
  const { handleLogout } = require('../src/login');
  const res = handleLogout({ allowedOrigins: ['https://vpnetworks.co.uk'] });
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), 'https://vpnetworks.co.uk');
  assert.match(res.headers.get('set-cookie'), /Max-Age=0/);
});

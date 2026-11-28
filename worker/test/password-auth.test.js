'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { makeSessionCookie, readSessionCookie, checkCredentials, COOKIE_NAME } = require('../src/password-auth');

const SECRET = 'correct horse battery staple';
const NOW = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

test('a fresh session cookie is accepted', async () => {
  const c = await makeSessionCookie(SECRET, NOW);
  assert.match(c.header, new RegExp(`^${COOKIE_NAME}=`));
  assert.match(c.header, /HttpOnly/);
  assert.match(c.header, /Secure/);
  assert.match(c.header, /SameSite=Strict/);
  assert.match(c.header, /Path=\/remote\/admin/);
  assert.equal(await readSessionCookie(`${COOKIE_NAME}=${c.value}`, SECRET, NOW + 1000), true);
});

test('the cookie lasts 30 days, then expires', async () => {
  const c = await makeSessionCookie(SECRET, NOW);
  assert.equal(await readSessionCookie(`${COOKIE_NAME}=${c.value}`, SECRET, NOW + 30 * DAY - 1), true);
  assert.equal(await readSessionCookie(`${COOKIE_NAME}=${c.value}`, SECRET, NOW + 30 * DAY + 1), false);
});

test('a tampered or foreign cookie is refused', async () => {
  const c = await makeSessionCookie(SECRET, NOW);
  const [exp, sig] = c.value.split('.');
  assert.equal(await readSessionCookie(`${COOKIE_NAME}=${Number(exp) + DAY}.${sig}`, SECRET, NOW), false, 'extended expiry');
  assert.equal(await readSessionCookie(`${COOKIE_NAME}=${c.value}`, 'another password', NOW), false, 'password changed');
  assert.equal(await readSessionCookie('', SECRET, NOW), false);
  assert.equal(await readSessionCookie(null, SECRET, NOW), false);
  assert.equal(await readSessionCookie(`${COOKIE_NAME}=garbage`, SECRET, NOW), false);
});

test('cookie is found among other cookies', async () => {
  const c = await makeSessionCookie(SECRET, NOW);
  assert.equal(await readSessionCookie(`a=1; ${COOKIE_NAME}=${c.value}; b=2`, SECRET, NOW), true);
});

test('checkCredentials needs both the right username (any case) and the exact password', async () => {
  assert.equal(await checkCredentials({ user: 'Hak', password: SECRET }, { user: 'hak', password: SECRET }), true);
  assert.equal(await checkCredentials({ user: 'hak', password: 'wrong' }, { user: 'hak', password: SECRET }), false);
  assert.equal(await checkCredentials({ user: 'bob', password: SECRET }, { user: 'hak', password: SECRET }), false);
  assert.equal(await checkCredentials({ user: 'hak', password: '' }, { user: 'hak', password: SECRET }), false);
  assert.equal(await checkCredentials({}, { user: 'hak', password: SECRET }), false);
});

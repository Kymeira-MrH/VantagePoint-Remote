'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readSettings, isOpenNow } = require('../src/settings');

const ENV = Object.freeze({
  PUBLIC_BASE_URL: 'https://remote.example.com/',
  ALLOWED_ORIGINS: 'https://www.example.com, https://example.com',
  ENGINEER_NAME: 'Ashley',
  ENGINEER_PHONE: '01234 567890',
  BRAND_TITLE: 'Boondock Remote Support',
  BRAND_LOGO_URL: '',
  BRAND_ACCENT: '',
  HOURS: '1-5 09:00-17:30',
  ADMIN_EMAILS: 'Ashley@Example.com',
  RUSTDESK_SHA256: 'ABC123',
  ACCESS_TEAM_DOMAIN: 'https://boondock.cloudflareaccess.com/',
  ACCESS_AUD: 'aud-1',
});

test('reads Access settings, normalising the team domain', () => {
  const s = readSettings(ENV);
  assert.equal(s.accessTeamDomain, 'boondock.cloudflareaccess.com');
  assert.equal(s.accessAud, 'aud-1');
});

test('reads settings with defaults', () => {
  const s = readSettings(ENV);
  assert.equal(s.publicBaseUrl, 'https://remote.example.com');
  assert.deepEqual(s.allowedOrigins, ['https://www.example.com', 'https://example.com']);
  assert.deepEqual(s.engineer, { name: 'Ashley', phone: '01234 567890' });
  assert.deepEqual(s.brand, { title: 'Boondock Remote Support', logoUrl: '', accent: '#f5b335', theme: 'amber' });
  assert.deepEqual(s.hours, { days: [1, 2, 3, 4, 5], open: '09:00', close: '17:30' });
  assert.deepEqual(s.adminEmails, ['ashley@example.com']);
  assert.equal(s.rustdeskSha256, 'abc123');
  assert.equal(s.poweredBy, true);
  assert.equal(s.devNoAuth, false);
  assert.ok(Object.isFrozen(s));
});

test('rejects a PUBLIC_BASE_URL long enough to make the RustDesk file name too long', () => {
  assert.throws(() => readSettings({ ...ENV, PUBLIC_BASE_URL: `https://${'x'.repeat(90)}.example.com` }), /PUBLIC_BASE_URL is too long/);
});

test('POWERED_BY=0 turns the footer off; DEV_NO_AUTH=1 is read', () => {
  const s = readSettings({ ...ENV, POWERED_BY: '0', DEV_NO_AUTH: '1', PUBLIC_BASE_URL: 'http://127.0.0.1:8787' });
  assert.equal(s.poweredBy, false);
  assert.equal(s.devNoAuth, true);
});

test('HOURS accepts a comma list of days', () => {
  assert.deepEqual(readSettings({ ...ENV, HOURS: '1,3,6 08:00-12:00' }).hours, { days: [1, 3, 6], open: '08:00', close: '12:00' });
});

test('rejects missing or bad settings with the setting name', () => {
  assert.throws(() => readSettings({ ...ENV, PUBLIC_BASE_URL: 'http://x' }), /PUBLIC_BASE_URL must start with https:\/\//);
  assert.throws(() => readSettings({ ...ENV, ENGINEER_NAME: '' }), /ENGINEER_NAME required/);
  assert.throws(() => readSettings({ ...ENV, BRAND_ACCENT: 'red' }), /BRAND_ACCENT/);
  assert.throws(() => readSettings({ ...ENV, HOURS: 'weekdays' }), /HOURS/);
  assert.throws(() => readSettings({ ...ENV, BRAND_LOGO_URL: 'http://x/logo.png' }), /BRAND_LOGO_URL/);
});

test('local dev may use an http localhost base URL only with DEV_NO_AUTH=1', () => {
  assert.equal(readSettings({ ...ENV, PUBLIC_BASE_URL: 'http://127.0.0.1:8787', DEV_NO_AUTH: '1' }).publicBaseUrl, 'http://127.0.0.1:8787');
  assert.throws(() => readSettings({ ...ENV, PUBLIC_BASE_URL: 'http://127.0.0.1:8787' }), /https/);
});

test('isOpenNow uses UK time with an exclusive close', () => {
  const hours = { days: [1, 2, 3, 4, 5], open: '09:00', close: '17:30' };
  assert.equal(isOpenNow(hours, new Date('2026-11-30T09:00:00Z')), true, 'Mon 09:00 GMT');
  assert.equal(isOpenNow(hours, new Date('2026-11-30T17:30:00Z')), false, 'Mon 17:30 GMT');
  assert.equal(isOpenNow(hours, new Date('2026-11-28T12:00:00Z')), false, 'Sat');
  assert.equal(isOpenNow(hours, new Date('2026-06-01T08:30:00Z')), true, 'Mon 09:30 BST');
  assert.equal(isOpenNow(hours, new Date('2026-06-01T07:30:00Z')), false, 'Mon 08:30 BST');
});

test('DEV_NO_AUTH=1 is refused on a real https address (would open the admin page to everyone)', () => {
  assert.throws(() => readSettings({ ...ENV, DEV_NO_AUTH: '1' }), /DEV_NO_AUTH/);
});

test('BRAND_THEME: amber by default, mono for VantagePoint style, anything else rejected', () => {
  assert.equal(readSettings(ENV).brand.theme, 'amber');
  assert.equal(readSettings({ ...ENV, BRAND_THEME: 'mono' }).brand.theme, 'mono');
  assert.throws(() => readSettings({ ...ENV, BRAND_THEME: 'pink' }), /BRAND_THEME/);
});

test('password sign-in: ADMIN_PASSWORD makes ADMIN_EMAILS optional; ADMIN_USER defaults to admin', () => {
  const s = readSettings({ ...ENV, ADMIN_EMAILS: '', ADMIN_PASSWORD: 'a long secret pass' });
  assert.equal(s.adminPassword, 'a long secret pass');
  assert.equal(s.adminUser, 'admin');
  assert.equal(readSettings({ ...ENV, ADMIN_USER: 'Hak', ADMIN_PASSWORD: 'x'.repeat(12) }).adminUser, 'hak');
  assert.doesNotThrow(() => readSettings({ ...ENV, ADMIN_EMAILS: '' }), 'no sign-in configured: site starts, admin stays locked');
});

test('a short admin password is refused', () => {
  assert.throws(() => readSettings({ ...ENV, ADMIN_PASSWORD: 'short' }), /ADMIN_PASSWORD must be at least 10/);
});

test('CLIENT_URL and APP_FILE_PREFIX: defaults are official RustDesk; https only; safe prefix', () => {
  const d = readSettings(ENV);
  assert.match(d.clientUrl, /^https:\/\/github\.com\/rustdesk\/rustdesk\/releases\/download\//);
  assert.equal(d.appFilePrefix, 'rustdesk');
  const v = readSettings({ ...ENV, CLIENT_URL: 'https://github.com/Kymeira-MrH/vp-remote-app/releases/download/x/vp.exe', APP_FILE_PREFIX: 'VP-Remote' });
  assert.equal(v.appFilePrefix, 'VP-Remote');
  assert.throws(() => readSettings({ ...ENV, CLIENT_URL: 'http://x/y.exe' }), /CLIENT_URL/);
  assert.throws(() => readSettings({ ...ENV, APP_FILE_PREFIX: 'a b' }), /APP_FILE_PREFIX/);
});

test('APP_NAME defaults to RustDesk and can be VP Remote', () => {
  assert.equal(readSettings(ENV).appName, 'RustDesk');
  assert.equal(readSettings({ ...ENV, APP_NAME: 'VP Remote' }).appName, 'VP Remote');
});

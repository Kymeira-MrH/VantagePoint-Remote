'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { encodeRustdeskName, decodeRustdeskName, MAX_NAME_LENGTH } = require('../src/core/rustdesk-name');

const TOKEN = 'Abc_-0123456789xyzABCD';
const API = `https://vp-remote.boondock-services.workers.dev/r/${TOKEN}`;

test('round trip keeps the api url', () => {
  assert.equal(decodeRustdeskName(encodeRustdeskName(API)).api, API);
});

test('name is file-name safe', () => {
  assert.match(encodeRustdeskName(API), /^rustdesk--[A-Za-z0-9_-]+\.exe$/);
});

test('name is short enough for Windows paths (MAX_PATH 260) with room for long Downloads folders', () => {
  const name = encodeRustdeskName(API);
  assert.ok(name.length <= MAX_NAME_LENGTH, `length ${name.length}`);
  assert.ok(MAX_NAME_LENGTH <= 130);
  // A long OneDrive Downloads folder plus a browser " (1)" suffix still fits.
  const path = `C:\\Users\\firstname.lastname\\OneDrive - Example Company Ltd\\Downloads\\${name.replace('.exe', ' (1).exe')}`;
  assert.ok(path.length < 260, `path ${path.length}`);
});

test('only the api is set; host, key and relay decode as empty (RustDesk defaults)', () => {
  const cfg = decodeRustdeskName(encodeRustdeskName(API));
  assert.deepEqual(cfg, { host: '', key: '', api: API, relay: '' });
  const json = Buffer.from([...encodeRustdeskName(API).slice(10, -4)].reverse().join(''), 'base64url').toString();
  assert.deepEqual(Object.keys(JSON.parse(json)), ['api']);
});

test('throws when the resulting name would be too long', () => {
  assert.throws(() => encodeRustdeskName(`https://${'x'.repeat(120)}.example.com/r/${TOKEN}`), /too long/);
});

test('browser duplicate suffix " (1)" still decodes', () => {
  const name = encodeRustdeskName(API);
  assert.equal(decodeRustdeskName(name.replace('.exe', ' (1).exe')).api, API);
});

test('matches the spike file name that RustDesk 1.5.3 accepted', () => {
  const json = '{"host":"127.0.0.1","key":"","api":"http://127.0.0.1:8099/c/TESTTOKEN42","relay":"127.0.0.1"}';
  const spikeName = `rustdesk--${[...Buffer.from(json).toString('base64url')].reverse().join('')}.exe`;
  assert.equal(decodeRustdeskName(spikeName).api, 'http://127.0.0.1:8099/c/TESTTOKEN42');
});

test('rejects an api that is not http(s)', () => {
  assert.throws(() => encodeRustdeskName('ftp://x/c/1'), /api must be an http\(s\) URL/);
});

test('file name can carry the brand: VP-Remote--<config>.exe decodes the same', () => {
  const name = encodeRustdeskName(API, 'VP-Remote');
  assert.match(name, /^VP-Remote--[A-Za-z0-9_-]+\.exe$/);
  assert.equal(decodeRustdeskName(['C:', 'Users', 'jane', 'Downloads', name].join('\\')).api, API);
});

test('a bad prefix is refused', () => {
  assert.throws(() => encodeRustdeskName(API, 'bad name/../x'), /prefix/);
});

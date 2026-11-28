'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { encodeRustdeskName, decodeRustdeskName } = require('../src/core/rustdesk-name');

const API = `https://remote.example.com/c/${'ab'.repeat(32)}`;

test('round trip keeps the api url', () => {
  assert.equal(decodeRustdeskName(encodeRustdeskName(API)).api, API);
});

test('name is file-name safe', () => {
  const name = encodeRustdeskName(API);
  assert.match(name, /^rustdesk--[A-Za-z0-9_-]+\.exe$/);
  assert.ok(name.length < 200, `length ${name.length}`);
});

test('decoded config has exactly host, key, api, relay with empty host/key/relay', () => {
  const cfg = decodeRustdeskName(encodeRustdeskName(API));
  assert.deepEqual(Object.keys(cfg).sort(), ['api', 'host', 'key', 'relay']);
  assert.equal(cfg.host, '');
  assert.equal(cfg.key, '');
  assert.equal(cfg.relay, '');
});

test('browser duplicate suffix " (1)" still decodes', () => {
  const name = encodeRustdeskName(API);
  assert.equal(decodeRustdeskName(name.replace('.exe', ' (1).exe')).api, API);
});

test('matches the spike file name that RustDesk 1.5.3 accepted', () => {
  // Spike 28 Nov 2026: JSON {"host":"127.0.0.1","key":"","api":"http://127.0.0.1:8099/c/TESTTOKEN42","relay":"127.0.0.1"}
  const json = '{"host":"127.0.0.1","key":"","api":"http://127.0.0.1:8099/c/TESTTOKEN42","relay":"127.0.0.1"}';
  const spikeName = `rustdesk--${[...Buffer.from(json).toString('base64url')].reverse().join('')}.exe`;
  assert.equal(decodeRustdeskName(spikeName).api, 'http://127.0.0.1:8099/c/TESTTOKEN42');
});

test('rejects an api that is not http(s)', () => {
  assert.throws(() => encodeRustdeskName('ftp://x/c/1'), /api must be an http\(s\) URL/);
});

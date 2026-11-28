'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createSessionStore } = require('../src/sessions');

const MIN = 60 * 1000;
const SYSINFO = {
  cpu: 'AMD Ryzen 5 8400F', hostname: 'TEST-PC', id: '123456789', memory: '31.67GB',
  os: 'windows / Windows 11 Pro - 11 (26300)', username: 'jane', uuid: 'NmY2', version: '1.5.3',
};

function setup() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vpr-sess-'));
  let t = 10_000_000;
  const now = () => t;
  return { dataDir, now, advance: (ms) => { t += ms; }, store: createSessionStore({ dataDir, now }) };
}

test('report attaches id/hostname/username/os from sysinfo body', () => {
  const { store } = setup();
  const s = store.create('once');
  assert.equal(store.report(s.token, 'sysinfo', SYSINFO), true);
  const got = store.get(s.token);
  assert.equal(got.rustdeskId, '123456789');
  assert.equal(got.hostname, 'TEST-PC');
  assert.equal(got.username, 'jane');
  assert.equal(got.os, 'windows / Windows 11 Pro - 11 (26300)');
  assert.equal(got.cpu, undefined);
});

test('heartbeat updates lastSeen', () => {
  const { store, advance, now } = setup();
  const s = store.create('once');
  store.report(s.token, 'heartbeat', { id: '123456789' });
  advance(15000);
  store.report(s.token, 'heartbeat', { id: '123456789' });
  assert.equal(store.get(s.token).lastSeen, now());
  assert.equal(store.get(s.token).rustdeskId, '123456789');
});

test('report on unknown token returns false and creates nothing', () => {
  const { store } = setup();
  assert.equal(store.report('f'.repeat(64), 'sysinfo', SYSINFO), false);
  assert.equal(store.list().length, 0);
});

test('once session accepts reports 20 min after creation', () => {
  const { store, advance } = setup();
  const s = store.create('once');
  advance(20 * MIN);
  assert.equal(store.report(s.token, 'sysinfo', SYSINFO), true);
});

test('once session rejects reports after 2 h', () => {
  const { store, advance } = setup();
  const s = store.create('once');
  advance(120 * MIN + 1);
  assert.equal(store.report(s.token, 'sysinfo', SYSINFO), false);
  assert.equal(store.get(s.token), undefined);
});

test('keep session survives a new store on the same dataDir', () => {
  const { store, dataDir, now } = setup();
  const s = store.create('keep');
  store.report(s.token, 'sysinfo', SYSINFO);
  const again = createSessionStore({ dataDir, now });
  assert.equal(again.get(s.token).hostname, 'TEST-PC');
  assert.equal(again.report(s.token, 'heartbeat', { id: '123456789' }), true);
});

test('once session does not survive a new store', () => {
  const { store, dataDir, now } = setup();
  const s = store.create('once');
  assert.equal(createSessionStore({ dataDir, now }).get(s.token), undefined);
});

test('remove deletes keep from kept.json', () => {
  const { store, dataDir } = setup();
  const s = store.create('keep');
  assert.equal(store.remove(s.token), true);
  const kept = JSON.parse(fs.readFileSync(path.join(dataDir, 'kept.json'), 'utf8'));
  assert.equal(kept.length, 0);
  assert.equal(store.remove(s.token), false);
});

test('log has created + first-report lines with token8 only', () => {
  const { store, dataDir } = setup();
  const s = store.create('once');
  store.report(s.token, 'sysinfo', SYSINFO);
  store.report(s.token, 'heartbeat', { id: '123456789' });
  const raw = fs.readFileSync(path.join(dataDir, 'sessions.log'), 'utf8');
  const lines = raw.trim().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(lines.map((l) => l.event), ['created', 'first-report']);
  assert.equal(lines[0].token8, s.token.slice(0, 8));
  assert.equal(lines[1].hostname, 'TEST-PC');
  assert.ok(!raw.includes(s.token));
});

test('list returns copies, most recently seen first', () => {
  const { store, advance } = setup();
  const a = store.create('once');
  const b = store.create('keep');
  store.report(a.token, 'heartbeat', { id: '1' });
  advance(1000);
  store.report(b.token, 'heartbeat', { id: '2' });
  const list = store.list();
  assert.deepEqual(list.map((x) => x.token), [b.token, a.token]);
  list[0].hostname = 'tampered';
  assert.notEqual(store.get(b.token).hostname, 'tampered');
});

test('long and non-string fields are capped or ignored', () => {
  const { store } = setup();
  const s = store.create('once');
  store.report(s.token, 'sysinfo', { id: 123, hostname: 'x'.repeat(500), username: { a: 1 } });
  const got = store.get(s.token);
  assert.equal(got.rustdeskId, undefined);
  assert.equal(got.hostname.length, 128);
  assert.equal(got.username, undefined);
});

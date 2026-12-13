'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createSessionCore } = require('../src/core/sessions');

const MIN = 60 * 1000;
const SYSINFO = { hostname: 'TEST-PC', id: '123456789', os: 'windows / Windows 11 Pro', username: 'jane', cpu: 'x' };

function setup(restore = []) {
  let t = 10_000_000;
  const saved = [];
  const logs = [];
  const core = createSessionCore({
    now: () => t,
    saved: restore,
    onSave: (list) => saved.push(list),
    onLog: (line) => logs.push(line),
  });
  return { core, saved, logs, advance: (ms) => { t += ms; }, now: () => t };
}

test('tokens are 22-char base64url (128 bits) and unique', () => {
  const { core } = setup();
  const seen = new Set();
  for (let i = 0; i < 200; i++) {
    const { token } = core.create('once');
    assert.match(token, /^[A-Za-z0-9_-]{22}$/);
    seen.add(token);
  }
  assert.equal(seen.size, 200);
});

test('report attaches id/hostname/username/os from sysinfo body', () => {
  const { core } = setup();
  const s = core.create('once');
  assert.equal(core.report(s.token, 'sysinfo', SYSINFO), true);
  const got = core.get(s.token);
  assert.equal(got.rustdeskId, '123456789');
  assert.equal(got.hostname, 'TEST-PC');
  assert.equal(got.username, 'jane');
  assert.equal(got.os, 'windows / Windows 11 Pro');
  assert.equal(got.cpu, undefined);
});

test('heartbeat updates lastSeen', () => {
  const { core, advance, now } = setup();
  const s = core.create('once');
  core.report(s.token, 'heartbeat', { id: '1' });
  advance(15000);
  core.report(s.token, 'heartbeat', { id: '1' });
  assert.equal(core.get(s.token).lastSeen, now());
});

test('report on unknown token returns false and creates nothing', () => {
  const { core } = setup();
  assert.equal(core.report('Fbc_-0123456789xyzABCD', 'sysinfo', SYSINFO), false);
  assert.equal(core.list().length, 0);
});

test('once session accepts reports 20 min after creation and rejects after 2 h', () => {
  const { core, advance } = setup();
  const s = core.create('once');
  advance(20 * MIN);
  assert.equal(core.report(s.token, 'sysinfo', SYSINFO), true);
  advance(100 * MIN + 1);
  assert.equal(core.report(s.token, 'heartbeat', {}), false);
  assert.equal(core.get(s.token), undefined);
});

test('a new once session is asking for help until it expires', () => {
  const { core } = setup();
  const s = core.create('once');
  assert.deepEqual(core.list({ askingOnly: true }).map((x) => x.token), [s.token]);
});

test('keep session is handed to onSave and restored', () => {
  const first = setup();
  const s = first.core.create('keep');
  first.core.report(s.token, 'sysinfo', SYSINFO);
  const latest = first.saved.at(-1);
  assert.equal(latest.length, 1);
  assert.equal(latest[0].hostname, 'TEST-PC');
  const second = setup(latest);
  assert.equal(second.core.get(s.token).hostname, 'TEST-PC');
  assert.equal(second.core.report(s.token, 'heartbeat', { id: '1' }), true);
});

test('kept client is not asking until ask() is called', () => {
  const { core } = setup();
  const s = core.create('keep');
  core.report(s.token, 'sysinfo', SYSINFO);
  assert.equal(core.list({ askingOnly: true }).length, 1, 'just downloaded: asking');
  const later = setup(core.list().filter((x) => x.mode === 'keep').map((x) => ({ ...x, askingUntil: 0 })));
  assert.equal(later.core.list({ askingOnly: true }).length, 0);
  assert.equal(later.core.ask(s.token), true);
  assert.deepEqual(later.core.list({ askingOnly: true }).map((x) => x.token), [s.token]);
});

test('asking expires after 2 h', () => {
  const { core, advance } = setup();
  const s = core.create('keep');
  core.ask(s.token);
  advance(120 * MIN + 1);
  assert.equal(core.list({ askingOnly: true }).length, 0);
  assert.ok(core.get(s.token), 'kept client itself remains');
});

test('ask on an unknown token returns false', () => {
  const { core } = setup();
  assert.equal(core.ask('Abc_-0123456789xyzABCD'), false);
});

test('ask on a still-valid once session marks it asking again and extends it 2 h', () => {
  const { core, advance, now } = setup();
  const once = core.create('once');
  advance(100 * MIN);
  assert.equal(core.ask(once.token), true);
  const got = core.get(once.token);
  assert.equal(got.expiresAt, now() + 120 * MIN);
  assert.equal(got.askingUntil, now() + 120 * MIN);
  advance(119 * MIN);
  assert.ok(core.get(once.token), 'still there 3h39m after creation because it was asked again');
});

test('ask on an expired once session returns false', () => {
  const { core, advance } = setup();
  const once = core.create('once');
  advance(120 * MIN + 1);
  assert.equal(core.ask(once.token), false);
});

test('remove deletes a kept client and reports the new list', () => {
  const { core, saved } = setup();
  const s = core.create('keep');
  assert.equal(core.remove(s.token), true);
  assert.equal(saved.at(-1).length, 0);
  assert.equal(core.remove(s.token), false);
});

test('log lines carry token8 only', () => {
  const { core, logs } = setup();
  const s = core.create('once');
  core.report(s.token, 'sysinfo', SYSINFO);
  core.report(s.token, 'heartbeat', {});
  assert.deepEqual(logs.map((l) => l.event), ['created', 'first-report']);
  assert.equal(logs[0].token8, s.token.slice(0, 8));
  assert.equal(logs[1].hostname, 'TEST-PC');
  assert.ok(!JSON.stringify(logs).includes(s.token));
});

test('list returns copies, most recently seen first', () => {
  const { core, advance } = setup();
  const a = core.create('once');
  const b = core.create('keep');
  core.report(a.token, 'heartbeat', {});
  advance(1000);
  core.report(b.token, 'heartbeat', {});
  const list = core.list();
  assert.deepEqual(list.map((x) => x.token), [b.token, a.token]);
  list[0].hostname = 'tampered';
  assert.notEqual(core.get(b.token).hostname, 'tampered');
});

test('long and non-string fields are capped or ignored', () => {
  const { core } = setup();
  const s = core.create('once');
  core.report(s.token, 'sysinfo', { id: 123, hostname: 'x'.repeat(500), username: { a: 1 } });
  const got = core.get(s.token);
  assert.equal(got.rustdeskId, undefined);
  assert.equal(got.hostname.length, 128);
  assert.equal(got.username, undefined);
});

test('ignores malformed kept entries', () => {
  const { core } = setup([null, { token: 5 }, { token: 'Abc_-0123456789xyzABCD', mode: 'once' }]);
  assert.equal(core.list().length, 0);
});

test('once sessions are saved too and restored after a restart while still valid', () => {
  const first = setup();
  const s = first.core.create('once');
  first.core.report(s.token, 'sysinfo', SYSINFO);
  const latest = first.saved.at(-1);
  assert.deepEqual(latest.map((x) => x.token), [s.token]);
  const second = setup(latest);
  assert.equal(second.core.get(s.token).hostname, 'TEST-PC');
  assert.equal(second.core.list({ askingOnly: true }).length, 1);
});

test('expired once sessions are not restored', () => {
  const first = setup();
  const s = first.core.create('once');
  const restored = setup(first.saved.at(-1).map((x) => ({ ...x, expiresAt: 1 })));
  assert.equal(restored.core.get(s.token), undefined);
});

test('done() ends the current request for help but keeps the client on file', () => {
  const { core } = setup();
  const s = core.create('keep');
  core.report(s.token, 'sysinfo', SYSINFO);
  assert.equal(core.done(s.token), true);
  assert.equal(core.list({ askingOnly: true }).length, 0);
  assert.ok(core.get(s.token), 'client still on file');
  assert.equal(core.done('Abc_-0123456789xyzABCD'), false);
});

test('identify() records the RustDesk ID the client typed', () => {
  const { core } = setup();
  const s = core.create('keep');
  assert.equal(core.identify(s.token, '452258284'), true);
  assert.equal(core.get(s.token).rustdeskId, '452258284');
  assert.ok(core.get(s.token).lastSeen);
  assert.equal(core.identify('Abc_-0123456789xyzABCD', '1'), false);
});

test('reportById updates every session of a known PC and ignores unknown IDs', () => {
  const { core, advance, now } = setup();
  const a = core.create('keep');
  core.report(a.token, 'sysinfo', { id: '452258284', hostname: 'OLD-NAME' });
  advance(60_000);
  assert.equal(core.reportById('452258284', 'sysinfo', { id: '452258284', hostname: 'LAPTOP' }), 1);
  assert.equal(core.get(a.token).hostname, 'LAPTOP');
  assert.equal(core.get(a.token).lastSeen, now());
  assert.equal(core.reportById('999999999', 'heartbeat', { id: '999999999' }), 0);
  assert.equal(core.list().length, 1, 'unknown PC does not create an entry');
});

test('setRef files a PC under a client, survives a restart, and refuses junk', () => {
  let saved = [];
  const a = createSessionCore({ onSave: (l) => { saved = l; } });
  const s = a.create('keep');
  assert.equal(a.setRef(s.token, 'abc-1'), true);
  assert.equal(a.setRef(s.token, 'no spaces!'), false);
  assert.equal(a.setRef('missing', 'abc'), false);
  assert.equal(createSessionCore({ saved }).get(s.token).clientRef, 'abc-1');
  assert.equal(a.setRef(s.token, null), true);
  assert.equal(a.get(s.token).clientRef, null);
});

test('setLabel names a PC, survives a restart, trims, clears and refuses junk', () => {
  let saved = [];
  const a = createSessionCore({ onSave: (l) => { saved = l; } });
  const s = a.create('keep');
  assert.equal(a.setLabel(s.token, "  Svetlana's laptop  "), true);
  assert.equal(createSessionCore({ saved }).get(s.token).label, "Svetlana's laptop");
  assert.equal(a.setLabel(s.token, 'x'.repeat(61)), false);
  assert.equal(a.setLabel(s.token, 'bad\u0007name'), false);
  assert.equal(a.setLabel('missing', 'abc'), false);
  assert.equal(a.setLabel(s.token, ''), true);
  assert.equal(a.get(s.token).label, null);
});

test('addKnown puts a PC back by its RustDesk ID and name; its installed app then reports to it', () => {
  const a = createSessionCore();
  const s = a.addKnown('452258284', "Svetlana's laptop");
  assert.equal(s.mode, 'keep');
  assert.equal(a.get(s.token).rustdeskId, '452258284');
  assert.equal(a.get(s.token).label, "Svetlana's laptop");
  assert.equal(a.reportById('452258284', 'heartbeat', { hostname: 'svetlana-lp' }), 1);
  assert.equal(a.addKnown('12', 'x'), null, 'not a RustDesk ID');
  assert.equal(a.addKnown('452258284', 'again').token, s.token, 'same ID: same entry, renamed');
  assert.equal(a.get(s.token).label, 'again');
});

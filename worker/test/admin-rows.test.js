'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { groupAsking, ONLINE_MS } = require('../public/remote/admin/rows.js');

const NOW = 1_800_000_000_000;

test('one row per PC: the most recently seen session wins', () => {
  const rows = groupAsking([
    { token: 'a', mode: 'keep', rustdeskId: '452258284', hostname: 'LAPTOP', lastSeen: NOW - 60_000 },
    { token: 'b', mode: 'once', rustdeskId: '452258284', hostname: 'LAPTOP', lastSeen: NOW - 5_000 },
    { token: 'c', mode: 'once', rustdeskId: '999', hostname: 'OTHER', lastSeen: NOW - 1_000 },
  ], NOW);
  assert.deepEqual(rows.map((r) => r.token), ['c', 'b']);
  assert.deepEqual(rows.find((r) => r.token === 'b').tokens.sort(), ['a', 'b']);
});

test('online when seen within the last 45 seconds', () => {
  assert.equal(ONLINE_MS, 45_000);
  const [r1] = groupAsking([{ token: 'a', rustdeskId: '1', lastSeen: NOW - 44_000 }], NOW);
  const [r2] = groupAsking([{ token: 'b', rustdeskId: '2', lastSeen: NOW - 46_000 }], NOW);
  assert.equal(r1.online, true);
  assert.equal(r2.online, false);
});

test('sessions not yet reported are kept as "waiting" rows, online first', () => {
  const rows = groupAsking([
    { token: 'w', mode: 'once', createdAt: NOW - 2_000 },
    { token: 'o', mode: 'once', rustdeskId: '1', lastSeen: NOW - 1_000 },
    { token: 's', mode: 'once', rustdeskId: '2', lastSeen: NOW - 600_000 },
  ], NOW);
  assert.deepEqual(rows.map((r) => [r.token, r.state]), [['o', 'online'], ['w', 'waiting'], ['s', 'closed']]);
});

// VP Remote reports by itself whenever it runs, so a kept client that stopped reporting is NOT ready:
// showing it as "installed, click Connect" sent the engineer to an offline PC (29 Nov laptop test).
test('a kept client that stopped reporting is "closed" (not running), never "installed"', () => {
  const rows = groupAsking([
    { token: 'k', mode: 'keep', rustdeskId: '1', lastSeen: NOW - 600_000 },
    { token: 's', mode: 'once', rustdeskId: '2', lastSeen: NOW - 600_000 },
  ], NOW);
  assert.deepEqual(rows.map((r) => [r.token, r.state]), [['k', 'closed'], ['s', 'closed']]);
});

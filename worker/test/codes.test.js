'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createCodeStore } = require('../src/core/codes');

const MIN15 = 15 * 60 * 1000;

function clock(start = 1_000_000) {
  let t = start;
  return { now: () => t, advance: (ms) => { t += ms; } };
}

test('issue returns 6 digits incl. leading zeros allowed', () => {
  const store = createCodeStore();
  for (let i = 0; i < 200; i++) {
    const { code, expiresAt } = store.issue();
    assert.match(code, /^\d{6}$/);
    assert.ok(expiresAt > Date.now());
  }
});

test('no duplicate live codes', () => {
  const store = createCodeStore();
  const seen = new Set();
  for (let i = 0; i < 2000; i++) seen.add(store.issue().code);
  assert.equal(seen.size, 2000);
});

test('redeem accepts the code typed with a space or a dash', () => {
  const store = createCodeStore();
  const a = store.issue().code;
  const b = store.issue().code;
  assert.deepEqual(store.redeem(`${a.slice(0, 3)} ${a.slice(3)}`), { ok: true });
  assert.deepEqual(store.redeem(`${b.slice(0, 3)}-${b.slice(3)}`), { ok: true });
});

test('second redeem of same code fails', () => {
  const store = createCodeStore();
  const { code } = store.issue();
  assert.deepEqual(store.redeem(code), { ok: true });
  assert.deepEqual(store.redeem(code), { ok: false });
});

test('expired code fails', () => {
  const c = clock();
  const store = createCodeStore({ now: c.now });
  const { code, expiresAt } = store.issue();
  assert.equal(expiresAt, c.now() + MIN15);
  c.advance(MIN15 + 1);
  assert.deepEqual(store.redeem(code), { ok: false });
});

test('redeem rejects junk input', () => {
  const store = createCodeStore();
  for (const junk of ['', '12345', '1234567', 'abcdef', null, undefined, 123456]) {
    assert.deepEqual(store.redeem(junk), { ok: false });
  }
});

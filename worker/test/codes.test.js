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

test('live codes survive a restart via initial/onChange', () => {
  let saved = [];
  const a = createCodeStore({ onChange: (entries) => { saved = entries; } });
  const { code } = a.issue();
  const b = createCodeStore({ initial: saved });
  assert.deepEqual(b.redeem(code), { ok: true });
});

test('redeemed and expired codes are dropped from what is saved', () => {
  let t = 1_000_000;
  let saved = [];
  const a = createCodeStore({ now: () => t, onChange: (entries) => { saved = entries; } });
  const first = a.issue().code;
  a.issue();
  a.redeem(first);
  assert.equal(saved.length, 1);
  t += 16 * 60 * 1000;
  a.issue();
  assert.equal(saved.length, 1);
});

test('restored codes ignore junk and expired entries', () => {
  const b = createCodeStore({ initial: [['abc', Date.now() + 60000], ['123456', 0], null, ['654321', Date.now() + 60000]] });
  assert.deepEqual(b.redeem('123456'), { ok: false });
  assert.deepEqual(b.redeem('654321'), { ok: true });
});

test('a code made for a client gives that client back when redeemed, and survives a restart', () => {
  let saved = [];
  const a = createCodeStore({ onChange: (e) => { saved = e; } });
  const { code, ref } = a.issue('client-123');
  assert.equal(ref, 'client-123');
  const b = createCodeStore({ initial: saved });
  assert.deepEqual(b.redeem(code), { ok: true, ref: 'client-123' });
  assert.throws(() => a.issue('bad ref!'), /Bad ref/);
});

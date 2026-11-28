'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createLimiter } = require('../src/core/rate-limit');

const MIN = 60 * 1000;

function setup() {
  let t = 5_000_000;
  const limiter = createLimiter({ now: () => t });
  return { limiter, advance: (ms) => { t += ms; } };
}

test('blocked after 5 fails within window', () => {
  const { limiter } = setup();
  for (let i = 0; i < 5; i++) limiter.fail('1.2.3.4');
  assert.equal(limiter.isBlocked('1.2.3.4'), true);
  assert.equal(limiter.isBlocked('5.6.7.8'), false);
});

test('not blocked after 4', () => {
  const { limiter } = setup();
  for (let i = 0; i < 4; i++) limiter.fail('1.2.3.4');
  assert.equal(limiter.isBlocked('1.2.3.4'), false);
});

test('unblocked after blockMs', () => {
  const { limiter, advance } = setup();
  for (let i = 0; i < 5; i++) limiter.fail('1.2.3.4');
  advance(15 * MIN - 1);
  assert.equal(limiter.isBlocked('1.2.3.4'), true);
  advance(2);
  assert.equal(limiter.isBlocked('1.2.3.4'), false);
});

test("old fails outside window don't count", () => {
  const { limiter, advance } = setup();
  for (let i = 0; i < 4; i++) limiter.fail('1.2.3.4');
  advance(15 * MIN + 1);
  limiter.fail('1.2.3.4');
  assert.equal(limiter.isBlocked('1.2.3.4'), false);
});

test('IPv6 addresses in the same /64 share one counter', () => {
  const { limiter } = setup();
  for (let i = 1; i <= 5; i++) limiter.fail(`2001:db8:1:2::${i.toString(16)}`);
  assert.equal(limiter.isBlocked('2001:db8:1:2:ffff:ffff:ffff:ffff'), true);
  assert.equal(limiter.isBlocked('2001:0db8:0001:0002:0000:0000:0000:00aa'), true, 'same /64 written in full');
  assert.equal(limiter.isBlocked('2001:db8:1:3::1'), false, 'different /64');
});

test('site-wide budget: 30 wrong codes in 15 min from any addresses pauses everyone for 5 min', () => {
  const { limiter, advance } = setup();
  for (let i = 0; i < 30; i++) limiter.fail(`198.51.100.${i}`);
  assert.equal(limiter.isBlocked('203.0.113.99'), true, 'fresh address is paused too');
  advance(5 * MIN - 1);
  assert.equal(limiter.isBlocked('203.0.113.99'), true);
  advance(2);
  assert.equal(limiter.isBlocked('203.0.113.99'), false);
});

test('29 wrong codes across addresses do not pause everyone', () => {
  const { limiter } = setup();
  for (let i = 0; i < 29; i++) limiter.fail(`198.51.100.${i}`);
  assert.equal(limiter.isBlocked('203.0.113.99'), false);
});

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

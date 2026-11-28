'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

function readJsonc(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  return JSON.parse(text);
}

test('engineer settings edited in the Cloudflare dashboard survive redeploys (keep_vars)', () => {
  const cfg = readJsonc(path.join(__dirname, '..', 'wrangler.jsonc'));
  assert.equal(cfg.keep_vars, true);
});

test('SETUP.md tells engineers about free-plan limits for kept clients', () => {
  const setup = fs.readFileSync(path.join(__dirname, '..', '..', 'SETUP.md'), 'utf8');
  assert.match(setup, /100,000 requests a day/);
  assert.match(setup, /Workers Paid/);
});

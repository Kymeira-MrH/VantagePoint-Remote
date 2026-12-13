'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cleanCode, formatCode, isWindowsDesktop, keepStore, outcome, side, placement } = require('../public/box.js');

test('cleanCode keeps up to 6 digits', () => {
  assert.equal(cleanCode('482 913'), '482913');
  assert.equal(cleanCode('48-29-13x9'), '482913');
  assert.equal(cleanCode(''), '');
});

test('formatCode groups 3 + 3', () => {
  assert.equal(formatCode('482913'), '482 913');
  assert.equal(formatCode('48'), '48');
});

test('isWindowsDesktop: Windows PCs yes; Mac, phones, tablets no', () => {
  assert.equal(isWindowsDesktop('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36'), true);
  assert.equal(isWindowsDesktop('Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 Safari/605.1.15'), false);
  assert.equal(isWindowsDesktop('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) Mobile/15E148'), false);
  assert.equal(isWindowsDesktop('Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile Safari/537.36'), false);
  assert.equal(isWindowsDesktop('Mozilla/5.0 (Windows Phone 10.0; Android 6.0.1) Mobile'), false);
});

test('keepStore survives a storage that throws', () => {
  const broken = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } };
  const store = keepStore(broken, 'k');
  assert.equal(store.get(), null);
  store.set('Abc_-0123456789xyzABCD');
  store.clear();
});

test('keepStore round trip and rejects junk', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const store = keepStore(storage, 'k');
  store.set('Abc_-0123456789xyzABCD');
  assert.equal(store.get(), 'Abc_-0123456789xyzABCD');
  mem.set('k', 'not-a-token');
  assert.equal(store.get(), null);
  store.clear();
  assert.equal(mem.has('k'), false);
});

test('side defaults to right; data-position="left" moves it left', () => {
  assert.equal(side(undefined), 'right');
  assert.equal(side('left'), 'left');
  assert.equal(side('LEFT'), 'left');
  assert.equal(side('middle'), 'right');
});

test('placement: a header link replaces the floating button and the panel drops from the top', () => {
  assert.deepEqual(placement({ hasHeaderLink: false, position: undefined }), { floating: true, side: 'right', top: false });
  assert.deepEqual(placement({ hasHeaderLink: false, position: 'left' }), { floating: true, side: 'left', top: false });
  assert.deepEqual(placement({ hasHeaderLink: true, position: undefined }), { floating: false, side: 'right', top: true });
});

test('outcome maps API answers to box states', () => {
  assert.deepEqual(outcome(200, { download: '/api/remote/download/x' }), { state: 'download', download: '/api/remote/download/x', keepToken: null, lastToken: null });
  assert.deepEqual(outcome(200, { download: '/d', keepToken: 'k', lastToken: 'k' }), { state: 'download', download: '/d', keepToken: 'k', lastToken: 'k' });
  assert.deepEqual(outcome(200, { download: '/d', lastToken: 'l' }), { state: 'download', download: '/d', keepToken: null, lastToken: 'l' });
  assert.deepEqual(outcome(200, { open: true, keepToken: 'k' }), { state: 'open', keepToken: 'k' });
  assert.deepEqual(outcome(200, { start: true, download: '/d', keepToken: 'k', lastToken: 'k' }), { state: 'start', download: '/d', keepToken: 'k', lastToken: 'k' });
  assert.deepEqual(outcome(400, { error: 'Code not valid.' }), { state: 'error', message: 'Code not valid.' });
  assert.deepEqual(outcome(500, {}), { state: 'error', message: 'Something went wrong. Please ring your engineer.' });
});

test('keepStore works when merely reading localStorage throws (site data blocked)', () => {
  const store = keepStore(() => { throw new Error('SecurityError'); }, 'k');
  assert.equal(store.get(), null);
  assert.doesNotThrow(() => store.set('Abc_-0123456789xyzABCD'));
  assert.doesNotThrow(() => store.clear());
});

test('keepStore reads storage through a getter, so the box can start before touching localStorage', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  const store = keepStore(() => storage, 'k');
  store.set('Abc_-0123456789xyzABCD');
  assert.equal(store.get(), 'Abc_-0123456789xyzABCD');
});

test('box.js never reads localStorage outside keepStore', () => {
  const src = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'public', 'box.js'), 'utf8');
  assert.doesNotMatch(src, /keepStore\(root\.localStorage/);
});

test('placement: data-position="top-right" floats the button at the top right and drops the panel down', () => {
  assert.deepEqual(placement({ hasHeaderLink: false, position: 'top-right' }), { floating: true, side: 'right', top: true });
  assert.deepEqual(placement({ hasHeaderLink: false, position: 'top-left' }), { floating: true, side: 'left', top: true });
});

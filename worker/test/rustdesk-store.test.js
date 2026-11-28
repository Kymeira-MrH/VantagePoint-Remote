'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { createRustdeskStore, RUSTDESK_URL } = require('../src/rustdesk-store');

const BYTES = new TextEncoder().encode('MZ-official-rustdesk');
const SHA = crypto.createHash('sha256').update(BYTES).digest('hex');

function fakeBucket(initial = {}) {
  const objects = new Map(Object.entries(initial));
  const puts = [];
  return {
    puts,
    async get(key) {
      const b = objects.get(key);
      return b ? { body: new Blob([b]).stream(), size: b.length } : null;
    },
    async put(key, value) {
      const b = new Uint8Array(value);
      objects.set(key, b);
      puts.push(key);
    },
  };
}

test('serves the stored copy without fetching', async () => {
  const bucket = fakeBucket({ [`rustdesk-${SHA}.exe`]: BYTES });
  const store = createRustdeskStore({ bucket, sha256: SHA, fetchFn: async () => { throw new Error('should not fetch'); } });
  const exe = await store.getExe();
  assert.equal(exe.size, BYTES.length);
});

test('first use fetches the official release, checks the hash and stores it', async () => {
  const bucket = fakeBucket();
  let fetched = null;
  const store = createRustdeskStore({ bucket, sha256: SHA, fetchFn: async (url) => { fetched = url; return new Response(BYTES); } });
  const exe = await store.getExe();
  assert.equal(fetched, RUSTDESK_URL);
  assert.equal(exe.size, BYTES.length);
  assert.deepEqual(bucket.puts, [`rustdesk-${SHA}.exe`]);
  assert.deepEqual(new Uint8Array(await new Response(exe.body).arrayBuffer()), BYTES);
});

test('a download with the wrong hash is refused and not stored', async () => {
  const bucket = fakeBucket();
  const store = createRustdeskStore({ bucket, sha256: 'f'.repeat(64), fetchFn: async () => new Response(BYTES) });
  assert.equal(await store.getExe(), null);
  assert.equal(bucket.puts.length, 0);
});

test('a failed download returns null', async () => {
  const store = createRustdeskStore({ bucket: fakeBucket(), sha256: SHA, fetchFn: async () => new Response('nope', { status: 404 }) });
  assert.equal(await store.getExe(), null);
});

test('only GitHub release URL for 1.5.3 is used', () => {
  assert.equal(RUSTDESK_URL, 'https://github.com/rustdesk/rustdesk/releases/download/1.5.3/rustdesk-1.5.3-x86_64.exe');
});

test('the app download address can be configured (e.g. the VP Remote build)', async () => {
  const bucket = fakeBucket();
  let fetched = null;
  const store = createRustdeskStore({ bucket, sha256: SHA, url: 'https://github.com/Kymeira-MrH/vp-remote-app/releases/download/x/vp.exe', fetchFn: async (u) => { fetched = u; return new Response(BYTES); } });
  await store.getExe();
  assert.equal(fetched, 'https://github.com/Kymeira-MrH/vp-remote-app/releases/download/x/vp.exe');
});

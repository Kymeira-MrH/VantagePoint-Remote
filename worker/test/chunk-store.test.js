'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createChunkStore, CHUNK_SIZE } = require('../src/chunk-store');

function fakeStorage() {
  const map = new Map();
  return {
    map,
    async get(k) { return map.get(k); },
    async put(k, v) {
      if (v instanceof Uint8Array && v.byteLength > 2 * 1024 * 1024) throw new Error('value too large');
      map.set(k, v);
    },
  };
}

test('large files are stored in pieces under the 2 MB value limit and read back whole', async () => {
  const storage = fakeStorage();
  const store = createChunkStore(storage);
  const bytes = new Uint8Array(CHUNK_SIZE * 3 + 12345).map((_, i) => i % 251);
  await store.put('rustdesk-abc.exe', bytes.buffer);
  for (const [, v] of storage.map) if (v instanceof Uint8Array) assert.ok(v.byteLength <= CHUNK_SIZE);
  const obj = await store.get('rustdesk-abc.exe');
  assert.equal(obj.size, bytes.length);
  assert.deepEqual(new Uint8Array(await new Response(obj.body).arrayBuffer()), bytes);
});

test('missing file returns null', async () => {
  assert.equal(await createChunkStore(fakeStorage()).get('nope'), null);
});

test('a half-written file (missing piece) returns null rather than a broken download', async () => {
  const storage = fakeStorage();
  const store = createChunkStore(storage);
  await store.put('f', new Uint8Array(CHUNK_SIZE * 2).buffer);
  storage.map.delete('f:chunk:1');
  assert.equal(await store.get('f'), null);
});

test('pieces stay under the platform limit', () => {
  assert.ok(CHUNK_SIZE <= 2 * 1024 * 1024);
});

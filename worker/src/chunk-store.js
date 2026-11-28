'use strict';
// Stores a large file in Durable Object storage, which takes at most 2 MB per value, by splitting it
// into 1 MiB pieces. Free on every Cloudflare plan, unlike R2 (which needs a payment card to enable).
// The manifest is written last, so a half-written file never looks complete.

const CHUNK_SIZE = 1024 * 1024;

/**
 * @param {{get(key: string): Promise<any>, put(key: string, value: any): Promise<void>}} storage
 * @returns {{get(key: string): Promise<{body: ReadableStream, size: number} | null>,
 *   put(key: string, value: ArrayBuffer): Promise<void>}}
 */
function createChunkStore(storage) {
  const chunkKey = (key, i) => `${key}:chunk:${i}`;
  const manifestKey = (key) => `${key}:manifest`;

  async function put(key, value) {
    const bytes = new Uint8Array(value);
    const chunks = Math.ceil(bytes.byteLength / CHUNK_SIZE);
    for (let i = 0; i < chunks; i++) {
      await storage.put(chunkKey(key, i), bytes.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE));
    }
    await storage.put(manifestKey(key), { chunks, size: bytes.byteLength });
  }

  async function get(key) {
    const manifest = await storage.get(manifestKey(key));
    if (!manifest || !Number.isInteger(manifest.chunks)) return null;
    const parts = [];
    for (let i = 0; i < manifest.chunks; i++) {
      const part = await storage.get(chunkKey(key, i));
      if (!(part instanceof Uint8Array)) return null;
      parts.push(part);
    }
    return { body: new Blob(parts).stream(), size: manifest.size };
  }

  return { get, put };
}

module.exports = { createChunkStore, CHUNK_SIZE };

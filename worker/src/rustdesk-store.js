'use strict';
// The pinned RustDesk client, kept in the app's own storage. On first use it is fetched from RustDesk's official GitHub release,
// checked against RUSTDESK_SHA256 and stored, so engineers never upload it by hand.

const RUSTDESK_URL = 'https://github.com/rustdesk/rustdesk/releases/download/1.5.3/rustdesk-1.5.3-x86_64.exe';

function toHex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * @param {{bucket: {get: Function, put: Function}, sha256: string, url?: string, fetchFn?: typeof fetch}} opts
 */
function createRustdeskStore({ bucket, sha256, url = RUSTDESK_URL, fetchFn = fetch }) {
  const key = `rustdesk-${sha256}.exe`;

  async function fetchAndStore() {
    const res = await fetchFn(url);
    if (!res.ok) {
      console.error(`RustDesk download failed: ${res.status}`);
      return false;
    }
    const bytes = await res.arrayBuffer();
    const got = toHex(await crypto.subtle.digest('SHA-256', bytes));
    if (got !== sha256) {
      console.error(`RustDesk download hash ${got} does not match RUSTDESK_SHA256; not stored`);
      return false;
    }
    await bucket.put(key, bytes, { httpMetadata: { contentType: 'application/vnd.microsoft.portable-executable' } });
    return true;
  }

  /** @returns {Promise<{body: ReadableStream, size: number} | null>} */
  async function getExe() {
    let obj = await bucket.get(key);
    if (!obj && (await fetchAndStore())) obj = await bucket.get(key);
    return obj ? { body: obj.body, size: obj.size } : null;
  }

  return { getExe };
}

module.exports = { createRustdeskStore, RUSTDESK_URL };

'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// Cloudflare Workers forbid random values, timers and I/O at global scope. Loading our modules must do none.
test('modules do no random/timer work when loaded', () => {
  const src = path.join(__dirname, '..', 'src');
  const files = ['public.js', 'admin.js', 'settings.js', 'access.js', 'core/codes.js', 'core/rate-limit.js', 'core/sessions.js', 'core/rustdesk-name.js', 'rustdesk-store.js', 'chunk-store.js'];
  const saved = { uuid: crypto.randomUUID, values: crypto.getRandomValues, setTimeout: globalThis.setTimeout };
  const boom = () => { throw new Error('called at load time'); };
  try {
    crypto.randomUUID = boom;
    crypto.getRandomValues = boom;
    globalThis.setTimeout = boom;
    for (const f of files) {
      const full = path.join(src, f);
      delete require.cache[require.resolve(full)];
      assert.doesNotThrow(() => require(full), f);
    }
  } finally {
    crypto.randomUUID = saved.uuid;
    crypto.getRandomValues = saved.values;
    globalThis.setTimeout = saved.setTimeout;
  }
});

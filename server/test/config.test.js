'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadConfig } = require('../src/config');

const EXAMPLE = path.join(__dirname, '..', 'config.example.json');

function writeTemp(overrides) {
  const base = JSON.parse(fs.readFileSync(EXAMPLE, 'utf8'));
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'vpr-cfg-')), 'config.json');
  fs.writeFileSync(file, JSON.stringify({ ...base, ...overrides }));
  return file;
}

test('loads example config with defaults applied', () => {
  const c = loadConfig(EXAMPLE);
  assert.equal(c.publicPort, 8080);
  assert.equal(c.engineerPort, 8081);
  assert.equal(c.dataDir, path.resolve(path.dirname(EXAMPLE), 'data'));
  assert.equal(c.trustCloudflare, true);
  assert.equal(c.brand.accent, '#f5b335');
  assert.equal(c.engineer.name, 'Ashley');
  assert.ok(Object.isFrozen(c));
});

test('throws "publicBaseUrl must start with https://" for http://x', () => {
  assert.throws(() => loadConfig(writeTemp({ publicBaseUrl: 'http://x' })), /publicBaseUrl must start with https:\/\//);
});

test('throws "allowedOrigins required" when empty', () => {
  assert.throws(() => loadConfig(writeTemp({ allowedOrigins: [] })), /allowedOrigins required/);
});

test('strips trailing slash from publicBaseUrl', () => {
  assert.equal(loadConfig(writeTemp({ publicBaseUrl: 'https://remote.example.com/' })).publicBaseUrl, 'https://remote.example.com');
});

test('allows http://127.0.0.1 publicBaseUrl only when allowInsecureForLocalTest is true AND env VP_REMOTE_E2E=1', () => {
  const file = writeTemp({ publicBaseUrl: 'http://127.0.0.1:8080', allowInsecureForLocalTest: true });
  const saved = process.env.VP_REMOTE_E2E;
  try {
    delete process.env.VP_REMOTE_E2E;
    assert.throws(() => loadConfig(file), /publicBaseUrl must start with https:\/\//);
    process.env.VP_REMOTE_E2E = '1';
    assert.equal(loadConfig(file).publicBaseUrl, 'http://127.0.0.1:8080');
    assert.throws(() => loadConfig(writeTemp({ publicBaseUrl: 'http://127.0.0.1:8080' })), /publicBaseUrl must start with https:\/\//);
  } finally {
    if (saved === undefined) delete process.env.VP_REMOTE_E2E; else process.env.VP_REMOTE_E2E = saved;
  }
});

test('rejects a bad accent colour', () => {
  assert.throws(() => loadConfig(writeTemp({ brand: { title: 'X', accent: 'red' } })), /brand.accent/);
});

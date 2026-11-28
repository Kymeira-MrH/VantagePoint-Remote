'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

/** A frozen Config like loadConfig returns, with a small fake exe on disk. */
function makeConfig(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vpr-app-'));
  const exe = path.join(dir, 'fake-rustdesk.exe');
  fs.writeFileSync(exe, Buffer.from('MZ-fake-rustdesk-bytes'));
  return Object.freeze({
    publicPort: 0,
    engineerPort: 0,
    publicBaseUrl: 'https://remote.example.com',
    allowedOrigins: ['https://www.example.com'],
    rustdeskExe: exe,
    rustdeskSha256: 'unused-in-app-tests',
    dataDir: path.join(dir, 'data'),
    trustCloudflare: true,
    engineer: { name: 'Ashley', phone: '01234 567890' },
    brand: { title: 'Boondock Remote Support', logoUrl: '', accent: '#f5b335' },
    hours: { days: [1, 2, 3, 4, 5], open: '09:00', close: '17:30' },
    ...overrides,
  });
}

async function listen(server) {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) };
}

module.exports = { makeConfig, listen };

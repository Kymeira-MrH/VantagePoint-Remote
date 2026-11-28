// Downloads the official RustDesk 1.5.3 Windows client, checks its SHA-256 against the pinned value,
// and uploads it to the R2 bucket with that hash as metadata (the Worker refuses to serve anything else).
// Usage: node scripts/fetch-rustdesk.mjs [--local]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const URL_EXE = 'https://github.com/rustdesk/rustdesk/releases/download/1.5.3/rustdesk-1.5.3-x86_64.exe';
const SHA256 = '523ba0efbf62a21739961b62c7daaffb44d3da86139c546b364fd4e1333ed249';
const OBJECT = `vp-remote-rustdesk/rustdesk-${SHA256}.exe`;
const local = process.argv.includes('--local');

const res = await fetch(URL_EXE);
if (!res.ok) throw new Error(`Download failed: ${res.status}`);
const bytes = Buffer.from(await res.arrayBuffer());
const got = createHash('sha256').update(bytes).digest('hex');
if (got !== SHA256) throw new Error(`SHA-256 mismatch: got ${got}, expected ${SHA256}. Not uploading.`);

const file = join(mkdtempSync(join(tmpdir(), 'vpr-rd-')), 'rustdesk.exe');
writeFileSync(file, bytes);
const args = ['wrangler', 'r2', 'object', 'put', OBJECT, '--file', file,
  '--content-type', 'application/vnd.microsoft.portable-executable', local ? '--local' : '--remote'];
execFileSync('npx', args, { stdio: 'inherit', shell: process.platform === 'win32' });
console.log(`Uploaded RustDesk 1.5.3 (${bytes.length} bytes, sha256 ${SHA256}) ${local ? 'to local dev storage' : 'to Cloudflare R2'}.`);

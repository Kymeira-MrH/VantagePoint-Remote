'use strict';
// RustDesk reads server settings from its own exe file name (rustdesk 1.5.3, src/custom_server.rs):
// "rustdesk--<config>.exe", <config> = reverse(URL-safe base64(JSON {host,key,api,relay})).
// Unsigned plain JSON is accepted. URL-safe base64 has no "/" or "+", so a full api URL fits.

const PREFIX = 'rustdesk--';
// Windows will not start a program whose full path exceeds 260 characters (MAX_PATH). Keeping the name
// at or under 130 leaves room for long Downloads folders (OneDrive, long user names) and " (1)" suffixes.
const MAX_NAME_LENGTH = 130;

function reverse(s) {
  return [...s].reverse().join('');
}

/**
 * File name that makes the official RustDesk client report to `api`.
 * Only api is written: RustDesk's serde defaults leave host/key/relay empty (its public servers).
 * @param {string} api e.g. https://remote.example.com/r/<token>
 * @returns {string}
 * @throws when the name would exceed MAX_NAME_LENGTH
 */
function encodeRustdeskName(api, prefix = 'rustdesk') {
  if (typeof api !== 'string' || !/^https?:\/\/[^\s]+$/.test(api)) throw new Error('api must be an http(s) URL');
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,30}$/.test(prefix) || prefix.includes('--')) throw new Error('prefix must be letters, digits, - or _');
  const name = `${prefix}--${reverse(Buffer.from(JSON.stringify({ api })).toString('base64url'))}.exe`;
  if (name.length > MAX_NAME_LENGTH) throw new Error(`RustDesk file name too long (${name.length} > ${MAX_NAME_LENGTH})`);
  return name;
}

function tryConfig(part) {
  try {
    const data = Buffer.from(reverse(part.trim()), 'base64url').toString('utf8');
    const obj = JSON.parse(data);
    if (obj === null || typeof obj !== 'object') return null;
    return { host: obj.host ?? '', key: obj.key ?? '', api: obj.api ?? '', relay: obj.relay ?? '' };
  } catch {
    return null;
  }
}

/**
 * Test helper mirroring RustDesk's get_custom_server_from_string (config-string form only).
 * @param {string} fileName
 * @returns {{host: string, key: string, api: string, relay: string}}
 */
function decodeRustdeskName(fileName) {
  let s = fileName;
  if (s.toLowerCase().endsWith('.exe.exe')) s = s.slice(0, -8);
  else if (s.toLowerCase().endsWith('.exe')) s = s.slice(0, -4);
  s = s.replace('-licensed---', '--').replace('-licensed--', '--').replace('-licensed-', '--');
  for (const part of s.split('--')) {
    const direct = tryConfig(part);
    if (direct) return direct;
    if (part.includes('(')) {
      for (const sub of part.split('(')) {
        const found = tryConfig(sub);
        if (found) return found;
      }
    }
  }
  throw new Error('Failed to parse');
}

module.exports = { encodeRustdeskName, decodeRustdeskName, MAX_NAME_LENGTH };

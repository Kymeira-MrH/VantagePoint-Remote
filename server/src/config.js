'use strict';
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = Object.freeze({ publicPort: 8080, engineerPort: 8081, dataDir: './data', trustCloudflare: true });
const DEFAULT_ACCENT = '#f5b335';
const ACCENT_RE = /^#[0-9a-f]{6}$/i;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const LOCAL_TEST_URL_RE = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;

function fail(field, message) {
  throw new Error(`Config: ${field} ${message}`);
}

function requireString(value, field) {
  if (typeof value !== 'string' || value.trim() === '') fail(field, 'required');
  return value.trim();
}

function requirePort(value, field) {
  if (!Number.isInteger(value) || value < 1 || value > 65535) fail(field, 'must be a port number 1-65535');
  return value;
}

function parseBaseUrl(raw) {
  const url = requireString(raw.publicBaseUrl, 'publicBaseUrl').replace(/\/+$/, '');
  const localTestAllowed = raw.allowInsecureForLocalTest === true && process.env.VP_REMOTE_E2E === '1';
  if (url.startsWith('https://')) return url;
  if (localTestAllowed && LOCAL_TEST_URL_RE.test(url)) return url;
  throw new Error('Config: publicBaseUrl must start with https://');
}

function parseOrigins(value) {
  if (!Array.isArray(value) || value.length === 0) throw new Error('Config: allowedOrigins required');
  return Object.freeze(value.map((o, i) => {
    const s = requireString(o, `allowedOrigins[${i}]`).replace(/\/+$/, '');
    if (!/^https?:\/\/[^/]+$/.test(s)) fail(`allowedOrigins[${i}]`, 'must be an origin like https://www.example.com');
    return s;
  }));
}

function parseBrand(value) {
  const b = value || {};
  const accent = b.accent === undefined || b.accent === '' ? DEFAULT_ACCENT : b.accent;
  if (typeof accent !== 'string' || !ACCENT_RE.test(accent)) fail('brand.accent', 'must be a colour like #f5b335');
  const logoUrl = typeof b.logoUrl === 'string' ? b.logoUrl.trim() : '';
  if (logoUrl && !logoUrl.startsWith('https://')) fail('brand.logoUrl', 'must start with https://');
  return Object.freeze({ title: requireString(b.title, 'brand.title'), logoUrl, accent: accent.toLowerCase() });
}

function parseHours(value) {
  const h = value || {};
  if (!Array.isArray(h.days) || h.days.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) fail('hours.days', 'must be day numbers 0 (Sun) to 6 (Sat)');
  if (!TIME_RE.test(h.open || '')) fail('hours.open', 'must be HH:MM');
  if (!TIME_RE.test(h.close || '')) fail('hours.close', 'must be HH:MM');
  return Object.freeze({ days: Object.freeze([...h.days]), open: h.open, close: h.close });
}

/**
 * Load and validate the VP Remote server config.
 * @param {string} file path to config JSON
 * @returns {Readonly<object>} frozen Config
 */
function loadConfig(file) {
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const baseDir = path.dirname(path.resolve(file));
  const engineer = raw.engineer || {};
  return Object.freeze({
    publicPort: requirePort(raw.publicPort ?? DEFAULTS.publicPort, 'publicPort'),
    engineerPort: requirePort(raw.engineerPort ?? DEFAULTS.engineerPort, 'engineerPort'),
    publicBaseUrl: parseBaseUrl(raw),
    allowedOrigins: parseOrigins(raw.allowedOrigins),
    rustdeskExe: path.resolve(baseDir, requireString(raw.rustdeskExe, 'rustdeskExe')),
    rustdeskSha256: requireString(raw.rustdeskSha256, 'rustdeskSha256').toLowerCase(),
    dataDir: path.resolve(baseDir, raw.dataDir ?? DEFAULTS.dataDir),
    trustCloudflare: raw.trustCloudflare ?? DEFAULTS.trustCloudflare,
    engineer: Object.freeze({ name: requireString(engineer.name, 'engineer.name'), phone: requireString(engineer.phone, 'engineer.phone') }),
    brand: parseBrand(raw.brand),
    hours: parseHours(raw.hours),
  });
}

module.exports = { loadConfig };

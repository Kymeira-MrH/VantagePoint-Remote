'use strict';
const { encodeRustdeskName } = require('./core/rustdesk-name');

const DEFAULT_ACCENT = '#f5b335';
// amber: warm dark panel (Boondock mockup). mono: black and white, Syne/Inter, uppercase buttons (VantagePoint).
const THEMES = Object.freeze(['amber', 'mono']);
const ACCENT_RE = /^#[0-9a-f]{6}$/i;
const HOURS_RE = /^([0-6](?:-[0-6])?(?:,[0-6](?:-[0-6])?)*)\s+((?:[01]\d|2[0-3]):[0-5]\d)-((?:[01]\d|2[0-3]):[0-5]\d)$/;
const LOCAL_URL_RE = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/;
const UK = 'Europe/London';
const WEEKDAY = Object.freeze({ Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 });

function str(env, key) {
  const v = env[key];
  return typeof v === 'string' ? v.trim() : '';
}

function required(env, key) {
  const v = str(env, key);
  if (v === '') throw new Error(`Setting ${key} required`);
  return v;
}

function list(env, key) {
  return str(env, key).split(',').map((x) => x.trim()).filter(Boolean);
}

function parseDays(spec) {
  const days = new Set();
  for (const part of spec.split(',')) {
    const [a, b = a] = part.split('-').map(Number);
    if (b < a) throw new Error('Setting HOURS has a backwards day range');
    for (let d = a; d <= b; d++) days.add(d);
  }
  return Object.freeze([...days].sort());
}

function parseHours(raw) {
  const m = HOURS_RE.exec(raw);
  if (!m) throw new Error('Setting HOURS must look like "1-5 09:00-17:30" (0=Sun)');
  return Object.freeze({ days: parseDays(m[1]), open: m[2], close: m[3] });
}

function checkNameFits(url) {
  try {
    encodeRustdeskName(`${url}/r/${'x'.repeat(22)}`);
  } catch {
    throw new Error('Setting PUBLIC_BASE_URL is too long for the RustDesk file name; use a shorter address (e.g. remote.yourdomain.co.uk)');
  }
  return url;
}

function parseBaseUrl(env, devNoAuth) {
  const url = required(env, 'PUBLIC_BASE_URL').replace(/\/+$/, '');
  if (devNoAuth && !LOCAL_URL_RE.test(url)) {
    throw new Error('Setting DEV_NO_AUTH=1 is only for local testing (http://127.0.0.1); remove it on a live site');
  }
  if (url.startsWith('https://')) return checkNameFits(url);
  if (devNoAuth && LOCAL_URL_RE.test(url)) return checkNameFits(url);
  throw new Error('Setting PUBLIC_BASE_URL must start with https://');
}

function parseBrand(env) {
  const accent = str(env, 'BRAND_ACCENT') || DEFAULT_ACCENT;
  if (!ACCENT_RE.test(accent)) throw new Error('Setting BRAND_ACCENT must be a colour like #f5b335');
  const logoUrl = str(env, 'BRAND_LOGO_URL');
  if (logoUrl && !logoUrl.startsWith('https://')) throw new Error('Setting BRAND_LOGO_URL must start with https://');
  const theme = str(env, 'BRAND_THEME') || 'amber';
  if (!THEMES.includes(theme)) throw new Error(`Setting BRAND_THEME must be one of: ${THEMES.join(', ')}`);
  return Object.freeze({ title: required(env, 'BRAND_TITLE'), logoUrl, accent: accent.toLowerCase(), theme });
}

const DEFAULT_CLIENT_URL = 'https://github.com/rustdesk/rustdesk/releases/download/1.5.3/rustdesk-1.5.3-x86_64.exe';

function parseClientUrl(env) {
  const url = str(env, 'CLIENT_URL') || DEFAULT_CLIENT_URL;
  if (!/^https:\/\/[^\s]+\.exe$/.test(url)) throw new Error('Setting CLIENT_URL must be an https:// link to an .exe');
  return url;
}

function parsePrefix(env) {
  const prefix = str(env, 'APP_FILE_PREFIX') || 'rustdesk';
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,30}$/.test(prefix) || prefix.includes('--')) {
    throw new Error('Setting APP_FILE_PREFIX must be letters, digits, - or _ (e.g. VP-Remote)');
  }
  return prefix;
}

/**
 * Engineer settings from Worker vars.
 * @param {Record<string, string>} env
 */
function readSettings(env) {
  const devNoAuth = str(env, 'DEV_NO_AUTH') === '1';
  const adminPassword = str(env, 'ADMIN_PASSWORD');
  if (adminPassword && adminPassword.length < 10) throw new Error('Setting ADMIN_PASSWORD must be at least 10 characters');
  const adminEmails = list(env, 'ADMIN_EMAILS').map((e) => e.toLowerCase());
  // Neither ADMIN_PASSWORD nor ADMIN_EMAILS: the site still runs, and the admin page stays locked until one is set.
  const allowedOrigins = list(env, 'ALLOWED_ORIGINS').map((o) => o.replace(/\/+$/, ''));
  if (allowedOrigins.length === 0) throw new Error('Setting ALLOWED_ORIGINS required');
  return Object.freeze({
    publicBaseUrl: parseBaseUrl(env, devNoAuth),
    allowedOrigins: Object.freeze(allowedOrigins),
    engineer: Object.freeze({ name: required(env, 'ENGINEER_NAME'), phone: required(env, 'ENGINEER_PHONE') }),
    brand: parseBrand(env),
    hours: parseHours(required(env, 'HOURS')),
    adminEmails: Object.freeze(adminEmails),
    // Password sign-in (preferred): ADMIN_USER + ADMIN_PASSWORD (a Cloudflare secret). Without it, Cloudflare Access is used.
    adminUser: (str(env, 'ADMIN_USER') || 'admin').toLowerCase(),
    adminPassword,
    rustdeskSha256: required(env, 'RUSTDESK_SHA256').toLowerCase(),
    // The client app handed out: official RustDesk by default, or a branded build (e.g. VP Remote).
    clientUrl: parseClientUrl(env),
    appFilePrefix: parsePrefix(env),
    appName: (str(env, 'APP_NAME') || 'RustDesk').slice(0, 40),
    poweredBy: str(env, 'POWERED_BY') !== '0',
    devNoAuth,
    // Optional so the website box works before the admin login is set up; admin stays locked until both are set.
    accessTeamDomain: str(env, 'ACCESS_TEAM_DOMAIN').replace(/^https:\/\//, '').replace(/\/+$/, ''),
    accessAud: str(env, 'ACCESS_AUD'),
  });
}

/** Open now in UK local time; close time is exclusive. */
function isOpenNow(hours, date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone: UK, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(date).map((p) => [p.type, p.value]),
  );
  const hhmm = `${parts.hour}:${parts.minute}`;
  return hours.days.includes(WEEKDAY[parts.weekday]) && hhmm >= hours.open && hhmm < hours.close;
}

module.exports = { readSettings, isOpenNow };

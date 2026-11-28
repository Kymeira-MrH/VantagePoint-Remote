'use strict';
const { checkCredentials, makeSessionCookie, clearSessionCookie } = require('./password-auth');

const BODY_LIMIT = 4096;

function redirect(location, cookie) {
  const headers = { Location: location, 'Cache-Control': 'no-store' };
  if (cookie) headers['Set-Cookie'] = cookie;
  return new Response(null, { status: 303, headers });
}

async function readForm(request) {
  const text = (await request.text()).slice(0, BODY_LIMIT);
  const params = new URLSearchParams(text);
  return { user: params.get('user') || '', password: params.get('password') || '' };
}

/**
 * POST /remote/admin/login (form fields user, password). Runs in the hub so the lockout is shared.
 * @param {Request} request
 * @param {{settings: {adminUser: string, adminPassword: string}, limiter: {isBlocked: Function, fail: Function}}} deps
 */
async function handleLogin(request, { settings, limiter }) {
  if (!settings.adminPassword) return redirect('/remote/admin/login?e=setup');
  const ip = `login:${request.headers.get('cf-connecting-ip') || 'unknown'}`;
  if (limiter.isBlocked(ip)) return redirect('/remote/admin/login?e=locked');
  const given = await readForm(request);
  if (!(await checkCredentials(given, { user: settings.adminUser, password: settings.adminPassword }))) {
    limiter.fail(ip);
    return redirect('/remote/admin/login?e=1');
  }
  const { header } = await makeSessionCookie(settings.adminPassword);
  return redirect('/remote/admin/', header);
}

/** GET /remote/admin/logout: clear the session and go back to the engineer's website. */
function handleLogout(settings) {
  return redirect(settings.allowedOrigins[0], clearSessionCookie());
}

module.exports = { handleLogin, handleLogout };

'use strict';

const PREFIX = '/remote/admin';
const LOG_SHOWN = 100;
const SESSION_RE =/^\/api\/sessions\/([A-Za-z0-9_-]{22})$/;

function json(status, obj) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

const forbidden = () => new Response('Forbidden', { status: 403, headers: { 'Cache-Control': 'no-store' } });

/** The signed-in engineer's email, or null. */
async function engineerEmail(request, { settings, verify }) {
  if (settings.devNoAuth) return 'dev@localhost';
  if (settings.adminPassword) {
    const who = await verify(request.headers.get('cf-access-jwt-assertion'));
    return who && who === settings.adminUser ? who : null;
  }
  if (!settings.accessTeamDomain || !settings.accessAud) return null; // login not set up yet: locked
  const email = await verify(request.headers.get('cf-access-jwt-assertion'));
  return email && settings.adminEmails.includes(email) ? email : null;
}

/** Same-origin check for state-changing requests (stops cross-site form/fetch posts). */
function sameOrigin(request) {
  const origin = request.headers.get('origin');
  return !origin || origin === new URL(request.url).origin;
}

function publicView(s) {
  return {
    token: s.token, mode: s.mode, rustdeskId: s.rustdeskId, hostname: s.hostname, username: s.username,
    os: s.os, lastSeen: s.lastSeen, createdAt: s.createdAt, askingUntil: s.askingUntil, clientRef: s.clientRef ?? null, label: s.label ?? null,
  };
}

async function route(request, deps) {
  const { hub, serveAsset } = deps;
  const path = new URL(request.url).pathname.slice(PREFIX.length) || '/';
  const method = request.method;
  if (method !== 'GET' && !sameOrigin(request)) return forbidden();
  if (method === 'POST' && path === '/api/new-code') return json(200, hub.codes.issue());
  if (method === 'GET' && path === '/api/sessions') {
    return json(200, {
      asking: hub.sessions.list({ askingOnly: true }).map(publicView),
      kept: hub.sessions.list().filter((s) => s.mode === 'keep').map(publicView),
    });
  }
  if (method === 'GET' && path === '/api/log') {
    const lines = typeof hub.log === 'function' ? hub.log() : [];
    return json(200, [...lines].reverse().slice(0, LOG_SHOWN));
  }
  const fin = /^\/api\/sessions\/([A-Za-z0-9_-]{22})\/done$/.exec(path);
  if (method === 'POST' && fin) {
    return hub.sessions.done(fin[1]) ? new Response(null, { status: 204 }) : json(404, { error: 'Not found' });
  }
  const del = SESSION_RE.exec(path);
  if (method === 'DELETE' && del) {
    return hub.sessions.remove(del[1]) ? new Response(null, { status: 204 }) : json(404, { error: 'Not found' });
  }
  if (method === 'GET' && !path.startsWith('/api/')) return serveAsset(request);
  return json(404, { error: 'Not found' });
}

/**
 * Engineer-only routes under /remote/admin, behind Cloudflare Access.
 * @param {Request} request
 * @param {{settings: object, hub: object, verify: (jwt: string|null) => Promise<string|null>,
 *   serveAsset: (request: Request) => Promise<Response>}} deps
 */
async function handleAdmin(request, deps) {
  const email = await engineerEmail(request, deps);
  if (!email) return forbidden();
  try {
    return await route(request, deps);
  } catch (err) {
    console.error('handleAdmin error', err);
    return json(500, { error: 'Server error' });
  }
}

module.exports = { handleAdmin, publicView, PREFIX };

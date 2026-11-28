'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const { readJson, sendJson, clientIp, HttpError } = require('./http-util');
const { encodeRustdeskName } = require('./rustdesk-name');

const MSG = Object.freeze({
  badCode: 'Code not valid. Check the 6 digits with your engineer.',
  tooMany: 'Too many tries. Please wait 15 minutes or ring your engineer.',
  offline: 'Remote support is offline. Please ring your engineer.',
  badMode: 'Choose Use once or Keep on this PC.',
});
const TOKEN_RE = /^[0-9a-f]{64}$/;
const REPORT_RE = /^\/c\/([0-9a-f]{64})\/api\/(sysinfo|heartbeat|sysinfo_ver)$/;
const DOWNLOAD_RE = /^\/download\/([^/]+)$/;

/**
 * Public listener: website box API, downloads, RustDesk reports. Published by Cloudflare Tunnel.
 * @param {{config: object, codes: object, limiter: object, sessions: object,
 *   checkLicence: () => Promise<{active: boolean}>, isOpenNow: () => boolean}} deps
 * @returns {http.Server}
 */
function createPublicServer({ config, codes, limiter, sessions, checkLicence, isOpenNow }) {
  // RustDesk skips re-uploading sysinfo when this matches what it stored, so make it differ per run.
  const sysinfoVer = crypto.randomBytes(8).toString('hex');

  function corsHeaders(req) {
    const origin = req.headers.origin;
    if (!origin || !config.allowedOrigins.includes(origin)) return {};
    return { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
  }

  async function status(req, res) {
    const { active } = await checkLicence();
    sendJson(res, 200, {
      online: active,
      open: isOpenNow(),
      engineer: { name: config.engineer.name, phone: config.engineer.phone },
      brand: { title: config.brand.title, logoUrl: config.brand.logoUrl, accent: config.brand.accent },
    }, corsHeaders(req));
  }

  async function code(req, res) {
    const cors = corsHeaders(req);
    const ip = clientIp(req, config.trustCloudflare);
    if (limiter.isBlocked(ip)) return sendJson(res, 429, { error: MSG.tooMany }, cors);
    const body = await readJson(req);
    const { active } = await checkLicence();
    if (!active) return sendJson(res, 503, { error: MSG.offline }, cors);
    if (body.mode !== 'once' && body.mode !== 'keep') return sendJson(res, 400, { error: MSG.badMode }, cors);
    if (!codes.redeem(body.code).ok) {
      limiter.fail(ip);
      return sendJson(res, 400, { error: MSG.badCode }, cors);
    }
    const session = sessions.create(body.mode);
    sendJson(res, 200, { download: `/download/${session.token}` }, cors);
  }

  function download(req, res, token) {
    if (!TOKEN_RE.test(token) || !sessions.get(token)) return sendJson(res, 404, { error: 'Not found' });
    const name = encodeRustdeskName(`${config.publicBaseUrl}/c/${token}`);
    const stream = fs.createReadStream(config.rustdeskExe);
    stream.on('error', () => {
      if (!res.headersSent) sendJson(res, 500, { error: 'Download unavailable' });
      else res.destroy();
    });
    stream.once('open', () => {
      res.writeHead(200, {
        'Content-Type': 'application/vnd.microsoft.portable-executable',
        'Content-Disposition': `attachment; filename="${name}"`,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      });
      stream.pipe(res);
    });
  }

  async function report(req, res, token, kind) {
    const body = await readJson(req).catch(() => ({}));
    if (kind === 'sysinfo_ver') {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end(sysinfoVer);
    }
    sessions.report(token, kind, body);
    sendJson(res, 200, {});
  }

  async function route(req, res) {
    const url = new URL(req.url, 'http://local');
    const p = url.pathname;
    if (req.method === 'OPTIONS' && p.startsWith('/api/')) {
      res.writeHead(204, { ...corsHeaders(req), 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' });
      return res.end();
    }
    if (req.method === 'GET' && p === '/api/status') return status(req, res);
    if (req.method === 'POST' && p === '/api/code') return code(req, res);
    const dl = DOWNLOAD_RE.exec(p);
    if (req.method === 'GET' && dl) return download(req, res, dl[1]);
    const rp = REPORT_RE.exec(p);
    if (req.method === 'POST' && rp) return report(req, res, rp[1], rp[2]);
    sendJson(res, 404, { error: 'Not found' }, corsHeaders(req));
  }

  return http.createServer((req, res) => {
    route(req, res).catch((err) => {
      const statusCode = err instanceof HttpError ? err.status : 500;
      if (statusCode === 500) process.stderr.write(`public-app error: ${err.stack || err}\n`);
      if (!res.headersSent) sendJson(res, statusCode, { error: statusCode === 500 ? 'Server error' : err.message }, corsHeaders(req));
      else res.destroy();
    });
  });
}

module.exports = { createPublicServer };

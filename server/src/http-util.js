'use strict';

const DEFAULT_LIMIT = 16384;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Read a JSON request body. Empty body -> {}.
 * @throws {HttpError} 413 when over limit, 400 when not JSON
 */
function readJson(req, limit = DEFAULT_LIMIT) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooBig = false;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) tooBig = true;
      else chunks.push(c);
    });
    req.on('error', reject);
    req.on('end', () => {
      if (tooBig) return reject(new HttpError(413, 'Request too large'));
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (text === '') return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new HttpError(400, 'Invalid JSON'));
      }
    });
  });
}

function sendJson(res, status, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

/** Client IP; Cloudflare's header only when the server sits behind the tunnel. */
function clientIp(req, trustCloudflare) {
  const cf = req.headers['cf-connecting-ip'];
  if (trustCloudflare && typeof cf === 'string' && cf !== '') return cf.trim();
  return req.socket.remoteAddress || 'unknown';
}

module.exports = { readJson, sendJson, clientIp, HttpError };

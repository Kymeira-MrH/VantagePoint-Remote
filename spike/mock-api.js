// Spike: does the official, portable RustDesk client report its ID to an api URL
// given only through its file name? Logs every request it receives. Localhost only.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 8099;
const LOG = path.join(__dirname, 'mock-api.log');

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => { body += c; if (body.length > 1e6) req.destroy(); });
  req.on('end', () => {
    const line = JSON.stringify({ t: new Date().toISOString(), method: req.method, url: req.url, body: body.slice(0, 2000) });
    fs.appendFileSync(LOG, line + '\n');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
});

server.listen(PORT, '127.0.0.1', () => {
  fs.appendFileSync(LOG, `listening ${PORT}\n`);
});

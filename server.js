'use strict';
// Local server (Termux, laptop, any VPS). On Vercel, /api/check.js and /public are used instead.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { handleCheck, handleTx, handleStatus, handleReport, handleIntel } = require('./lib/handler');

const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');

  if (pathname === '/api/check') return handleCheck(req, res);
  if (pathname === '/api/tx') return handleTx(req, res);
  if (pathname === '/api/status') return handleStatus(req, res);
  if (pathname === '/api/report') return handleReport(req, res);
  if (pathname === '/api/intel') return handleIntel(req, res);
  if (pathname === '/api/health') {
    res.setHeader('content-type', 'application/json');
    return res.end('{"ok":true}');
  }

  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = path.join(PUBLIC_DIR, rel);
  if (!file.startsWith(PUBLIC_DIR + path.sep)) {
    res.statusCode = 403;
    return res.end('Forbidden');
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.statusCode = 404;
      return res.end('Not found');
    }
    res.setHeader('content-type', TYPES[path.extname(file)] || 'application/octet-stream');
    res.end(data);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`PlexShield running at http://${HOST}:${PORT}`);
});

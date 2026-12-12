'use strict';

const { check } = require('./risk');
const { checkTransaction } = require('./tx');
const { allow } = require('./limit');

const cache = new Map(); // short cache so repeated checks are instant and cheap
const TTL_MS = 60_000;

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('cache-control', status === 200 ? 'public, s-maxage=30' : 'no-store');
  res.end(JSON.stringify(body));
}

async function handleCheck(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-methods', 'GET, OPTIONS');
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== 'GET') return send(res, 405, { error: 'Use GET /api/check?q=...' });

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();
  if (!allow(ip)) return send(res, 429, { error: 'Too many checks. Wait a minute and try again.' });

  const q = (req.query && req.query.q) ?? new URL(req.url, 'http://localhost').searchParams.get('q');
  const key = String(q || '').trim();

  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return send(res, 200, hit.data);

  try {
    const data = await check(key);
    cache.set(key, { at: Date.now(), data });
    if (cache.size > 500) cache.clear();
    return send(res, 200, data);
  } catch (err) {
    const status = err.status || 502;
    const message = status === 400 ? err.message : 'Could not reach the Solana network. Try again in a moment.';
    return send(res, status, { error: message });
  }
}

async function readJson(req) {
  if (req.body !== undefined && req.body !== null) return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 20000) throw Object.assign(new Error('Transaction is too large.'), { status: 400 });
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString() || '{}');
}

async function handleTx(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type');
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST /api/tx with {"tx": "<base64 transaction>"}' });

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();
  if (!allow(ip)) return send(res, 429, { error: 'Too many checks. Wait a minute and try again.' });

  try {
    let body;
    try { body = await readJson(req); } catch (e) { if (e.status) throw e; throw Object.assign(new Error('Send JSON like {"tx": "..."}'), { status: 400 }); }
    const data = await checkTransaction(body && body.tx);
    return send(res, 200, data);
  } catch (err) {
    const status = err.status || 502;
    return send(res, status, { error: status === 400 ? err.message : 'Could not reach the Solana network. Try again in a moment.' });
  }
}

module.exports = { handleCheck, handleTx };

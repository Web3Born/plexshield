'use strict';

const { check } = require('./risk');
const { checkTransaction } = require('./tx');
const { allow, makeLimiter } = require('./limit');
const intel = require('./intel');
const report = require('./report');
const allowReport = makeLimiter(5, 60 * 60_000);

const cache = new Map(); // short cache so repeated checks are instant and cheap
const TTL_MS = 60_000;
const STALE_MS = 15 * 60_000; // if the network is down, a recent answer is better than an error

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
    if (status !== 400 && hit && Date.now() - hit.at < STALE_MS) {
      return send(res, 200, { ...hit.data, stale: true, staleSeconds: Math.round((Date.now() - hit.at) / 1000) });
    }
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

async function handleStatus(_req, res) {
  const { rpc } = require('./rpc');
  const { getJson } = require('./http');
  const time = async (fn) => { const t = Date.now(); try { await fn(); return { ok: true, ms: Date.now() - t }; } catch { return { ok: false, ms: Date.now() - t }; } };
  const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  const [rpcS, market, jupiter] = await Promise.all([
    time(() => rpc('getHealth')),
    time(() => getJson(`https://api.dexscreener.com/token-pairs/v1/solana/${USDC}`, { ttl: 20000, timeout: 5000 })),
    time(() => getJson('https://lite-api.jup.ag/swap/v1/quote?inputMint=So11111111111111111111111111111111111111112&outputMint=' + USDC + '&amount=1000000&slippageBps=50', { ttl: 20000, timeout: 5000 })),
  ]);
  const sources = { rpc: rpcS, market, jupiter };
  const all = Object.values(sources).every((x) => x.ok);
  res.setHeader('cache-control', 'public, s-maxage=20');
  return send(res, 200, { ok: all, sources, version: require('../package.json').version });
}

async function handleReport(req, res) {
  if (req.method === 'OPTIONS') {
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type');
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST /api/report' });
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'local').split(',')[0].trim();
  if (!allowReport(ip)) return send(res, 429, { error: 'You have sent several reports already. Please try again in an hour.' });
  try {
    let body;
    try { body = await readJson(req); } catch (e) { if (e.status) throw e; throw Object.assign(new Error('Send JSON.'), { status: 400 }); }
    const result = await report.submit(report.validate(body));
    return send(res, 200, result);
  } catch (err) {
    return send(res, err.status || 502, { error: err.status === 400 ? err.message : 'Could not send the report. Try again later.' });
  }
}

// GET /api/intel            -> stats
// GET /api/intel?q=<value>  -> is this address or domain on the threat list?
// GET /api/intel?feed=1     -> verified entries (for wallets, extensions and other apps to sync)
async function handleIntel(req, res) {
  if (req.method !== 'GET') return send(res, 405, { error: 'Use GET /api/intel' });
  const url = new URL(req.url || '/', 'http://localhost');
  const q = (req.query && req.query.q) || url.searchParams.get('q');
  const feed = (req.query && req.query.feed) || url.searchParams.get('feed');
  res.setHeader('cache-control', 'public, s-maxage=300');
  if (feed) return send(res, 200, intel.feed());
  if (q) {
    const v = String(q).trim().slice(0, 300);
    let host = '';
    try { host = new URL(/^[a-z]+:\/\//i.test(v) ? v : `https://${v}`).hostname; } catch { /* not a link */ }
    const hit = intel.lookupAddress(v) || (host ? intel.lookupDomain(host) : null);
    return send(res, 200, { query: v, listed: Boolean(hit), intel: intel.summary(hit) });
  }
  return send(res, 200, intel.stats());
}

module.exports = { handleCheck, handleTx, handleStatus, handleReport, handleIntel };

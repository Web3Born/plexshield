'use strict';
// Solana RPC with automatic fallback. Set SOLANA_RPC_URL (primary) and optionally
// SOLANA_RPC_FALLBACKS (comma separated). The free public endpoint is always the last resort.

const PUBLIC = 'https://api.mainnet-beta.solana.com';
const urls = [...new Set([
  process.env.SOLANA_RPC_URL,
  ...(process.env.SOLANA_RPC_FALLBACKS || '').split(','),
  PUBLIC,
].map((u) => (u || '').trim()).filter(Boolean))];

const state = new Map(); // url -> { fails, until }
let nextId = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(url, method, params) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++nextId, method, params }),
    signal: AbortSignal.timeout(9000),
  });
  if (!res.ok) throw Object.assign(new Error(`RPC HTTP ${res.status}`), { retry: true });
  const json = await res.json();
  if (json.error) {
    const msg = String(json.error.message || 'RPC error');
    throw Object.assign(new Error(msg), { retry: /rate|limit|too many|busy|timeout/i.test(msg) });
  }
  return json.result;
}

async function rpc(method, params = []) {
  const now = Date.now();
  let order = urls.filter((u) => (state.get(u)?.until || 0) <= now);
  if (!order.length) order = urls;
  let last;
  for (let round = 0; round < 2; round++) {
    for (const u of order) {
      try {
        const r = await call(u, method, params);
        state.delete(u);
        return r;
      } catch (e) {
        last = e;
        if (!e.retry && e.name !== 'TimeoutError' && e.name !== 'TypeError') throw e; // a real answer, e.g. invalid params
        const s = state.get(u) || { fails: 0, until: 0 };
        s.fails += 1;
        if (s.fails >= 3) { s.until = Date.now() + 30000; s.fails = 0; }
        state.set(u, s);
      }
    }
    if (round === 0) await sleep(250); // one quick retry across endpoints
  }
  throw last || new Error('RPC unavailable');
}

module.exports = { rpc, endpoints: () => urls.length };

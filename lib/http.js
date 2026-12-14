'use strict';
// Shared HTTP helper for third-party data: short cache, shared in-flight requests,
// stale-if-error (serve the last good answer if the source is down) and a simple circuit breaker.

const cache = new Map();
const inflight = new Map();
const health = new Map(); // host -> { fails, until }
const NO_CACHE = () => process.env.PLEXSHIELD_NO_CACHE === '1';

async function getJson(url, { ttl = 60000, timeout = 8000, stale = 600000, headers } = {}) {
  const now = Date.now();
  const hit = NO_CACHE() ? null : cache.get(url);
  if (hit && now - hit.at < ttl) return hit.v;
  if (!NO_CACHE() && inflight.has(url)) return inflight.get(url);

  let host = '';
  try { host = new URL(url).host; } catch { /* leave empty */ }
  const h = health.get(host);
  if (h && h.until > now) {
    if (hit && now - hit.at < stale) return hit.v;
    throw Object.assign(new Error('source temporarily unavailable'), { status: 503 });
  }

  const p = (async () => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(timeout), headers: { accept: 'application/json', ...headers } });
      if (!res.ok) {
        const e = new Error(`HTTP ${res.status}`);
        e.status = res.status;
        try { e.body = await res.json(); } catch { /* no body */ }
        throw e;
      }
      const v = await res.json();
      health.delete(host);
      cache.set(url, { v, at: Date.now() });
      if (cache.size > 800) cache.clear();
      return v;
    } catch (e) {
      // a clean "no route" style 4xx is an answer, not an outage
      if (!(e.status >= 400 && e.status < 500 && e.status !== 429)) {
        const cur = health.get(host) || { fails: 0, until: 0 };
        cur.fails += 1;
        if (cur.fails >= 3) { cur.until = Date.now() + 20000; cur.fails = 0; }
        health.set(host, cur);
      }
      if (hit && now - hit.at < stale) return hit.v;
      throw e;
    } finally {
      inflight.delete(url);
    }
  })();
  if (!NO_CACHE()) inflight.set(url, p);
  return p;
}

module.exports = { getJson };

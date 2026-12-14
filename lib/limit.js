'use strict';

// Tiny in-memory limiters (per server instance). Enough to stop accidental hammering and basic spam.
function makeLimiter(max, windowMs) {
  const hits = new Map();
  return function allow(key) {
    const now = Date.now();
    const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
    if (recent.length >= max) { hits.set(key, recent); return false; }
    recent.push(now);
    hits.set(key, recent);
    if (hits.size > 5000) hits.clear();
    return true;
  };
}

module.exports = { allow: makeLimiter(30, 60_000), makeLimiter };

'use strict';
// "Can this token actually be sold?" Asks Jupiter's free quote endpoint for a small sell to SOL.
// A route existing does not prove every wallet can sell, but no route at all is a strong warning.

const { getJson } = require('./http');
const WSOL = 'So11111111111111111111111111111111111111112';

async function sellTest(mint, decimals, priceUsd) {
  if (mint === WSOL) return null;
  const dec = Number.isInteger(decimals) && decimals >= 0 && decimals <= 18 ? decimals : 6;
  let raw = priceUsd > 0 ? BigInt(Math.floor((100 / priceUsd) * 10 ** Math.min(dec, 12))) * 10n ** BigInt(Math.max(0, dec - 12)) : 10n ** BigInt(dec);
  if (raw < 1n) raw = 1n;
  try {
    const q = await getJson(`https://lite-api.jup.ag/swap/v1/quote?inputMint=${mint}&outputMint=${WSOL}&amount=${raw}&slippageBps=100`, { ttl: 30000, timeout: 6000 });
    if (q && q.outAmount && BigInt(q.outAmount) > 0n) {
      const label = q.routePlan && q.routePlan[0] && q.routePlan[0].swapInfo && q.routePlan[0].swapInfo.label;
      return { route: true, label: label ? String(label).slice(0, 30) : '' };
    }
    return null;
  } catch (e) {
    const code = e && e.body && e.body.errorCode;
    if (code === 'COULD_NOT_FIND_ANY_ROUTE' || code === 'TOKEN_NOT_TRADABLE' || code === 'NO_ROUTES_FOUND') return { route: false, code };
    return null; // rate limit or outage: say nothing rather than guess
  }
}

module.exports = { sellTest };

'use strict';
// Market data from DexScreener's public API (no key needed): liquidity, volume, pool age, launch type.

const f = (level, title, detail, points = 0) => ({ level, title, detail, points });
const usd = (n) => (n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : `$${Math.round(n)}`);
const clean = (s) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40);

function summarize(pairs, mint) {
  if (!pairs.length) return { pairs: 0, liquidityUsd: 0, volume24h: 0, dexes: [], ageSeconds: null };
  let best = pairs[0], liq = 0, vol = 0, oldest = Infinity, buys = 0, sells = 0;
  const dexes = new Set(), websites = new Set(), socials = new Set();
  for (const p of pairs) {
    const l = Number(p.liquidity && p.liquidity.usd) || 0;
    liq += l;
    vol += Number(p.volume && p.volume.h24) || 0;
    if (l > (Number(best.liquidity && best.liquidity.usd) || 0)) best = p;
    if (p.pairCreatedAt && p.pairCreatedAt < oldest) oldest = p.pairCreatedAt;
    if (p.dexId) dexes.add(String(p.dexId));
    const t = p.txns && p.txns.h24;
    if (t) { buys += Number(t.buys) || 0; sells += Number(t.sells) || 0; }
    const inf = p.info;
    if (inf) {
      (inf.websites || []).forEach((w) => w && w.url && websites.add(String(w.url).slice(0, 200)));
      (inf.socials || []).forEach((x) => x && x.url && socials.add(String(x.url).slice(0, 200)));
    }
  }
  const side = best.baseToken && best.baseToken.address === mint ? best.baseToken : best.quoteToken;
  const change = best.priceChange && best.priceChange.h24 != null ? Number(best.priceChange.h24) : null;
  return {
    pairs: pairs.length,
    liquidityUsd: liq,
    volume24h: vol,
    ageSeconds: Number.isFinite(oldest) ? Math.max(0, Date.now() / 1000 - oldest / 1000) : null,
    dexes: [...dexes],
    name: clean(side && side.name),
    symbol: clean(side && side.symbol),
    priceChange24h: Number.isFinite(change) ? change : null,
    priceUsd: Number(best.priceUsd) || null,
    changes: ['m5', 'h1', 'h6', 'h24'].reduce((o, k) => { const v = best.priceChange && best.priceChange[k]; o[k] = v == null || !Number.isFinite(Number(v)) ? null : Number(v); return o; }, {}),
    buys, sells,
    marketCap: Number(best.marketCap) || Number(best.fdv) || null,
    websites: [...websites].slice(0, 3),
    socials: [...socials].slice(0, 5),
  };
}

async function fetchMarket(mint) {
  try {
    const res = await fetch(`https://api.dexscreener.com/token-pairs/v1/solana/${mint}`, {
      signal: AbortSignal.timeout(8000),
      headers: { accept: 'application/json' },
    });
    if (!res.ok) return null;
    const json = await res.json();
    const list = Array.isArray(json) ? json : json.pairs || [];
    const pairs = list.filter((p) => p && p.chainId === 'solana' &&
      ((p.baseToken && p.baseToken.address === mint) || (p.quoteToken && p.quoteToken.address === mint)));
    return summarize(pairs, mint);
  } catch {
    return null;
  }
}

// Returns { findings, healthy }. "healthy" means there is real, deep trading liquidity.
function marketFindings(address, m) {
  const out = [];
  const dexes = (m && m.dexes) || [];
  const pump = address.endsWith('pump') || dexes.some((d) => /^pump/i.test(d));
  if (pump) {
    out.push(f('warn', 'Pump.fun style launch',
      'Tokens launched on pump.fun are high risk and most lose value quickly. A clean contract does not change that.', 15));
  }
  if (dexes.includes('pumpfun')) {
    out.push(f('info', 'Still on the pump.fun bonding curve', 'It has not moved to a full trading pool yet.'));
  }
  if (!m) {
    out.push(f('info', 'Market data unavailable', 'Could not load trading data for this token right now.'));
    return { findings: out, healthy: false };
  }
  if (m.pairs === 0) {
    out.push(f('warn', 'No trading pool found', 'We found no place to trade this token, so you may not be able to sell it.', 20));
    return { findings: out, healthy: false };
  }

  const liq = m.liquidityUsd;
  if (liq < 5000) {
    out.push(f('bad', `Very thin liquidity (${usd(liq)})`, 'Very little money sits in the trading pool. Prices are easy to manipulate and selling can fail or crash the price.', 30));
  } else if (liq < 25000) {
    out.push(f('warn', `Low liquidity (${usd(liq)})`, 'A small trading pool. Larger sells can move the price a lot.', 15));
  } else if (liq < 100000) {
    out.push(f('info', `Moderate liquidity (${usd(liq)})`, 'Enough for small trades. Be careful with large amounts.'));
  } else {
    out.push(f('ok', `Healthy liquidity (${usd(liq)})`, 'A deep trading pool. Selling is more likely to work.'));
  }
  if (m.marketCap > 0 && liq / m.marketCap < 0.01) {
    out.push(f('warn', 'Liquidity is tiny next to the token\u2019s value',
      `Only ${((liq / m.marketCap) * 100).toFixed(2)}% of the ${usd(m.marketCap)} market cap is backed by pool liquidity. The price can collapse if a few holders sell.`, 10));
  }
  out.push(f('info', `24h trading volume ${usd(m.volume24h)}`, `Across ${m.pairs} trading pool${m.pairs > 1 ? 's' : ''}.`));

  if (m.ageSeconds !== null) {
    const d = m.ageSeconds / 86400;
    out.push(f(d < 1 ? 'warn' : 'info', d < 1 ? `Trading for only ${Math.max(1, Math.round(m.ageSeconds / 3600))} hours` : `Trading for ${d < 60 ? Math.round(d) + ' days' : Math.round(d / 30) + ' months'}`,
      d < 1 ? 'Very new pools are where most rug pulls happen.' : 'How long the oldest pool has existed.'));
  }
  const trades = (m.buys || 0) + (m.sells || 0);
  if (trades >= 100 && m.sells > m.buys * 3) {
    out.push(f('warn', 'Sellers far outnumber buyers', `${m.sells} sells against ${m.buys} buys in 24 hours. Heavy selling can mean holders are leaving.`, 10));
  } else if (trades >= 100) {
    out.push(f('info', `${m.buys} buys and ${m.sells} sells in 24h`, 'Buy and sell counts across all pools.'));
  }
  if (!(m.websites || []).length && !(m.socials || []).length) {
    out.push(f('warn', 'No website or social links listed', 'Real projects usually list at least one. Many scams list none.', 10));
  } else {
    out.push(f('info', 'Project links listed', `${(m.websites || []).length} website(s) and ${(m.socials || []).length} social link(s) on DexScreener.`));
  }
  const ch = m.priceChange24h;
  if (ch !== null && ch <= -50) out.push(f('warn', `Price fell ${Math.abs(Math.round(ch))}% in 24 hours`, 'A sharp drop can mean holders are selling or a rug pull has started.', 15));
  else if (ch !== null && ch >= 300) out.push(f('warn', `Price rose ${Math.round(ch)}% in 24 hours`, 'Sharp spikes often reverse. Do not buy because of hype.', 10));

  return { findings: out, healthy: liq >= 25000 };
}

module.exports = { fetchMarket, marketFindings, summarize };

'use strict';
// Wallet portfolio snapshot: what tokens a wallet holds, what they are worth, and which look like spam.

const { rpc } = require('./rpc');

const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN22 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const f = (level, title, detail, points = 0) => ({ level, title, detail, points });
const usd = (n) => (n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `$${(n / 1e3).toFixed(n >= 1e5 ? 0 : 1)}K` : `$${n < 1 && n > 0 ? n.toFixed(4) : n.toFixed(n < 100 ? 2 : 0)}`);
const num = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(2)}K` : n.toFixed(n < 1 ? 4 : 2));
const clean = (s) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 20);
const short = (a) => `${a.slice(0, 4)}\u2026${a.slice(-4)}`;

async function prices(mints) {
  const map = new Map();
  for (let i = 0; i < mints.length; i += 30) {
    const batch = mints.slice(i, i + 30);
    try {
      const res = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${batch.join(',')}`, { signal: AbortSignal.timeout(8000), headers: { accept: 'application/json' } });
      if (!res.ok) continue;
      const list = await res.json();
      for (const p of Array.isArray(list) ? list : []) {
        const mint = p && p.baseToken && p.baseToken.address;
        if (!mint || !batch.includes(mint)) continue;
        const liq = Number(p.liquidity && p.liquidity.usd) || 0;
        const prev = map.get(mint);
        if (!prev || liq > prev.liq) map.set(mint, { price: Number(p.priceUsd) || 0, liq, symbol: clean(p.baseToken.symbol) });
      }
    } catch { /* skip this batch */ }
  }
  return map;
}

async function portfolio(owner) {
  const [a, b] = await Promise.allSettled([
    rpc('getTokenAccountsByOwner', [owner, { programId: TOKEN }, { encoding: 'jsonParsed' }]),
    rpc('getTokenAccountsByOwner', [owner, { programId: TOKEN22 }, { encoding: 'jsonParsed' }]),
  ]);
  if (a.status !== 'fulfilled' && b.status !== 'fulfilled') return null;

  const held = new Map();
  for (const r of [a, b]) {
    if (r.status !== 'fulfilled') continue;
    for (const x of r.value?.value || []) {
      const i = x.account?.data?.parsed?.info;
      const ui = Number(i?.tokenAmount?.uiAmountString ?? i?.tokenAmount?.uiAmount ?? 0);
      if (!i || !(ui > 0)) continue;
      held.set(i.mint, (held.get(i.mint) || 0) + ui);
    }
  }
  const mints = [...held.keys()].slice(0, 90);
  const px = mints.length ? await prices(mints) : new Map();

  const rows = mints.map((mint) => {
    const p = px.get(mint);
    const ui = held.get(mint);
    return { mint, symbol: p ? p.symbol : '', ui, price: p ? p.price : 0, value: p ? ui * p.price : 0, liq: p ? p.liq : 0, priced: Boolean(p && p.price) };
  }).sort((x, y) => y.value - x.value);

  return {
    count: held.size,
    scanned: mints.length,
    total: rows.reduce((n, r) => n + r.value, 0),
    unpriced: rows.filter((r) => !r.priced).length,
    thin: rows.filter((r) => r.priced && r.liq < 5000 && r.value > 1).length,
    rows,
  };
}

function portfolioResult(p) {
  if (!p) return { findings: [f('info', 'Holdings unavailable', 'Could not read this wallet\u2019s tokens right now.')], tables: [] };
  const findings = [];
  if (p.count === 0) {
    findings.push(f('info', 'Holds no tokens', 'Only SOL, or an empty wallet.'));
    return { findings, tables: [] };
  }
  findings.push(f('info', `Holds ${p.count} token${p.count > 1 ? 's' : ''}${p.total > 0 ? `, worth about ${usd(p.total)}` : ''}`,
    'Values use DexScreener prices and can be far off for thin markets. SOL is not included.'));
  const top = p.rows.filter((r) => r.value > 0).slice(0, 5);
  if (top.length) {
    findings.push(f('info', 'Biggest holdings', top.map((r) => `${r.symbol || short(r.mint)} ${usd(r.value)} (${Math.round((r.value / p.total) * 100)}%)`).join(' \u00B7 ')));
  }
  if (p.unpriced >= 3) {
    findings.push(f('info', `${p.unpriced} tokens have no market data`,
      'Tokens nobody trades are often spam airdrops. Do not click, swap or approve them.'));
  }
  if (p.thin > 0) {
    findings.push(f('info', `${p.thin} holding${p.thin > 1 ? 's have' : ' has'} very thin liquidity`, 'Under $5K in the pool. These may be hard to sell.'));
  }
  if (p.scanned < p.count) findings.push(f('info', `Showing the first ${p.scanned} of ${p.count} tokens`, 'Very large wallets are only partly scanned.'));

  const rows = p.rows.slice(0, 10).map((r) => [r.symbol || short(r.mint), num(r.ui), r.priced ? usd(r.value) : '\u2013', r.priced ? usd(r.liq) : '\u2013']);
  return { findings, tables: [{ title: 'Token holdings', note: 'Sorted by value. A dash means no market data was found.', columns: ['Token', 'Amount', 'Value', 'Liquidity'], rows }] };
}

module.exports = { portfolio, portfolioResult };

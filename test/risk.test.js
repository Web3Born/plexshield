'use strict';
// Offline tests: the Solana RPC and DexScreener are mocked, so these run anywhere (including Termux with no signal).
const assert = require('assert');

const now = Math.floor(Date.now() / 1000);
const CLEAN = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
const PUMP = '3yEaiiDXzAsvSkEpoksMH6UPMhoMym1bwDTfqyd4pump';
const BAD = 'BadMint1111111111111111111111111111111111111';

const cfg = { mint: null, sigs: 1000, market: [] };
const mint = (info, program = 'spl-token', owner = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') => ({
  value: { owner, executable: false, lamports: 1461600, data: { program, parsed: { type: 'mint', info } } },
});
const pair = (mintAddr, liq, extra = {}) => ({
  chainId: 'solana', dexId: 'raydium', baseToken: { address: mintAddr, name: 'Test Coin', symbol: 'TEST' },
  quoteToken: { address: 'So11111111111111111111111111111111111111112' },
  liquidity: { usd: liq }, volume: { h24: 12000 }, pairCreatedAt: Date.now() - 30 * 86400 * 1000, priceChange: { h24: 3 }, ...extra,
});

global.fetch = async (url, opts) => {
  if (String(url).includes('dexscreener')) return { ok: true, json: async () => cfg.market };
  const { method } = JSON.parse(opts.body);
  const sigs = cfg.sigs >= 1000 ? Array(1000).fill({ blockTime: now - 90 * 86400 }) : Array(cfg.sigs).fill({ blockTime: now - 3600 });
  const result = {
    getAccountInfo: cfg.mint,
    getTokenSupply: { value: { uiAmount: 1000, uiAmountString: '1000' } },
    getTokenLargestAccounts: { value: [{ uiAmount: 100 }, { uiAmount: 90 }, { uiAmount: 80 }, { uiAmount: 70 }, { uiAmount: 60 }, { uiAmount: 50 }] },
    getSignaturesForAddress: sigs,
  }[method];
  return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result }) };
};

const { check } = require('../lib/risk');
const titles = (r) => r.findings.map((x) => x.title);
const clean = () => mint({ decimals: 6, mintAuthority: null, freezeAuthority: null, extensions: [] });

(async () => {
  // contract traps
  cfg.mint = mint({ decimals: 6, mintAuthority: 'Auth', freezeAuthority: null, extensions: [{ extension: 'permanentDelegate', state: {} }] }, 'spl-token-2022', 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb');
  cfg.sigs = 2;
  let r = await check(BAD);
  assert.strictEqual(r.verdict.level, 'danger');
  console.log('ok  risky token  ->', r.verdict.label, `(${r.verdict.score})`);

  // clean contract + deep liquidity => Safe
  cfg.mint = clean(); cfg.sigs = 1000; cfg.market = [pair(CLEAN, 500000)];
  r = await check(CLEAN);
  assert.strictEqual(r.verdict.level, 'safe');
  assert.ok(titles(r).some((t) => t.startsWith('Healthy liquidity')));
  assert.strictEqual(r.title, 'Token: Test Coin (TEST)');
  console.log('ok  clean + deep ->', r.verdict.label);

  // clean contract + thin liquidity => not safe
  cfg.market = [pair(CLEAN, 3000)];
  r = await check(CLEAN);
  assert.notStrictEqual(r.verdict.level, 'safe');
  assert.ok(titles(r).some((t) => t.startsWith('Very thin liquidity')));
  console.log('ok  thin pool    ->', r.verdict.label, `(${r.verdict.score})`);

  // clean contract but no trading pool => Unverified, never Safe
  cfg.market = [];
  r = await check(CLEAN);
  assert.strictEqual(r.verdict.level, 'unknown');
  assert.ok(titles(r).includes('No trading pool found'));
  console.log('ok  no pool      ->', r.verdict.label);

  // pump.fun style address with a small pool => Risky
  cfg.market = [pair(PUMP, 8000, { dexId: 'pumpswap' })];
  r = await check(PUMP);
  assert.strictEqual(r.verdict.level, 'risky');
  assert.ok(titles(r).includes('Pump.fun style launch'));
  console.log('ok  pump.fun     ->', r.verdict.label, `(${r.verdict.score})`);

  // links
  const l1 = await check('https://phantom-airdrop-claim.top');
  assert.strictEqual(l1.verdict.level, 'danger');
  console.log('ok  fake link    ->', l1.verdict.label, `(${l1.verdict.score})`);
  const l3 = await check('https://phantom.app/download');
  assert.strictEqual(l3.verdict.level, 'safe');
  console.log('ok  official     ->', l3.verdict.label);
  const l4 = await check('https://example.com');
  assert.strictEqual(l4.verdict.level, 'unknown');
  console.log('ok  unknown site ->', l4.verdict.label);

  console.log('\nAll tests passed.');
})().catch((e) => { console.error('FAILED:', e.stack); process.exit(1); });

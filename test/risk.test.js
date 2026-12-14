'use strict';
// Offline tests: the Solana RPC and DexScreener are mocked, so these run anywhere (including Termux with no signal).
process.env.PLEXSHIELD_NO_CACHE = '1';
const assert = require('assert');

const now = Math.floor(Date.now() / 1000);
const CLEAN = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
const PUMP = '3yEaiiDXzAsvSkEpoksMH6UPMhoMym1bwDTfqyd4pump';
const BAD = 'BadMint1111111111111111111111111111111111111';

const cfg = { mint: null, sigs: 1000, market: [], tokenAccounts: [], prices: [], jupiter: 'route', rugcheck: null, creator: 'CreatorWallet1111111111111111111111111111111' };
const WALLET = 'Wa11etWa11etWa11etWa11etWa11etWa11etWa11etWa';
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const mint = (info, program = 'spl-token', owner = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA') => ({
  value: { owner, executable: false, lamports: 1461600, data: { program, parsed: { type: 'mint', info } } },
});
const pair = (mintAddr, liq, extra = {}) => ({
  chainId: 'solana', dexId: 'raydium', baseToken: { address: mintAddr, name: 'Test Coin', symbol: 'TEST' },
  quoteToken: { address: 'So11111111111111111111111111111111111111112' },
  liquidity: { usd: liq }, volume: { h24: 12000 }, pairCreatedAt: Date.now() - 30 * 86400 * 1000, priceChange: { h24: 3 }, ...extra,
});

global.fetch = async (url, opts) => {
  if (String(url).includes('lite-api.jup.ag')) {
    if (cfg.jupiter === 'route') return { ok: true, status: 200, json: async () => ({ outAmount: '12345', routePlan: [{ swapInfo: { label: 'Raydium' } }] }) };
    if (cfg.jupiter === 'none') return { ok: false, status: 400, json: async () => ({ errorCode: 'COULD_NOT_FIND_ANY_ROUTE' }) };
    return { ok: false, status: 429, json: async () => ({}) };
  }
  if (String(url).includes('rugcheck.xyz')) {
    if (!cfg.rugcheck) return { ok: false, status: 404, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => cfg.rugcheck };
  }
  if (String(url).includes('/tokens/v1/')) return { ok: true, json: async () => cfg.prices };
  if (String(url).includes('dexscreener')) return { ok: true, json: async () => cfg.market };
  const { method, params } = JSON.parse(opts.body);
  const sigs = cfg.sigs >= 1000 ? Array(1000).fill({ blockTime: now - 90 * 86400, signature: 'sig' }) : Array(cfg.sigs).fill({ blockTime: now - 3600, signature: 'sig' });
  const result = {
    getAccountInfo: cfg.mint,
    getTokenSupply: { value: { uiAmount: 1000, uiAmountString: '1000' } },
    getTokenLargestAccounts: { value: [{ uiAmount: 100 }, { uiAmount: 90 }, { uiAmount: 80 }, { uiAmount: 70 }, { uiAmount: 60 }, { uiAmount: 50 }] },
    getSignaturesForAddress: sigs,
    getMultipleAccounts: { value: Array(10).fill(null).map((_, i) => ({ data: { parsed: { info: { owner: `Owner${i}` } } } })) },
    getTransaction: { transaction: { message: { accountKeys: [{ pubkey: cfg.creator }] } } },
    getTokenAccountsByOwner: { value: params && params[1] && params[1].programId === 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' ? cfg.tokenAccounts : [] },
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

  // analyst data: holders table, risk breakdown, market stats
  cfg.market = [pair(CLEAN, 500000, { priceUsd: '0.5', marketCap: 5000000, txns: { h24: { buys: 400, sells: 300 } }, info: { websites: [{ url: 'https://phantom.app' }], socials: [{ type: 'twitter', url: 'https://x.com/test' }] } })];
  r = await check(CLEAN);
  assert.strictEqual(r.tables[0].title, 'Top holders');
  assert.strictEqual(r.tables[0].rows.length, 6);
  assert.strictEqual(r.tables[0].rows[0][1], 'Owner0');
  assert.ok(r.meta.top10Pct > 0 && r.meta.top10Pct <= 100);
  assert.strictEqual(r.categories.contract, 'clear');
  assert.ok(titles(r).includes('Project website: phantom.app'));
  assert.strictEqual(r.meta.market.priceUsd, 0.5);
  console.log('ok  holders+stats ->', r.tables[0].rows.length, 'holders, top10', r.meta.top10Pct.toFixed(0) + '%', JSON.stringify(r.categories));

  // a token whose listed website is a lookalike of a real wallet site
  cfg.market = [pair(CLEAN, 500000, { info: { websites: [{ url: 'https://phantom-airdrop-claim.top' }], socials: [] } })];
  r = await check(CLEAN);
  assert.ok(titles(r).some((t) => t.startsWith('Project website looks like a scam')));
  console.log('ok  scam website  ->', r.verdict.label, `(${r.verdict.score})`);

  // no links at all
  cfg.market = [pair(CLEAN, 500000)];
  r = await check(CLEAN);
  assert.ok(titles(r).includes('No website or social links listed'));
  console.log('ok  no links flag ->', r.verdict.label);

  // creator checks: young token, creator wallet is also new and still holds a bag
  cfg.sigs = 5; cfg.market = [pair(CLEAN, 500000)];
  const realOwner = cfg.creator;
  cfg.creator = 'Owner0'; // the biggest holder is the creator (100 of 1000 = 10%)
  r = await check(CLEAN);
  assert.ok(titles(r).some((t) => t.startsWith('Creator still holds 10%')), titles(r).join(' | '));
  assert.ok(titles(r).some((t) => t.startsWith('Creator wallet is only')));
  assert.strictEqual(r.meta.creator.address, 'Owner0');
  console.log('ok  creator bag     ->', r.verdict.label, `(${r.verdict.score})`, r.meta.creator.pct.toFixed(0) + '% held');
  cfg.creator = realOwner; cfg.sigs = 1000;

  // sell test + second opinion
  cfg.market = [pair(CLEAN, 500000)];
  cfg.jupiter = 'none';
  r = await check(CLEAN);
  assert.ok(titles(r).includes('No sell route on Jupiter'));
  assert.notStrictEqual(r.verdict.level, 'danger');
  console.log('ok  no sell route ->', r.verdict.label, `(${r.verdict.score})`);
  cfg.jupiter = 'route';
  cfg.rugcheck = { risks: [{ name: 'Creator holds a lot', level: 'danger', description: 'Creator wallet holds 40%.' }, { name: 'Low liquidity', level: 'warn' }], lpLockedPct: 0 };
  r = await check(CLEAN);
  assert.ok(titles(r).includes('RugCheck flags: Creator holds a lot'));
  assert.ok(titles(r).includes('Can be sold on Jupiter'));
  assert.deepStrictEqual(r.meta.sources, ['On-chain', 'Market', 'Sell test', 'RugCheck']);
  console.log('ok  rugcheck flag ->', r.verdict.label, `(${r.verdict.score})`, r.meta.sources.join(' + '));
  cfg.rugcheck = null; cfg.jupiter = 'route';

  // jupiter rate-limited: say nothing, never guess
  cfg.jupiter = 'limited';
  r = await check(CLEAN);
  assert.ok(!titles(r).some((t) => /sell route|sold on/i.test(t)));
  cfg.jupiter = 'route';
  console.log('ok  jupiter down  -> stays silent');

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

  // wallet portfolio
  const ta = (mint, ui) => ({ account: { data: { parsed: { info: { mint, tokenAmount: { uiAmount: ui, uiAmountString: String(ui) } } } } } });
  cfg.mint = { value: { owner: '11111111111111111111111111111111', executable: false, lamports: 5e9, data: ['', 'base64'] } };
  cfg.sigs = 1000;
  cfg.tokenAccounts = [ta(USDC, 120), ta('Junk1111111111111111111111111111111111111111', 5), ta('Junk2222222222222222222222222222222222222222', 9), ta('Junk3333333333333333333333333333333333333333', 1)];
  cfg.prices = [{ chainId: 'solana', baseToken: { address: USDC, symbol: 'USDC' }, priceUsd: '1', liquidity: { usd: 5000000 } }];
  r = await check(WALLET);
  assert.strictEqual(r.type, 'wallet');
  assert.ok(titles(r).some((t) => t.startsWith('Holds 4 tokens, worth about $120')), titles(r).join(' | '));
  assert.ok(titles(r).includes('3 tokens have no market data'));
  assert.strictEqual(r.tables[0].rows[0][0], 'USDC');
  console.log('ok  portfolio     ->', titles(r).filter((t) => /Holds|market data/.test(t)).join(' | '));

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

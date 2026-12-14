'use strict';
process.env.PLEXSHIELD_NO_CACHE = '1';
const assert = require('assert');
const m = require('./make-tx');
const { b58enc } = require('../lib/tx');

const PAYER = b58enc(m.key(1));
const USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const WSOL = 'So11111111111111111111111111111111111111112';
const tokenAcc = (mint, owner, amount, decimals) => ({ lamports: 2039280, data: { program: 'spl-token', parsed: { type: 'account', info: { mint, owner, tokenAmount: { amount: String(amount), decimals } } } } });
const wallet = (lamports) => ({ lamports, data: ['', 'base64'] });

let net = null; // { pre: [...], post: [...] } or null for "offline"
global.fetch = async (_u, opts) => {
  if (!net) throw new Error('offline');
  const { method } = JSON.parse(opts.body);
  const result = {
    simulateTransaction: { value: { err: null, accounts: net.post } },
    getMultipleAccounts: { value: net.pre },
  }[method];
  return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result }) };
};

const { checkTransaction } = require('../lib/tx');
const b64 = (b) => b.toString('base64');
const titles = (r) => r.findings.map((x) => x.title);

(async () => {
  let r = await checkTransaction(b64(m.unlimitedApprove()));
  assert.strictEqual(r.verdict.level, 'danger');
  console.log('ok  unlimited approval ->', r.verdict.label, `(${r.verdict.score})`);

  r = await checkTransaction(b64(m.giveAwayOwner()));
  assert.strictEqual(r.verdict.level, 'danger');
  console.log('ok  give away owner    ->', r.verdict.label);

  r = await checkTransaction(b64(m.solTransfer()));
  assert.strictEqual(r.verdict.level, 'safe');
  assert.ok(titles(r).some((t) => /Sends 0\.5 SOL/.test(t)));
  console.log('ok  plain SOL transfer ->', r.verdict.label);

  r = await checkTransaction(b64(m.unknownProgram()));
  assert.strictEqual(r.verdict.level, 'unknown');
  console.log('ok  unknown program    ->', r.verdict.label);

  // SOL simulation: normal and drain
  net = { pre: [wallet(10e9), null], post: [wallet(9.99e9), null] };
  r = await checkTransaction(b64(m.solTransfer()));
  assert.ok(titles(r).some((t) => t.includes('SOL drops')));
  console.log('ok  SOL delta          ->', r.verdict.label);

  net = { pre: [wallet(10e9), null], post: [wallet(1e8), null] };
  r = await checkTransaction(b64(m.solTransfer()));
  assert.ok(titles(r).includes('Takes almost all your SOL'));
  assert.strictEqual(r.verdict.level, 'danger');
  console.log('ok  SOL drain          ->', r.verdict.label);

  // token simulation on a swap-like transaction: keys [payer, key2, key3, unknown program]
  const swap = () => m.build({ keys: [m.key(1), m.key(2), m.key(3), m.key(7)], numReq: 1, ro2: 1, ix: [{ program: 3, accounts: [0, 1, 2], data: Buffer.from([1]) }] });
  net = {
    pre: [wallet(10e9), tokenAcc(USDC, PAYER, 100000000, 6), null],
    post: [wallet(9.99e9), tokenAcc(USDC, PAYER, 0, 6), tokenAcc(WSOL, PAYER, 500000000, 9)],
  };
  r = await checkTransaction(b64(swap()));
  assert.ok(titles(r).includes('You send 100 USDC'), titles(r).join(' | '));
  assert.ok(titles(r).includes('You receive 0.5 SOL'));
  assert.ok(titles(r).includes('Empties your USDC balance'));
  assert.ok(!titles(r).includes('You give tokens and get nothing back'));
  assert.deepStrictEqual(r.meta.changes.map((c) => c.delta), ['-100', '+0.5']);
  console.log('ok  token swap deltas  ->', r.verdict.label, JSON.stringify(r.meta.changes));

  // same thing but the signer gets nothing back
  net = { pre: [wallet(10e9), tokenAcc(USDC, PAYER, 100000000, 6), null], post: [wallet(9.99e9), tokenAcc(USDC, PAYER, 0, 6), null] };
  r = await checkTransaction(b64(swap()));
  assert.ok(titles(r).includes('You give tokens and get nothing back'));
  console.log('ok  nothing back flag  ->', r.verdict.label);

  await assert.rejects(() => checkTransaction('hello world not a tx'), (e) => e.status === 400);
  await assert.rejects(() => checkTransaction(''), (e) => e.status === 400);
  console.log('ok  rejects garbage');
  console.log('\nTransaction tests passed.');
})().catch((e) => { console.error('FAILED:', e.stack); process.exit(1); });

'use strict';
const assert = require('assert');
const m = require('./make-tx');

let mode = 'down'; // network behaviour for the mocked RPC
global.fetch = async (_u, opts) => {
  const { method } = JSON.parse(opts.body);
  if (mode === 'down') throw new Error('offline');
  const result = {
    simulateTransaction: { value: { err: null, accounts: [{ lamports: mode === 'drain' ? 100000000 : 9999000000 }] } },
    getBalance: { value: 10000000000 },
  }[method];
  return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result }) };
};

const { checkTransaction } = require('../lib/tx');
const b64 = (b) => b.toString('base64');

(async () => {
  let r = await checkTransaction(b64(m.unlimitedApprove()));
  assert.strictEqual(r.verdict.level, 'danger');
  assert.ok(r.findings.some((x) => x.title === 'Unlimited spending permission'));
  console.log('ok  unlimited approval ->', r.verdict.label, `(${r.verdict.score})`);

  r = await checkTransaction(b64(m.giveAwayOwner()));
  assert.strictEqual(r.verdict.level, 'danger');
  console.log('ok  give away owner    ->', r.verdict.label);

  r = await checkTransaction(b64(m.solTransfer()));
  assert.strictEqual(r.verdict.level, 'safe');
  assert.ok(r.findings.some((x) => /Sends 0\.5 SOL/.test(x.title)));
  console.log('ok  plain SOL transfer ->', r.verdict.label);

  r = await checkTransaction(b64(m.unknownProgram()));
  assert.strictEqual(r.verdict.level, 'unknown');
  console.log('ok  unknown program    ->', r.verdict.label);

  mode = 'ok';
  r = await checkTransaction(b64(m.solTransfer()));
  assert.ok(r.findings.some((x) => x.title.includes('SOL drops')));
  console.log('ok  simulation delta   ->', r.verdict.label);

  mode = 'drain';
  r = await checkTransaction(b64(m.solTransfer()));
  assert.ok(r.verdict.level !== 'safe');
  assert.ok(r.findings.some((x) => x.title === 'Takes almost all your SOL'));
  console.log('ok  SOL drain          ->', r.verdict.label);

  await assert.rejects(() => checkTransaction('hello world not a tx'), (e) => e.status === 400);
  await assert.rejects(() => checkTransaction(''), (e) => e.status === 400);
  console.log('ok  rejects garbage');
  console.log('\nTransaction tests passed.');
})().catch((e) => { console.error('FAILED:', e.stack); process.exit(1); });

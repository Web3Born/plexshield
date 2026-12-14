'use strict';
// Intelligence layer: threat list lookups, community reports, and the intel API.
process.env.PLEXSHIELD_NO_CACHE = '1';
const assert = require('assert');
const data = require('../data/threats.json');
const m = require('./make-tx');
const { b58enc } = require('../lib/tx');

const W_VERIFIED = b58enc(m.key(77));
const W_REPORTED = b58enc(m.key(78));
data.entries.push(
  { type: 'wallet', value: W_VERIFIED, category: 'drainer', status: 'verified', reports: 4, evidence: ['https://example.com/evidence/1'], note: 'Drained 12 wallets via fake mint page.', verifiedAt: '2026-12-10' },
  { type: 'wallet', value: W_REPORTED, category: 'phishing', status: 'reported', reports: 1, evidence: [] },
  { type: 'domain', value: 'evil-claim.xyz', category: 'fake_airdrop', status: 'verified', reports: 6, evidence: ['https://example.com/evidence/2'], verifiedAt: '2026-12-11' },
);

// make-tx already loaded the library, so reload it now that the test threats are in the list
Object.keys(require.cache).filter((k) => /[\\/]lib[\\/]/.test(k)).forEach((k) => delete require.cache[k]);

global.fetch = async (url, opts) => {
  if (String(url).includes('api.github.com')) {
    if (process.env.GITHUB_TOKEN === 'good') return { ok: true, json: async () => ({ number: 42 }) };
    return { ok: false, status: 500, json: async () => ({}) };
  }
  const { method } = JSON.parse(opts.body);
  return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result: method === 'getAccountInfo' ? { value: null } : [] }) };
};

const { check } = require('../lib/risk');
const { checkTransaction } = require('../lib/tx');
const { handleReport, handleIntel } = require('../lib/handler');

const call = async (fn, req) => {
  const out = { headers: {} };
  const res = { setHeader: (k, v) => { out.headers[k] = v; }, end: (b) => { out.body = b ? JSON.parse(b) : null; } };
  await fn({ headers: {}, socket: { remoteAddress: req.ip || '1.2.3.4' }, ...req }, res);
  out.status = res.statusCode;
  return out;
};

(async () => {
  let r = await check(W_VERIFIED);
  assert.strictEqual(r.verdict.level, 'danger');
  assert.strictEqual(r.intel.status, 'verified');
  assert.ok(r.findings[0].title.includes('Verified scam (wallet drainer)'));
  console.log('ok  verified wallet  ->', r.verdict.label, `(${r.verdict.score})`);

  r = await check(W_REPORTED);
  assert.strictEqual(r.verdict.level, 'risky');
  assert.strictEqual(r.intel.status, 'reported');
  console.log('ok  reported wallet  ->', r.verdict.label);

  r = await check('https://mint.evil-claim.xyz/free');
  assert.strictEqual(r.verdict.level, 'danger');
  assert.ok(r.findings.some((x) => x.title.startsWith('Verified scam')));
  console.log('ok  verified domain  ->', r.verdict.label);

  const tx = m.build({ keys: [m.key(1), m.key(77), m.prog(m.SYSTEM)], numReq: 1, ro2: 1, ix: [{ program: 2, accounts: [0, 1], data: Buffer.concat([Buffer.from([2, 0, 0, 0]), m.u64(1000000)]) }] });
  r = await checkTransaction(tx.toString('base64'), { simulate: false });
  assert.strictEqual(r.verdict.level, 'danger');
  assert.ok(r.findings.some((x) => x.title.includes('Verified scam')));
  console.log('ok  tx with scam acct ->', r.verdict.label);

  // intel API
  let a = await call(handleIntel, { method: 'GET', url: `/api/intel?q=${W_VERIFIED}` });
  assert.strictEqual(a.body.listed, true);
  a = await call(handleIntel, { method: 'GET', url: '/api/intel?q=https://sub.evil-claim.xyz' });
  assert.strictEqual(a.body.listed, true);
  a = await call(handleIntel, { method: 'GET', url: '/api/intel?feed=1' });
  assert.strictEqual(a.body.entries.length, 2); // verified only
  assert.ok(!a.body.entries.some((e) => e.value === W_REPORTED));
  a = await call(handleIntel, { method: 'GET', url: '/api/intel' });
  assert.strictEqual(a.body.verified, 2);
  console.log('ok  intel API        -> lookup, feed (verified only), stats');

  // reports
  const good = { value: 'https://phantom-claim.top', category: 'phishing', description: 'Asked me to connect and then drained my wallet.', evidence: 'https://example.com/shot' };
  a = await call(handleReport, { method: 'POST', body: good });
  assert.strictEqual(a.body.mode, 'link');
  assert.ok(a.body.url.startsWith('https://github.com/'));
  a = await call(handleReport, { method: 'POST', body: good });
  assert.strictEqual(a.body.mode, 'duplicate');
  process.env.GITHUB_TOKEN = 'good';
  a = await call(handleReport, { method: 'POST', body: { ...good, value: 'https://other-scam.top' } });
  assert.strictEqual(a.body.mode, 'issue');
  assert.strictEqual(a.body.id, 42);
  let n = 0;
  for (const bad of [{ ...good, value: '' }, { ...good, description: 'bad' }, { ...good, evidence: 'not a link' }, { ...good, value: 'hello' }, { ...good, website: 'spam' }]) {
    a = await call(handleReport, { method: 'POST', ip: `9.9.9.${++n}`, body: { ...bad, value: bad.value === 'https://phantom-claim.top' ? 'https://x1.top' : bad.value } });
    assert.strictEqual(a.status, 400, JSON.stringify(bad));
  }
  let limited;
  for (let i = 0; i < 6; i++) limited = await call(handleReport, { method: 'POST', ip: '8.8.8.8', body: { ...good, value: `https://spam${i}.top` } });
  assert.strictEqual(limited.status, 429);
  console.log('ok  reports          -> issue created, link fallback, duplicates, validation');
  console.log('\nIntel tests passed.');
})().catch((e) => { console.error('FAILED:', e.stack); process.exit(1); });

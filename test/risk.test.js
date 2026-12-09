'use strict';
// Offline tests: the Solana RPC is mocked, so these run anywhere (including Termux with no signal).
const assert = require('assert');

const MINT = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin';
const now = Math.floor(Date.now() / 1000);

global.fetch = async (_url, opts) => {
  const { method } = JSON.parse(opts.body);
  const result = {
    getAccountInfo: {
      value: {
        owner: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb',
        executable: false,
        lamports: 1461600,
        data: {
          program: 'spl-token-2022',
          parsed: {
            type: 'mint',
            info: {
              decimals: 6,
              mintAuthority: 'SomeAuthority1111111111111111111111111111111',
              freezeAuthority: null,
              extensions: [{ extension: 'permanentDelegate', state: { delegate: 'Del1111111111111111111111111111111111111' } }],
            },
          },
        },
      },
    },
    getTokenSupply: { value: { uiAmount: 1000, uiAmountString: '1000' } },
    getTokenLargestAccounts: { value: [{ uiAmount: 600 }, { uiAmount: 200 }, { uiAmount: 100 }] },
    getSignaturesForAddress: [{ blockTime: now - 3600 }, { blockTime: now - 7200 }],
  }[method];
  return { ok: true, json: async () => ({ jsonrpc: '2.0', id: 1, result }) };
};

const { check, levenshtein } = require('../lib/risk');

(async () => {
  // risky token => Danger
  const t = await check(MINT);
  assert.strictEqual(t.type, 'token');
  assert.strictEqual(t.verdict.level, 'danger', 'risky token should be Danger');
  assert.ok(t.findings.some((x) => x.title.includes('Permanent delegate')));
  console.log('ok  risky token ->', t.verdict.label, `(${t.verdict.score})`);

  // lookalike + scam words => Danger
  const l1 = await check('https://phantom-airdrop-claim.top');
  assert.strictEqual(l1.verdict.level, 'danger');
  console.log('ok  fake link   ->', l1.verdict.label, `(${l1.verdict.score})`);

  // typo-squat => Danger
  const l2 = await check('https://phantomm.app.io');
  assert.notStrictEqual(l2.verdict.level, 'safe');
  console.log('ok  decoy link  ->', l2.verdict.label);

  // official => Safe
  const l3 = await check('https://phantom.app/download');
  assert.strictEqual(l3.verdict.level, 'safe');
  console.log('ok  official    ->', l3.verdict.label);

  // unknown site, no flags => Unverified (never "Safe")
  const l4 = await check('https://example.com');
  assert.strictEqual(l4.verdict.level, 'unknown');
  console.log('ok  unknown     ->', l4.verdict.label);

  // bad input
  await assert.rejects(() => check('   '));
  assert.strictEqual(levenshtein('phantom', 'phantomm'), 1);
  console.log('\nAll tests passed.');
})().catch((e) => { console.error('FAILED:', e.message); process.exit(1); });

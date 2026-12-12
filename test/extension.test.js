'use strict';
// Runs the extension scripts against fake browser objects (no real browser needed).
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', 'extension', f), 'utf8');

function fakeWindow() {
  const listeners = {};
  const w = {
    addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
    postMessage(data) { (listeners.message || []).slice().forEach((fn) => fn({ source: w, data })); },
    __listeners: listeners,
  };
  return w;
}
function load(code, w, extra = {}) {
  const fn = new Function('window', 'location', 'btoa', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'chrome', 'document', code);
  fn(w, { hostname: 'app.example' }, (s) => Buffer.from(s, 'binary').toString('base64'), setTimeout, setInterval, clearTimeout, clearInterval, extra.chrome, extra.document);
}
const fakeTx = (bytes) => ({ serialize: () => Uint8Array.from(bytes) });

(async () => {
  // ---- page script: reply "proceed" ----
  let w = fakeWindow(), calls = [];
  w.solana = { signTransaction: async (tx) => { calls.push('signed'); return tx; }, signAllTransactions: async (t) => t };
  w.addEventListener('message', (e) => {
    if (e.data && e.data.source === 'plexshield-page') {
      assert.strictEqual(e.data.txs[0], Buffer.from([1, 2, 3]).toString('base64'));
      w.postMessage({ source: 'plexshield-bridge', id: e.data.id, ack: true });
      w.postMessage({ source: 'plexshield-bridge', id: e.data.id, action: 'proceed' });
    }
  });
  load(read('content-main.js'), w);
  await w.solana.signTransaction(fakeTx([1, 2, 3]));
  assert.deepStrictEqual(calls, ['signed']);
  console.log('ok  proceed lets the wallet sign');

  // ---- cancel blocks signing with a standard rejection ----
  w = fakeWindow(); calls = [];
  w.phantom = { solana: { signAndSendTransaction: async () => { calls.push('sent'); } } };
  w.addEventListener('message', (e) => {
    if (e.data && e.data.source === 'plexshield-page') {
      w.postMessage({ source: 'plexshield-bridge', id: e.data.id, ack: true });
      w.postMessage({ source: 'plexshield-bridge', id: e.data.id, action: 'cancel' });
    }
  });
  load(read('content-main.js'), w);
  await assert.rejects(() => w.phantom.solana.signAndSendTransaction(fakeTx([9])), (e) => e.code === 4001);
  assert.deepStrictEqual(calls, []);
  console.log('ok  cancel blocks signing (code 4001)');

  // ---- no answer from the extension: never block the user ----
  w = fakeWindow(); calls = [];
  w.solana = { signTransaction: async () => { calls.push('signed'); } };
  load(read('content-main.js'), w);
  await w.solana.signTransaction(fakeTx([1]));
  assert.deepStrictEqual(calls, ['signed']);
  console.log('ok  fails open when the extension is silent');

  // ---- bridge: safe result auto-proceeds, danger shows the warning ----
  const mkDoc = () => {
    const made = [];
    const node = () => ({ style: {}, children: [], appendChild(c) { this.children.push(c); return c; }, addEventListener() {}, attachShadow() { return { appendChild() {} }; }, remove() { this.removed = true; }, focus() {}, set textContent(v) { this._t = v; } });
    return { made, createElement: () => { const n = node(); made.push(n); return n; }, documentElement: { appendChild() {} }, addEventListener() {}, removeEventListener() {} };
  };
  for (const [level, expectAction] of [['safe', 'proceed']]) {
    w = fakeWindow();
    const got = [];
    w.addEventListener('message', (e) => { if (e.data && e.data.source === 'plexshield-bridge') got.push(e.data); });
    const chrome = { runtime: { sendMessage: (_m, cb) => cb({ verdict: { level, label: level, score: 0 }, summary: 's', findings: [] }) } };
    load(read('content-bridge.js'), w, { chrome, document: mkDoc() });
    w.postMessage({ source: 'plexshield-page', type: 'review', id: 5, txs: ['AAAA'], host: 'x.io' });
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(got.some((g) => g.ack), 'ack sent');
    assert.ok(got.some((g) => g.action === expectAction), 'safe auto-proceeds');
  }
  console.log('ok  bridge: safe result proceeds automatically');

  w = fakeWindow();
  const got2 = []; const doc = mkDoc();
  w.addEventListener('message', (e) => { if (e.data && e.data.source === 'plexshield-bridge') got2.push(e.data); });
  const danger = { runtime: { sendMessage: (_m, cb) => cb({ verdict: { level: 'danger', label: 'Danger', score: 70 }, summary: 'Do not sign.', findings: [{ level: 'bad', title: 'Unlimited spending permission', detail: 'x' }] }) } };
  load(read('content-bridge.js'), w, { chrome: danger, document: doc });
  w.postMessage({ source: 'plexshield-page', type: 'review', id: 6, txs: ['AAAA'], host: 'x.io' });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(!got2.some((g) => g.action), 'danger waits for the user');
  assert.ok(doc.made.length > 5, 'warning screen was built');
  console.log('ok  bridge: danger shows a warning and waits');

  console.log('\nExtension tests passed.');
})().catch((e) => { console.error('FAILED:', e.stack); process.exit(1); });

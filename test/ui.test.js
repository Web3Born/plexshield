'use strict';
// Runs the app's real script against a stand-in page, so a broken button or a startup error fails the tests.
const fs = require('fs');
const path = require('path');
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const log = [];

const SAMPLE = { input: 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', type: 'token', title: 'Token: Test (TST)', verdict: { level: 'risky', label: 'Risky', score: 40 }, summary: 'Proceed with care.',
  categories: { contract: 'clear', holders: 'caution', history: 'clear', market: 'high' },
  intel: { status: 'reported', label: 'phishing', reports: 2, verifiedAt: null, note: 'x', category: 'phishing', evidence: [] },
  findings: [{ level: 'bad', title: 'Very thin liquidity ($3K)', detail: 'd', points: 30 }, { level: 'warn', title: 'w', detail: 'd', points: 10 }, { level: 'ok', title: 'ok', detail: 'd', points: 0 }, { level: 'info', title: 'i', detail: 'd', points: 0 }],
  tables: [{ title: 'Top holders', note: 'n', columns: ['#', 'Owner', '% of supply'], rows: [['1', 'Owner0', '10%'], ['2', 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v', '5%']] }],
  meta: { sources: ['On-chain', 'Market'], top10Pct: 45, mintAuthority: false, freezeAuthority: false, market: { liquidityUsd: 3000, volume24h: 100, ageSeconds: 4000, pairs: 1 } }, checkedAt: 'now', stale: true, staleSeconds: 120 };


function stub(name) {
  const listeners = {};
  const kids = [];
  const target = {
    __name: name, __listeners: listeners, __kids: kids,
    style: { setProperty() {} }, classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
    dataset: {}, value: '', hidden: false, disabled: false, textContent: '', innerHTML: '', className: '', files: [],
    addEventListener(t, fn) { (listeners[t] = listeners[t] || []).push(fn); },
    removeEventListener() {}, setAttribute() {}, getAttribute(a) { return a === 'data-tab' ? 'check' : a === 'data-ex' ? 'x' : null; },
    appendChild(c) { kids.push(c); return c; }, remove() {}, focus() {}, click() {}, scrollIntoView() {},
    querySelector() { return stub('qs'); }, querySelectorAll() { return []; },
    get lastChild() { return stub('last'); }, get firstChild() { return stub('first'); },
    dispatchEvent() { return true; },
  };
  return target;
}
const els = {};
const getEl = (id) => (ids.has(id) ? (els[id] = els[id] || stub(id)) : null);
const document = {
  querySelector(sel) { if (sel.startsWith('#')) return getEl(sel.slice(1)); return stub(sel); },
  querySelectorAll(sel) { return sel.includes('data-ex') ? [stub('ex1'), stub('ex2')] : sel.includes('tabbar') ? [stub('t1'), stub('t2'), stub('t3')] : []; },
  createElement(t) { return stub(t); }, createTextNode(t) { return { text: t }; },
  body: stub('body'), documentElement: stub('html'), addEventListener() {},
};
const win = { __handlers: {}, addEventListener(t, fn) { (win.__handlers[t] = win.__handlers[t] || []).push(fn); }, scrollTo() {}, matchMedia: () => ({ matches: false }), open() {} };
const sandbox = {
  window: win, document, navigator: { clipboard: null, serviceWorker: null }, location: { search: '', hash: '', origin: 'https://x', pathname: '/' },
  localStorage: { getItem() { return null; }, setItem() {}, removeItem() {} }, history: { replaceState() {} },
  URLSearchParams, URL, Blob: class {}, Event: class { constructor(t) { this.type = t; } }, Promise, setTimeout, clearTimeout, setInterval, clearInterval,
  requestAnimationFrame: (f) => setTimeout(f, 0), matchMedia: () => ({ matches: false }), console,
  fetch: async (u) => { log.push('fetch ' + u); return { ok: true, status: 200, json: async () => (String(u).includes('/api/check') ? SAMPLE : { verified: 2, updated: 'x', sources: {}, ok: true }) }; },
};
sandbox.window.localStorage = sandbox.localStorage;
Object.assign(win, sandbox);
const vm = require('vm');
try {
  vm.runInNewContext(script, sandbox);
  console.log('ok    app script starts without errors');
} catch (e) { console.log('FAILED to start the app script:', e.message, '\n', e.stack.split('\n').slice(0,6).join('\n')); process.exit(1); }
let failures = 0;

// click paths
const fire = (id, type, ev = {}) => { const e = els[id]; if (!e) return console.log('  (no element touched for #' + id + ')'); (e.__listeners[type] || []).forEach((fn) => fn({ preventDefault() {}, currentTarget: e, target: e, ...ev })); };
const check = async (what, fn) => { try { await fn(); console.log('ok   ', what); } catch (e) { failures++; console.log('FAIL ', what, '->', e.message); } };
(async () => {
  els.q = els.q || getEl('q'); els.q.value = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
  await check('submit the search form', async () => { fire('form', 'submit'); await new Promise((r) => setTimeout(r, 1200)); });
  await check('result rendered without an error', async () => {
    const kids = getEl('result').__kids; const last = kids[kids.length - 1];
    if (!last) throw new Error('nothing rendered');
    if (String(last.className).includes('err')) throw new Error('error shown: ' + last.textContent);
    if (String(last.className).includes('scan')) throw new Error('still on the scanning card');
  });
  await check('tap Paste', async () => fire('paste', 'click'));
  await check('tap theme', async () => fire('theme', 'click'));
  await check('report form', async () => { els.rpValue = getEl('rpValue'); els.rpValue.value = 'https://x.top'; fire('rpGo', 'click'); await new Promise((r) => setTimeout(r, 300)); });
  await check('compare tool', async () => { getEl('cmpIn').value = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB'; fire('cmpGo', 'click'); await new Promise((r) => setTimeout(r, 1200)); const kids = getEl('result').__kids; const last = kids[kids.length - 1]; if (String(last.className).includes('err')) throw new Error('error shown: ' + last.textContent); });
  await check('tx tool', async () => { getEl('txIn').value = 'x'.repeat(200); fire('txGo', 'click'); });
  await check('refresh watchlist', async () => fire('wRefresh', 'click'));
  if (failures) { console.log('\nUI tests FAILED'); process.exit(1); }
  console.log('\nUI tests passed.');
})();

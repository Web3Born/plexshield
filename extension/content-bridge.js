// Runs in the extension's isolated world. Relays transactions to the background script and shows the warning screen.
(function () {
  'use strict';
  var hasBrowser = typeof browser !== 'undefined' && browser.runtime;

  function send(msg) {
    return new Promise(function (res) {
      try {
        if (hasBrowser) browser.runtime.sendMessage(msg).then(res, function () { res(null); });
        else chrome.runtime.sendMessage(msg, function (r) { void chrome.runtime.lastError; res(r || null); });
      } catch (e) { res(null); }
    });
  }

  function reply(id, action) { window.postMessage({ source: 'plexshield-bridge', id: id, action: action }, '*'); }

  var RANK = { safe: 0, unknown: 1, risky: 2, danger: 3 };
  function worst(results) {
    var best = null;
    results.forEach(function (r) {
      if (!r || !r.verdict) return;
      if (!best || (RANK[r.verdict.level] || 0) > (RANK[best.verdict.level] || 0)) best = r;
    });
    return best;
  }

  window.addEventListener('message', function (e) {
    if (e.source !== window) return;
    var d = e.data;
    if (!d || d.source !== 'plexshield-page' || d.type !== 'review') return;
    window.postMessage({ source: 'plexshield-bridge', id: d.id, ack: true }, '*');

    Promise.all(d.txs.map(function (tx) { return send({ type: 'check-tx', tx: tx }); })).then(function (results) {
      if (results.some(function (r) { return r && r.skipped; })) return reply(d.id, 'proceed');
      var r = worst(results);
      if (!r) { toast('PlexShield could not check this transaction', 'unknown'); return reply(d.id, 'proceed'); }
      if (r.verdict.level === 'safe') { toast('PlexShield: Safe. No dangerous actions found.', 'safe'); return reply(d.id, 'proceed'); }
      overlay(r, d.host, function (action) { reply(d.id, action); });
    });
  });

  var COLORS = { safe: '#0F7A57', risky: '#9A6200', danger: '#BC3026', unknown: '#52606E' };
  var BGS = { safe: '#DDF3E9', risky: '#FBEFCF', danger: '#FADFDB', unknown: '#E3E9EE' };

  function el(tag, css, text) {
    var n = document.createElement(tag);
    if (css) n.style.cssText = css;
    if (text != null) n.textContent = text;
    return n;
  }

  function mount(node) {
    var host = el('div', 'all:initial;position:fixed;inset:0;z-index:2147483647');
    var root = host.attachShadow({ mode: 'closed' });
    root.appendChild(node);
    (document.documentElement || document.body).appendChild(host);
    return host;
  }

  function toast(text, level) {
    var t = el('div', 'position:fixed;right:16px;bottom:16px;max-width:320px;padding:12px 16px;border-radius:12px;font:600 14px/1.4 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.25);color:' + COLORS[level] + ';background:' + BGS[level] + ';border:2px solid ' + COLORS[level], text);
    var host = mount(t);
    host.style.cssText = 'all:initial;position:fixed;inset:auto 0 0 auto;z-index:2147483647;pointer-events:none';
    setTimeout(function () { host.remove(); }, 3500);
  }

  function overlay(r, site, done) {
    var level = r.verdict.level;
    var wrap = el('div', 'position:fixed;inset:0;background:rgba(9,18,29,.72);display:grid;place-items:center;padding:16px;font:15px/1.5 system-ui,-apple-system,sans-serif');
    var card = el('div', 'width:min(440px,100%);max-height:90vh;overflow:auto;background:#fff;color:#0E1B2B;border-radius:20px;box-shadow:0 20px 60px rgba(0,0,0,.4)');
    var head = el('div', 'padding:18px 20px;background:' + BGS[level] + ';color:' + COLORS[level]);
    head.appendChild(el('div', 'font:700 12px system-ui;opacity:.8', 'PlexShield checked this transaction from ' + site));
    head.appendChild(el('div', 'font:700 30px/1.1 system-ui;margin-top:4px', r.verdict.label));
    head.appendChild(el('div', 'margin-top:6px;color:#0E1B2B;font-weight:500', r.summary));
    card.appendChild(head);

    var list = el('div', 'padding:6px 20px');
    var shown = r.findings.filter(function (x) { return x.level === 'bad' || x.level === 'warn'; }).slice(0, 4);
    if (!shown.length) shown = r.findings.filter(function (x) { return x.level === 'info'; }).slice(0, 3);
    shown.forEach(function (x) {
      var row = el('div', 'padding:10px 0;border-top:1px solid #E1E8ED');
      row.appendChild(el('div', 'font-weight:700', x.title));
      row.appendChild(el('div', 'color:#4A5B6C;font-size:14px;margin-top:2px', x.detail));
      list.appendChild(row);
    });
    card.appendChild(list);

    var host;
    var actions = el('div', 'display:flex;gap:10px;padding:14px 20px 20px;flex-wrap:wrap');
    function finish(a) { host.remove(); document.removeEventListener('keydown', onKey, true); done(a); }
    function onKey(ev) { if (ev.key === 'Escape') finish('cancel'); }
    var cancel = el('button', 'flex:1;min-height:46px;border:0;border-radius:12px;background:#0E1B2B;color:#fff;font:700 15px system-ui;cursor:pointer', 'Cancel');
    var go = el('button', 'flex:1;min-height:46px;border:2px solid #C9D4DC;border-radius:12px;background:#fff;color:#0E1B2B;font:600 14px system-ui;cursor:pointer', level === 'danger' ? 'Sign anyway' : 'Continue to wallet');
    cancel.addEventListener('click', function () { finish('cancel'); });
    go.addEventListener('click', function () { finish('proceed'); });
    actions.appendChild(cancel);
    actions.appendChild(go);
    card.appendChild(actions);
    wrap.appendChild(card);
    host = mount(wrap);
    document.addEventListener('keydown', onKey, true);
    setTimeout(function () { cancel.focus(); }, 0);
  }
})();

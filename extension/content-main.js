// Runs inside the page. Wraps wallet signing methods so PlexShield can review a transaction first.
(function () {
  'use strict';
  if (window.__plexshieldGuard) return;
  window.__plexshieldGuard = true;

  var pending = {};
  var seq = 0;

  window.addEventListener('message', function (e) {
    if (e.source !== window) return;
    var d = e.data;
    if (!d || d.source !== 'plexshield-bridge') return;
    var p = pending[d.id];
    if (!p) return;
    if (d.ack) { p.acked = true; clearTimeout(p.timer); return; }
    delete pending[d.id];
    p.resolve(d.action);
  });

  function toBase64(bytes) {
    var s = '';
    for (var i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }

  function serialize(tx) {
    try {
      if (!tx || typeof tx.serialize !== 'function') return null;
      try { return toBase64(tx.serialize({ requireAllSignatures: false, verifySignatures: false })); }
      catch (e) { return toBase64(tx.serialize()); }
    } catch (e) { return null; }
  }

  // Resolves 'proceed' or 'cancel'. If the extension does not answer in 2s, we never block the user.
  function review(txs) {
    return new Promise(function (resolve) {
      var list = txs.map(serialize).filter(Boolean);
      if (!list.length) return resolve('proceed');
      var id = ++seq;
      var p = { resolve: resolve, acked: false };
      p.timer = setTimeout(function () { if (!p.acked && pending[id]) { delete pending[id]; resolve('proceed'); } }, 2000);
      pending[id] = p;
      window.postMessage({ source: 'plexshield-page', type: 'review', id: id, txs: list, host: location.hostname }, '*');
    });
  }

  function wrap(provider, name) {
    var orig = provider && provider[name];
    if (typeof orig !== 'function' || orig.__ps) return;
    var wrapped = function () {
      var self = this, args = arguments;
      var txs = name === 'signAllTransactions' ? (args[0] || []) : [args[0]];
      return review(txs).then(function (action) {
        if (action === 'cancel') {
          var err = new Error('User rejected the request.');
          err.code = 4001;
          throw err;
        }
        return orig.apply(self, args);
      });
    };
    wrapped.__ps = true;
    try { provider[name] = wrapped; } catch (e) { /* read-only provider */ }
  }

  function patch() {
    var list = [window.solana, window.phantom && window.phantom.solana, window.solflare, window.backpack, window.glow && window.glow.solana];
    list.forEach(function (p) {
      if (!p) return;
      ['signTransaction', 'signAllTransactions', 'signAndSendTransaction'].forEach(function (n) { wrap(p, n); });
    });
  }

  patch();
  var tries = 0;
  var iv = setInterval(function () { patch(); if (++tries > 30) clearInterval(iv); }, 500);
  window.addEventListener('load', patch);
  window.addEventListener('solana#initialized', patch);
})();

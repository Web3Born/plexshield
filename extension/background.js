'use strict';
// Talks to the PlexShield API. The page never calls the API directly, so site security
// policies cannot block it, and sites cannot see the results.
var API = 'https://shield.afriplexlab.xyz';
var ext = typeof browser !== 'undefined' && browser.runtime ? browser : chrome;

function getJson(url, init) {
  var ctl = new AbortController();
  var timer = setTimeout(function () { ctl.abort(); }, 9000);
  init = init || {};
  init.signal = ctl.signal;
  return fetch(url, init).then(function (r) { return r.json(); }).catch(function () { return { error: 'offline' }; })
    .then(function (d) { clearTimeout(timer); return d; });
}

function enabled() {
  return ext.storage.sync.get({ enabled: true }).then(function (s) { return s.enabled !== false; }, function () { return true; });
}

ext.runtime.onMessage.addListener(function (msg, _sender, sendResponse) {
  if (!msg) return false;
  if (msg.type === 'check-tx') {
    enabled().then(function (on) {
      if (!on) return { skipped: true };
      return getJson(API + '/api/tx', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tx: msg.tx }) });
    }).then(sendResponse);
    return true;
  }
  if (msg.type === 'check-site') {
    // only the hostname is sent, never the full address
    getJson(API + '/api/check?q=' + encodeURIComponent('https://' + msg.host)).then(sendResponse);
    return true;
  }
  return false;
});

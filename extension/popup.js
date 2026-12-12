'use strict';
var ext = typeof browser !== 'undefined' && browser.runtime ? browser : chrome;
var COLORS = { safe: ['#0F7A57', '#DDF3E9'], risky: ['#9A6200', '#FBEFCF'], danger: ['#BC3026', '#FADFDB'], unknown: ['#52606E', '#E3E9EE'] };
var box = document.getElementById('site');
var toggle = document.getElementById('enabled');

ext.storage.sync.get({ enabled: true }).then(function (s) { toggle.checked = s.enabled !== false; });
toggle.addEventListener('change', function () { ext.storage.sync.set({ enabled: toggle.checked }); });

function say(text) { box.textContent = ''; var d = document.createElement('div'); d.className = 'muted'; d.textContent = text; box.appendChild(d); }

ext.tabs.query({ active: true, currentWindow: true }).then(function (tabs) {
  var host = '';
  try { var u = new URL(tabs[0].url); if (/^https?:$/.test(u.protocol)) host = u.hostname; } catch (e) {}
  if (!host) return say('This page cannot be checked.');
  ext.runtime.sendMessage({ type: 'check-site', host: host }).then(function (r) {
    if (!r || !r.verdict) return say('Could not reach PlexShield. Try again later.');
    var c = COLORS[r.verdict.level] || COLORS.unknown;
    var card = document.createElement('div');
    card.className = 'card';
    card.style.setProperty('--fg', c[0]);
    card.style.setProperty('--bg', c[1]);
    var parts = [['host', host], ['label', r.verdict.label], ['p', r.summary]];
    parts.forEach(function (p) {
      var n = document.createElement(p[0] === 'p' ? 'p' : 'div');
      if (p[0] !== 'p') n.className = p[0];
      n.textContent = p[1];
      card.appendChild(n);
    });
    box.textContent = '';
    box.appendChild(card);
  }, function () { say('Could not reach PlexShield. Try again later.'); });
});

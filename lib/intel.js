'use strict';
// PlexShield Intelligence: the verified and reported threat list that feeds every check.
// Entries live in data/threats.json (open, auditable, reviewed by humans). See INTEL_POLICY.md.

const data = require('../data/threats.json');

const LABELS = {
  phishing: 'phishing', rug_pull: 'rug pull', drainer: 'wallet drainer', fake_airdrop: 'fake airdrop',
  impersonation: 'impersonation', honeypot: 'honeypot', other: 'scam',
};
const entries = (Array.isArray(data.entries) ? data.entries : []).filter((e) => e && e.type && e.value);
const byValue = new Map();
const domains = [];
for (const e of entries) {
  if (e.type === 'domain') domains.push({ ...e, value: String(e.value).toLowerCase() });
  else byValue.set(String(e.value), e);
}

const lookupAddress = (a) => byValue.get(String(a)) || null;
const lookupDomain = (host) => {
  const h = String(host || '').toLowerCase();
  return domains.find((d) => h === d.value || h.endsWith(`.${d.value}`)) || null;
};

function summary(e) {
  if (!e) return null;
  return {
    status: e.status === 'verified' ? 'verified' : 'reported',
    category: e.category || 'other',
    label: LABELS[e.category] || 'scam',
    reports: Number(e.reports) || 1,
    verifiedAt: e.verifiedAt || null,
    firstSeen: e.firstSeen || null,
    evidence: Array.isArray(e.evidence) ? e.evidence.slice(0, 3) : [],
    note: e.note ? String(e.note).slice(0, 200) : '',
  };
}

// Turns an entry into a finding. `who` adds context, for example "Creator wallet".
function finding(e, who = '') {
  const s = summary(e);
  if (!s) return null;
  const pre = who ? `${who}: ` : '';
  const facts = [s.note, `Reported ${s.reports} time${s.reports > 1 ? 's' : ''}.`, s.verifiedAt ? `Verified ${s.verifiedAt}.` : '', s.evidence[0] ? `Evidence: ${s.evidence[0]}` : ''].filter(Boolean).join(' ');
  return s.status === 'verified'
    ? { level: 'bad', title: `${pre}Verified scam (${s.label})`, detail: facts, points: 100, cat: 'intel' }
    : { level: 'warn', title: `${pre}Reported as a possible scam (${s.label})`, detail: `Not verified yet. ${facts}`, points: 30, cat: 'intel' };
}

const stats = () => ({
  updated: data.updated || null,
  verified: entries.filter((e) => e.status === 'verified').length,
  reported: entries.filter((e) => e.status !== 'verified').length,
  byType: entries.reduce((o, e) => { o[e.type] = (o[e.type] || 0) + 1; return o; }, {}),
});

const feed = () => ({ updated: data.updated || null, entries: entries.filter((e) => e.status === 'verified').map((e) => ({ type: e.type, value: e.value, category: e.category, reports: e.reports || 1, verifiedAt: e.verifiedAt || null })) });

module.exports = { lookupAddress, lookupDomain, summary, finding, stats, feed, LABELS };

'use strict';
// Community scam reports. Reports become GitHub issues (public, reviewable, labelled "pending-review").
// Nothing is added to the threat list until a person verifies the evidence. See INTEL_POLICY.md.

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const CATEGORIES = ['phishing', 'rug_pull', 'drainer', 'fake_airdrop', 'impersonation', 'honeypot', 'other'];
const bad = (m) => Object.assign(new Error(m), { status: 400 });
const seen = new Map();

function validate(body) {
  const b = body && typeof body === 'object' ? body : {};
  if (b.website) throw bad('Rejected.'); // hidden honeypot field: real people never fill it in
  const value = String(b.value || '').trim().slice(0, 300);
  if (!value) throw bad('Add the address or link you are reporting.');
  const description = String(b.description || '').trim().slice(0, 1500);
  if (description.length < 10) throw bad('Tell us briefly what happened, in at least one sentence.');
  const evidence = String(b.evidence || '').trim().slice(0, 300);
  if (evidence && !/^https?:\/\/\S+$/i.test(evidence)) throw bad('Evidence must be a link that starts with https://');
  const category = CATEGORIES.includes(b.category) ? b.category : 'other';
  const kind = BASE58.test(value) ? 'address' : /\./.test(value) ? 'link' : '';
  if (!kind) throw bad('That does not look like a Solana address or a link.');
  return { value, kind, category, description, evidence };
}

function issueContent(r) {
  const short = r.value.length > 24 ? `${r.value.slice(0, 10)}\u2026${r.value.slice(-6)}` : r.value;
  return {
    title: `[Report] ${r.category}: ${short}`,
    body: [
      `**Reported:** \`${r.value}\``, `**Type:** ${r.kind}`, `**Category:** ${r.category}`,
      `**Evidence:** ${r.evidence || 'none given'}`, '', '**What happened**', r.description, '',
      '---', 'Submitted through PlexShield. Not verified yet.',
    ].join('\n'),
  };
}

function issueUrl(r, repo) {
  const c = issueContent(r);
  return `https://github.com/${repo}/issues/new?labels=report&title=${encodeURIComponent(c.title)}&body=${encodeURIComponent(c.body)}`;
}

async function submit(r) {
  const repo = process.env.GITHUB_REPO || 'Web3Born/plexshield';
  const token = process.env.GITHUB_TOKEN;
  const key = `${r.kind}:${r.value}`;
  if (seen.has(key) && Date.now() - seen.get(key) < 10 * 60_000) return { ok: true, mode: 'duplicate' };
  seen.set(key, Date.now());
  if (seen.size > 2000) seen.clear();
  if (!token) return { ok: true, mode: 'link', url: issueUrl(r, repo) };
  try {
    const c = issueContent(r);
    const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'content-type': 'application/json', 'user-agent': 'PlexShield', 'x-github-api-version': '2022-11-28' },
      body: JSON.stringify({ title: c.title, body: c.body, labels: ['report', 'pending-review'] }),
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw new Error(`GitHub ${res.status}`);
    const j = await res.json();
    return { ok: true, mode: 'issue', id: j.number };
  } catch {
    return { ok: true, mode: 'link', url: issueUrl(r, repo) }; // never lose a report: hand the person a prefilled link
  }
}

module.exports = { validate, submit, CATEGORIES };

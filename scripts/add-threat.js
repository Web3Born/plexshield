#!/usr/bin/env node
'use strict';
// Add or update an entry in data/threats.json.
//   node scripts/add-threat.js <wallet|token|domain> <value> <category> --evidence <https link> --note "short fact" [--status reported|verified] [--reports N]
// Verified entries REQUIRE evidence. Categories: phishing rug_pull drainer fake_airdrop impersonation honeypot other
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'threats.json');
const TYPES = ['wallet', 'token', 'domain'];
const CATS = ['phishing', 'rug_pull', 'drainer', 'fake_airdrop', 'impersonation', 'honeypot', 'other'];
const [type, rawValue, category, ...rest] = process.argv.slice(2);
const flag = (n) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest[i + 1] : undefined; };
const die = (m) => { console.error(m); process.exit(1); };

if (!TYPES.includes(type) || !rawValue || !CATS.includes(category)) die(`Usage: node scripts/add-threat.js <${TYPES.join('|')}> <value> <${CATS.join('|')}> --evidence <link> --note "text" [--status reported|verified] [--reports N]`);
const status = flag('status') || 'verified';
const evidence = flag('evidence');
if (status === 'verified' && !(evidence && /^https?:\/\//i.test(evidence))) die('Verified entries need --evidence with a link (screenshot, explorer link, or post).');
let value = rawValue.trim();
if (type === 'domain') value = value.toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');

const db = JSON.parse(fs.readFileSync(FILE, 'utf8'));
const today = new Date().toISOString().slice(0, 10);
let e = db.entries.find((x) => x.type === type && x.value === value);
if (!e) { e = { type, value, category, status, reports: 0, evidence: [], note: '', firstSeen: today }; db.entries.push(e); }
e.category = category;
e.status = status === 'verified' || e.status === 'verified' ? 'verified' : 'reported';
e.reports = Number(flag('reports')) || (e.reports || 0) + 1;
if (evidence && !e.evidence.includes(evidence)) e.evidence.push(evidence);
if (flag('note')) e.note = flag('note').slice(0, 200);
if (e.status === 'verified') e.verifiedAt = today;
db.updated = today;
fs.writeFileSync(FILE, JSON.stringify(db, null, 2) + '\n');
console.log(`${e.status === 'verified' ? 'Verified' : 'Reported'}: ${type} ${value} (${category}). Entries: ${db.entries.length}. Now run: npm test && git add -A && git commit -m "Intel: add ${type}" && git push`);

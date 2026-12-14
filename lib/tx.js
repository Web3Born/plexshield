'use strict';
// Transaction check: decodes a serialized Solana transaction locally (no dependencies),
// flags dangerous instructions, and (best effort) simulates it on the network.

const { rpc } = require('./rpc');
const { build, verdictFor, f } = require('./risk');
const intel = require('./intel');

const ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58enc(buf) {
  let n = 0n;
  for (const b of buf) n = (n << 8n) | BigInt(b);
  let s = '';
  while (n > 0n) { s = ALPHABET[Number(n % 58n)] + s; n /= 58n; }
  for (const b of buf) { if (b === 0) s = '1' + s; else break; }
  return s || '1';
}
function b58dec(str) {
  let n = 0n;
  for (const c of str) {
    const i = ALPHABET.indexOf(c);
    if (i < 0) throw new Error('bad base58');
    n = n * 58n + BigInt(i);
  }
  const bytes = [];
  while (n > 0n) { bytes.unshift(Number(n & 255n)); n >>= 8n; }
  for (const c of str) { if (c === '1') bytes.unshift(0); else break; }
  return Uint8Array.from(bytes);
}

const SYSTEM = '11111111111111111111111111111111';
const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const TOKEN22 = 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb';
const KNOWN_PROGRAMS = {
  [SYSTEM]: 'System Program',
  [TOKEN]: 'Token Program',
  [TOKEN22]: 'Token-2022 Program',
  ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL: 'Associated Token Account Program',
  ComputeBudget111111111111111111111111111111: 'Compute Budget',
  MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr: 'Memo',
  Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo: 'Memo',
  Stake11111111111111111111111111111111111111: 'Stake Program',
  JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4: 'Jupiter (swap)',
  '675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8': 'Raydium (swap)',
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: 'Orca Whirlpools (swap)',
  metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s: 'Metaplex Token Metadata',
};
const KNOWN_MINTS = {
  So11111111111111111111111111111111111111112: 'SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
};

const bad = (msg) => Object.assign(new Error(msg), { status: 400 });
const short = (a) => (a && a.length > 12 ? `${a.slice(0, 4)}\u2026${a.slice(-4)}` : a || 'unknown');
const sol = (l) => { const v = Number(l) / 1e9; return `${v.toFixed(v < 0.01 ? 6 : 4).replace(/\.?0+$/, '')} SOL`; };

// ---------- parsing ----------

function shortvec(b, o) {
  let len = 0;
  for (let i = 0; i < 3; i++) {
    const e = b[o + i];
    if (e === undefined) throw bad('truncated');
    len |= (e & 0x7f) << (i * 7);
    if (!(e & 0x80)) return [len, o + i + 1];
  }
  throw bad('bad length');
}

function parseTx(b) {
  let [nsig, o] = shortvec(b, 0);
  if (nsig < 1 || nsig > 16) throw bad('bad signature count');
  o += nsig * 64;
  let version = 'legacy';
  if (b[o] & 0x80) { version = b[o] & 0x7f; o += 1; }
  const numReq = b[o++]; o += 2; // header: required signers, then two read-only counts
  let nk; [nk, o] = shortvec(b, o);
  if (nk < 1 || nk > 256 || o + nk * 32 > b.length) throw bad('bad accounts');
  const keys = [];
  for (let i = 0; i < nk; i++) { keys.push(b58enc(b.slice(o, o + 32))); o += 32; }
  o += 32; // recent blockhash
  let ni; [ni, o] = shortvec(b, o);
  if (ni < 1 || ni > 64) throw bad('bad instruction count');
  const ix = [];
  for (let i = 0; i < ni; i++) {
    const programIdIndex = b[o++];
    let na; [na, o] = shortvec(b, o);
    const accounts = Array.from(b.slice(o, o + na)); o += na;
    let nd; [nd, o] = shortvec(b, o);
    const data = Buffer.from(b.slice(o, o + nd)); o += nd;
    if (o > b.length || programIdIndex >= keys.length) throw bad('bad instruction');
    ix.push({ programIdIndex, accounts, data });
  }
  let lookups = 0;
  if (version !== 'legacy') {
    [lookups, o] = shortvec(b, o);
  }
  return { version, numReq, keys, ix, lookups };
}

function decodeInput(raw) {
  const s = String(raw || '').replace(/\s+/g, '');
  if (!s) throw bad('Paste a transaction.');
  const tries = [
    () => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'),
    () => Buffer.from(b58dec(s)),
  ];
  for (const t of tries) {
    try { return parseTx(t()); } catch { /* try next encoding */ }
  }
  throw bad('That does not look like a Solana transaction. Paste it as base64.');
}

// ---------- analysis ----------

const MAX_U64 = 0xffffffffffffffffn;

function analyze(tx) {
  const findings = [];
  const { keys, numReq } = tx;
  const acct = (i) => keys[i] || null;
  const label = (i) => (keys[i] ? short(keys[i]) : 'a hidden account');
  const isSigner = (i) => i < numReq;
  let unknownPrograms = 0;

  findings.push(f('info', `${tx.ix.length} instruction${tx.ix.length > 1 ? 's' : ''}`,
    `Wallet that signs and pays: ${keys[0]}.`));

  if (tx.lookups > 0) {
    findings.push(f('warn', 'Some accounts are hidden',
      'This transaction uses address lookup tables, so this check cannot see every account involved.', 10));
  }

  for (const key of new Set(keys)) {
    const hit = intel.lookupAddress(key);
    if (hit) findings.push({ ...intel.finding(hit, `Account ${short(key)}`), cat: 'intel' });
  }

  for (const { programIdIndex, accounts, data } of tx.ix) {
    const prog = keys[programIdIndex];
    const name = KNOWN_PROGRAMS[prog];

    if (prog === SYSTEM) {
      const d = data.length >= 4 ? data.readUInt32LE(0) : -1;
      if ((d === 2 || d === 11) && data.length >= 12) {
        findings.push(f('info', `Sends ${sol(data.readBigUInt64LE(4))} to ${label(accounts[1])}`,
          `From ${label(accounts[0])}. Check that the receiving address is the one you expect.`));
      } else if (d === 1 && data.length >= 36) {
        const owner = b58enc(data.subarray(4, 36));
        if (owner !== SYSTEM && isSigner(accounts[0])) {
          findings.push(f('bad', 'Hands your wallet to another program',
            `Reassigns ownership of ${label(accounts[0])} to ${short(owner)}. Drainer scams use this trick. Do not sign.`, 80));
        } else if (owner !== SYSTEM) {
          findings.push(f('warn', 'Reassigns an account to another program', `New owner: ${short(owner)}.`, 25));
        }
      } else if (d === 0) {
        findings.push(f('info', 'Creates a new account', 'Normal when opening a token account or app account.'));
      } else {
        findings.push(f('info', 'System instruction', 'Standard Solana account operation.'));
      }
    } else if (prog === TOKEN || prog === TOKEN22) {
      const d = data[0];
      if ((d === 4 || d === 13) && data.length >= 9) {
        const amount = data.readBigUInt64LE(1);
        const delegate = d === 4 ? accounts[1] : accounts[2];
        if (amount >= MAX_U64 / 2n) {
          findings.push(f('bad', 'Unlimited spending permission',
            `Lets ${label(delegate)} spend ALL of this token in your account, any time. This is how wallets get drained. Do not sign unless you fully trust them.`, 70));
        } else {
          findings.push(f('warn', 'Gives someone permission to spend your tokens',
            `Lets ${label(delegate)} spend up to ${amount.toString()} units (raw amount) from your token account.`, 25));
        }
      } else if (d === 5) {
        findings.push(f('ok', 'Removes a spending permission', 'Revokes access you gave earlier. This is a safe action.'));
      } else if (d === 6 && data.length >= 3) {
        const type = data[1];
        const next = data[2] === 1 && data.length >= 35 ? b58enc(data.subarray(3, 35)) : null;
        if (!next) {
          findings.push(f('info', 'Removes an authority', 'Permanently gives up one control right on the account or token.'));
        } else if (type === 2) {
          findings.push(f('bad', 'Gives away control of a token account',
            `Transfers ownership of ${label(accounts[0])} to ${short(next)}. They would control your tokens. Do not sign.`, 80));
        } else if (type === 3) {
          findings.push(f('warn', 'Changes who can close an account', `New authority: ${short(next)}.`, 40));
        } else {
          findings.push(f('warn', type === 0 ? 'Changes who can mint tokens' : 'Changes who can freeze accounts', `New authority: ${short(next)}.`, 30));
        }
      } else if ((d === 3 || d === 12) && data.length >= 9) {
        const amount = data.readBigUInt64LE(1);
        const dec = d === 12 && data.length >= 10 ? data[9] : null;
        const mint = d === 12 ? acct(accounts[1]) : null;
        const text = dec !== null ? (Number(amount) / 10 ** dec).toString() : `${amount.toString()} units`;
        const dest = d === 12 ? accounts[2] : accounts[1];
        findings.push(f('info', `Sends ${text}${mint ? ' ' + (KNOWN_MINTS[mint] || short(mint)) : ''} to ${label(dest)}`,
          'Token transfer. Check the receiving address.'));
      } else if (d === 9) {
        findings.push(f('info', 'Closes a token account', `Remaining rent goes to ${label(accounts[1])}. Normal cleanup.`));
      } else if (d === 8 || d === 15) {
        findings.push(f('warn', 'Burns tokens', 'This destroys tokens permanently.', 15));
      } else {
        findings.push(f('info', `${name} instruction`, 'Standard token operation.'));
      }
    } else if (name) {
      findings.push(f('info', `Uses ${name}`, 'A well-known program.'));
    } else {
      unknownPrograms += 1;
      findings.push(f('warn', `Unrecognised program ${short(prog)}`,
        'PlexShield does not know this program. Only sign if you trust the app asking you, and confirm the address in its docs.', 15));
    }
  }
  return { findings, unknownPrograms };
}

const tokenInfo = (a) => {
  const p = a && a.data && a.data.parsed;
  const i = p && p.type === 'account' && p.info;
  if (!i || !i.tokenAmount) return null;
  return { owner: i.owner, mint: i.mint, amount: BigInt(i.tokenAmount.amount), decimals: i.tokenAmount.decimals };
};

function units(abs, dec) {
  const s = abs.toString();
  if (!dec) return s;
  const p = s.padStart(dec + 1, '0');
  const frac = p.slice(-dec).replace(/0+$/, '');
  return frac ? `${p.slice(0, -dec)}.${frac}` : p.slice(0, -dec);
}

async function simulation(b64, tx) {
  const findings = [];
  const changes = [];
  const payer = tx.keys[0];
  const candidates = [...new Set([payer, ...tx.keys.slice(1).filter((k) => !KNOWN_PROGRAMS[k])])].slice(0, 40);

  const [simR, preR] = await Promise.allSettled([
    rpc('simulateTransaction', [b64, { encoding: 'base64', sigVerify: false, replaceRecentBlockhash: true, commitment: 'confirmed', accounts: { encoding: 'jsonParsed', addresses: candidates } }]),
    rpc('getMultipleAccounts', [candidates, { encoding: 'jsonParsed', commitment: 'confirmed' }]),
  ]);
  if (simR.status !== 'fulfilled') {
    findings.push(f('info', 'Simulation unavailable', 'Could not run this transaction on the network. The decoded instructions above still apply.'));
    return { findings, changes };
  }
  const v = simR.value?.value || {};
  if (v.err) {
    findings.push(f('warn', 'Simulation reports an error',
      `The network says this would fail: ${JSON.stringify(v.err).slice(0, 140)}. It may also be stale or already used.`, 10));
    return { findings, changes };
  }
  const post = v.accounts || [];
  const pre = preR.status === 'fulfilled' ? preR.value?.value || [] : null;

  // SOL
  let solGain = false;
  const postLamports = post[0] ? Number(post[0].lamports) : null;
  const preLamports = pre && pre[0] ? Number(pre[0].lamports) : null;
  if (postLamports !== null && preLamports !== null) {
    const out = (preLamports - postLamports) / 1e9;
    solGain = (postLamports - preLamports) / 1e9 > 0.001;
    if (out > 0.05 && preLamports > 0 && (preLamports - postLamports) / preLamports > 0.9) {
      findings.push(f('bad', 'Takes almost all your SOL',
        `Your wallet would go from ${sol(preLamports)} to ${sol(postLamports)}. Do not sign.`, 65));
    } else if (out > 0) {
      findings.push(f('info', `Your SOL drops by about ${sol(preLamports - postLamports)}`, 'Includes network fees and any transfers.'));
    } else {
      findings.push(f('ok', 'No SOL leaves your wallet', 'The simulation shows no SOL leaving the signing wallet.'));
    }
  }

  // tokens owned by the signer, before and after
  if (pre) {
    const byMint = new Map();
    const emptied = new Set();
    candidates.forEach((addr, i) => {
      const after = tokenInfo(post[i]);
      if (!after || after.owner !== payer) return;
      const before = tokenInfo(pre[i]);
      const beforeAmt = before ? before.amount : 0n;
      const delta = after.amount - beforeAmt;
      if (delta === 0n) return;
      const m = byMint.get(after.mint) || { delta: 0n, decimals: after.decimals };
      m.delta += delta;
      byMint.set(after.mint, m);
      if (delta < 0n && after.amount === 0n) emptied.add(after.mint);
    });

    let outflow = false, inflow = solGain;
    for (const [mint, m] of byMint) {
      const name = KNOWN_MINTS[mint] || short(mint);
      const abs = m.delta < 0n ? -m.delta : m.delta;
      changes.push({ mint, symbol: name, delta: `${m.delta < 0n ? '-' : '+'}${units(abs, m.decimals)}` });
      if (m.delta < 0n) {
        outflow = true;
        findings.push(f('info', `You send ${units(abs, m.decimals)} ${name}`, 'Leaves your token account in this transaction.'));
        if (emptied.has(mint)) findings.push(f('warn', `Empties your ${name} balance`, 'Your whole balance of this token would go. Fine if you meant to send everything.', 15));
      } else {
        inflow = true;
        findings.push(f('info', `You receive ${units(abs, m.decimals)} ${name}`, 'Arrives in your token account in this transaction.'));
      }
    }
    if (outflow && !inflow) {
      findings.push(f('warn', 'You give tokens and get nothing back',
        'Normal for a plain transfer to someone. Suspicious if this is a swap, a claim, or a mint.', 15));
    }
  }
  return { findings, changes };
}

async function checkTransaction(input, opts = {}) {
  const tx = decodeInput(input);
  const { findings, unknownPrograms } = analyze(tx);
  let changes = [];

  if (opts.simulate !== false) {
    const raw = String(input).replace(/\s+/g, '');
    const b64 = /^[A-Za-z0-9+/]+={0,2}$/.test(raw) ? raw : Buffer.from(b58dec(raw)).toString('base64');
    const sim = await simulation(b64, tx);
    findings.push(...sim.findings);
    changes = sim.changes;
  }

  const score = Math.min(100, findings.reduce((n, x) => n + (x.points || 0), 0));
  let verdict = verdictFor(score);
  let summary;
  if (verdict.level === 'safe' && unknownPrograms > 0) {
    verdict = { level: 'unknown', label: 'Unverified', score };
    summary = 'No dangerous actions found, but it uses programs PlexShield does not recognise. Only sign if you trust the app.';
  } else if (verdict.level === 'safe') {
    summary = 'No dangerous actions found in this transaction. This is a check, not a guarantee.';
  }
  const raw = String(input).replace(/\s+/g, '');
  return build('transaction', `${raw.slice(0, 10)}\u2026${raw.slice(-6)} (${raw.length} characters)`, 'Transaction', findings, {
    verdict, summary, meta: { version: tx.version, instructions: tx.ix.length, signer: tx.keys[0], changes },
  });
}

module.exports = { checkTransaction, b58enc, b58dec, parseTx, decodeInput };

'use strict';

const { rpc } = require('./rpc');
const { fetchMarket, marketFindings } = require('./market');
const { portfolio, portfolioResult } = require('./portfolio');
const { sellTest } = require('./jupiter');
const { rugcheck, rugcheckFindings } = require('./rugcheck');
const intel = require('./intel');
const { findCreator, walletAge } = require('./creator');

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SYSTEM_PROGRAM = '11111111111111111111111111111111';
const TOKEN_PROGRAMS = new Set([
  'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', // SPL Token
  'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb', // Token-2022
]);

// Mint addresses we recognise, so issuer-controlled features (like USDC's freeze authority)
// are not treated as scam signals.
const KNOWN_TOKENS = {
  So11111111111111111111111111111111111111112: 'Wrapped SOL',
  EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: 'USDC',
  Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: 'USDT',
  JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN: 'JUP',
  DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263: 'BONK',
};

const OFFICIAL_DOMAINS = [
  'phantom.app', 'solflare.com', 'jup.ag', 'raydium.io', 'solana.com', 'backpack.app',
  'magiceden.io', 'orca.so', 'marinade.finance', 'kamino.finance', 'tensor.trade',
  'jito.network', 'meteora.ag', 'drift.trade', 'helius.dev', 'solanamobile.com',
  'colosseum.org', 'superteam.fun', 'solscan.io', 'solana.fm', 'birdeye.so', 'dexscreener.com',
];

// [brand name used in lookalikes, real domain]
const BRANDS = [
  ['phantom', 'phantom.app'], ['solflare', 'solflare.com'], ['raydium', 'raydium.io'],
  ['jupiter', 'jup.ag'], ['magiceden', 'magiceden.io'], ['backpack', 'backpack.app'],
  ['solana', 'solana.com'], ['marinade', 'marinade.finance'], ['kamino', 'kamino.finance'],
  ['tensor', 'tensor.trade'], ['orca', 'orca.so'], ['jito', 'jito.network'],
  ['meteora', 'meteora.ag'], ['drift', 'drift.trade'], ['helius', 'helius.dev'],
];

const BAD_WORDS = [
  'airdrop', 'claim', 'giveaway', 'free', 'reward', 'bonus', 'verify', 'validate',
  'connect-wallet', 'walletconnect', 'sync', 'restore', 'recover', 'unlock', 'support-',
];
const RISKY_TLDS = ['top', 'click', 'zip', 'mov', 'gq', 'tk', 'ml', 'cf', 'ga', 'icu', 'buzz', 'rest', 'cfd', 'sbs'];

const f = (level, title, detail, points = 0) => ({ level, title, detail, points });

function verdictFor(score) {
  if (score >= 60) return { level: 'danger', label: 'Danger', score };
  if (score >= 25) return { level: 'risky', label: 'Risky', score };
  return { level: 'safe', label: 'Safe', score };
}

function summaryFor(level) {
  if (level === 'danger') return 'Do not sign or send anything until you have verified this another way.';
  if (level === 'risky') return 'Proceed with care. Review the flags below before you sign.';
  if (level === 'safe') return 'No major red flags found. This is a check, not a guarantee.';
  return 'We could not give a clear verdict. Verify this yourself before you sign.';
}

const CATS = [
  ['contract', /frozen|freeze|mint|authority|delegate|transfer|supply is fixed|recognised|closed/i],
  ['holders', /hold(s|er)|top 10|supply is zero|creator/i],
  ['history', /created|around for|active token|age unavail/i],
  ['market', /pump|liquid|pool|volume|price|market|trading|bonding|website|social|sellers|buys|rugcheck|sell route|sold on/i],
];
const catOf = (title) => (CATS.find(([, re]) => re.test(title)) || ['other'])[0];

function categorize(findings) {
  const out = {};
  for (const [name] of CATS) {
    const items = findings.filter((x) => x.cat === name);
    const pts = items.reduce((n, x) => n + (x.points || 0), 0);
    out[name] = pts >= 25 ? 'high' : pts > 0 ? 'caution' : items.some((x) => x.level === 'ok') ? 'clear' : 'unknown';
  }
  return out;
}

function build(type, input, title, findings, extra = {}) {
  findings.forEach((x) => { if (!x.cat) x.cat = catOf(x.title); });
  const score = Math.min(100, findings.reduce((n, x) => n + (x.points || 0), 0));
  const verdict = extra.verdict || verdictFor(score);
  return {
    input,
    type,
    title,
    verdict,
    summary: extra.summary || summaryFor(verdict.level),
    findings,
    intel: extra.intel || undefined,
    categories: type === 'token' ? categorize(findings) : undefined,
    tables: extra.tables || [],
    meta: extra.meta || {},
    checkedAt: new Date().toISOString(),
  };
}

const pct = (n) => `${(n * 100).toFixed(n >= 0.1 ? 0 : 1)}%`;

function ageText(seconds) {
  const days = seconds / 86400;
  if (days < 1) return `${Math.max(1, Math.round(seconds / 3600))} hours`;
  if (days < 60) return `${Math.round(days)} days`;
  return `${Math.round(days / 30)} months`;
}

// ---------- tokens ----------

async function checkToken(address, parsed) {
  const info = parsed.info || {};
  const known = KNOWN_TOKENS[address];
  const findings = [];

  if (known) {
    findings.push(f('ok', `Recognised token: ${known}`, 'This mint address matches a well-known token.'));
  }

  if (info.mintAuthority) {
    findings.push(f('warn', 'New tokens can still be created',
      'A mint authority is set, so whoever holds it can create more supply and dilute holders.', 25));
  } else {
    findings.push(f('ok', 'Supply is fixed', 'No mint authority. No one can create more of this token.'));
  }

  if (info.freezeAuthority) {
    findings.push(f('warn', 'Accounts can be frozen',
      'A freeze authority is set, so its holder can freeze your tokens so you cannot move them.', 20));
  } else {
    findings.push(f('ok', 'No freeze authority', 'No one can freeze your balance.'));
  }

  for (const ext of info.extensions || []) {
    const name = ext.extension;
    const state = ext.state || {};
    if (name === 'permanentDelegate') {
      findings.push(f('bad', 'Permanent delegate can move your tokens',
        'Token-2022 permanent delegate: one address can transfer or burn tokens from any holder.', 40));
    } else if (name === 'transferHook') {
      findings.push(f('warn', 'Custom code runs on every transfer',
        'A transfer hook program can block or change transfers. Check what it does.', 15));
    } else if (name === 'transferFeeConfig') {
      const bps = Number(state.newerTransferFee?.transferFeeBasisPoints ?? state.olderTransferFee?.transferFeeBasisPoints ?? 0);
      if (bps >= 500) {
        findings.push(f('warn', `High transfer fee (${(bps / 100).toFixed(1)}%)`,
          'Every transfer of this token takes a fee. Selling may cost more than you expect.', 20));
      } else {
        findings.push(f('info', `Transfer fee (${(bps / 100).toFixed(2)}%)`, 'This token charges a fee on transfers.'));
      }
    } else if (name === 'defaultAccountState' && String(state.accountState).toLowerCase() === 'frozen') {
      findings.push(f('warn', 'New holder accounts start frozen',
        'You may not be able to move this token until the issuer unfreezes your account.', 20));
    } else if (name === 'nonTransferable') {
      findings.push(f('warn', 'Token cannot be transferred', 'This token is non-transferable. You cannot sell or send it.', 10));
    } else if (name === 'mintCloseAuthority') {
      findings.push(f('info', 'Mint can be closed', 'An authority can close this mint if the supply is zero.'));
    }
  }

  const [supplyRes, holdersRes, sigsRes, marketRes, rcRes] = await Promise.allSettled([
    rpc('getTokenSupply', [address]),
    rpc('getTokenLargestAccounts', [address]),
    rpc('getSignaturesForAddress', [address, { limit: 1000 }]),
    fetchMarket(address),
    rugcheck(address),
  ]);

  // holder concentration
  if (supplyRes.status === 'fulfilled' && holdersRes.status === 'fulfilled') {
    const supply = Number(supplyRes.value?.value?.uiAmount || 0);
    const holders = (holdersRes.value?.value || []).map((h) => Number(h.uiAmount || 0));
    if (supply > 0 && holders.length) {
      const top1 = holders[0] / supply;
      const top10 = holders.slice(0, 10).reduce((a, b) => a + b, 0) / supply;
      const note = ' Liquidity pools and exchanges can appear as large holders.';
      if (top1 >= 0.5) {
        findings.push(f('bad', `One account holds ${pct(top1)}`, `A single account controls most of the supply.${note}`, 25));
      } else if (top10 >= 0.8) {
        findings.push(f('warn', `Top 10 accounts hold ${pct(top10)}`, `Supply is highly concentrated.${note}`, 20));
      } else if (top10 >= 0.5) {
        findings.push(f('info', `Top 10 accounts hold ${pct(top10)}`, `Moderately concentrated.${note}`, 8));
      } else {
        findings.push(f('ok', `Top 10 accounts hold ${pct(top10)}`, 'Supply is reasonably spread out.'));
      }
    } else if (supply === 0) {
      findings.push(f('warn', 'Supply is zero', 'No tokens exist yet.', 10));
    }
  } else {
    findings.push(f('info', 'Holder data unavailable', 'The RPC did not return holder data for this token. Try again or use a private RPC.'));
  }

  // age
  let ageSeconds = null;
  if (sigsRes.status === 'fulfilled') {
    const sigs = sigsRes.value || [];
    if (sigs.length >= 1000) {
      findings.push(f('ok', 'Very active token', '1,000+ recent transactions involve this token.'));
    } else if (sigs.length) {
      const oldest = sigs[sigs.length - 1].blockTime;
      if (oldest) {
        ageSeconds = Math.max(0, Date.now() / 1000 - oldest);
        if (ageSeconds < 86400) {
          findings.push(f('warn', `Created ${ageText(ageSeconds)} ago`, 'Brand new tokens are the most common place for scams.', 25));
        } else if (ageSeconds < 7 * 86400) {
          findings.push(f('warn', `Created ${ageText(ageSeconds)} ago`, 'Still very new. Be careful with new tokens.', 12));
        } else {
          findings.push(f('ok', `Around for ${ageText(ageSeconds)}`, 'Not a brand new token.'));
        }
      }
    }
  } else {
    findings.push(f('info', 'Age unavailable', 'Could not read this token\'s history.'));
  }

  const market = marketRes.status === 'fulfilled' ? marketRes.value : null;
  const mk = marketFindings(address, market);
  findings.push(...mk.findings);

  // can it actually be sold? (only when there is a market to test)
  let sell = null;
  if (market && market.pairs > 0) {
    sell = await Promise.race([sellTest(address, info.decimals, market.priceUsd), new Promise((r) => setTimeout(() => r(null), 5500))]);
    if (sell && sell.route) findings.push(f('ok', 'Can be sold on Jupiter', `Jupiter found a route to sell this token for SOL${sell.label ? ' (' + sell.label + ')' : ''}. That does not prove every wallet can sell it.`));
    else if (sell && !sell.route) findings.push(f('warn', 'No sell route on Jupiter', 'Jupiter could not find a way to sell this token for SOL. It may be new, unsupported, or a trap you cannot exit.', 25));
  }

  const rc = rcRes.status === 'fulfilled' ? rcRes.value : null;
  findings.push(...rugcheckFindings(rc));
  const sources = ['On-chain'];
  if (market) sources.push('Market');
  if (sell) sources.push('Sell test');
  if (rc) sources.push('RugCheck');

  const site = market && market.websites && market.websites[0];
  if (site) {
    const lr = checkLink(site);
    const host = (lr.meta && lr.meta.host) || 'website';
    if (lr.verdict.level === 'danger') findings.push(f('bad', `Project website looks like a scam (${host})`, lr.summary, 40));
    else if (lr.verdict.level === 'risky') findings.push(f('warn', `Project website looks suspicious (${host})`, lr.summary, 15));
    else findings.push(f('info', `Project website: ${host}`, lr.verdict.level === 'safe' ? 'An official ecosystem domain.' : 'Not on our official list. Check it yourself.'));
  }

  // top holders table (owners, not token accounts)
  const tables = [];
  let top10Pct = null;
  let holderOwners = [], holderPcts = [];
  if (supplyRes.status === 'fulfilled' && holdersRes.status === 'fulfilled') {
    const total = Number(supplyRes.value?.value?.uiAmount || 0);
    const top = (holdersRes.value?.value || []).slice(0, 10);
    if (total > 0 && top.length) {
      let owners = [];
      try {
        const r = await rpc('getMultipleAccounts', [top.map((h) => h.address), { encoding: 'jsonParsed' }]);
        owners = (r.value || []).map((a) => a?.data?.parsed?.info?.owner);
      } catch { /* fall back to token account addresses */ }
      top10Pct = (top.reduce((n, h) => n + Number(h.uiAmount || 0), 0) / total) * 100;
      holderOwners = owners;
      holderPcts = top.map((h) => (Number(h.uiAmount || 0) / total) * 100);
      tables.push({
        title: 'Top holders',
        note: 'Large holders can be liquidity pools or exchanges, not people.',
        columns: ['#', 'Owner', '% of supply'],
        rows: top.map((h, i) => [String(i + 1), owners[i] || h.address, `${((Number(h.uiAmount || 0) / total) * 100).toFixed(2)}%`]),
      });
    }
  }

  // Intelligence: is this token or its creator on the threat list? Who created it, and do they still hold a bag?
  const sh = (a) => `${a.slice(0, 4)}\u2026${a.slice(-4)}`;
  const wait = (ms) => new Promise((r) => setTimeout(() => r(null), ms));
  let creatorAddr = null, creatorPct = null, mintHit = null;
  if (!known) {
    mintHit = intel.lookupAddress(address);
    if (mintHit) findings.push(intel.finding(mintHit));
    if (sigsRes.status === 'fulfilled') creatorAddr = await Promise.race([findCreator(sigsRes.value).catch(() => null), wait(4000)]);
    if (creatorAddr) {
      const ch = intel.lookupAddress(creatorAddr);
      if (ch) findings.push(intel.finding(ch, 'Creator wallet'));
      const age = await Promise.race([walletAge(creatorAddr).catch(() => null), wait(4000)]);
      if (age && age.ageSeconds !== null && !age.capped && age.ageSeconds < 2 * 86400) {
        findings.push(f('warn', `Creator wallet is only ${ageText(age.ageSeconds)} old`, 'Fresh wallets are a common sign of throwaway scam launches.', 10));
      } else {
        findings.push(f('info', `Creator wallet: ${sh(creatorAddr)}`, 'The wallet that created this token.'));
      }
      if (holderOwners.length) {
        creatorPct = holderOwners.reduce((n, o, i) => (o === creatorAddr ? n + holderPcts[i] : n), 0);
        if (creatorPct >= 30) findings.push(f('warn', `Creator still holds ${Math.round(creatorPct)}% of the supply`, 'A big creator bag can be dumped on buyers at any time.', 20));
        else if (creatorPct >= 10) findings.push(f('warn', `Creator still holds ${Math.round(creatorPct)}% of the supply`, 'A large creator holding can be sold into the market.', 10));
        else findings.push(f('info', 'Creator holds little of the supply', 'The creator wallet is not a large holder. They may have sold or moved tokens, so this is not proof of safety.'));
      }
    }
  }

  if (known) {
    // Issuer-controlled features on recognised tokens are expected. Keep them visible, but do not score them.
    for (const x of findings) {
      if (x.level !== 'ok') { x.level = 'info'; x.points = 0; }
    }
  }

  const score = Math.min(100, findings.reduce((n, x) => n + (x.points || 0), 0));
  let verdict = verdictFor(score);
  let summary;
  if (!known && verdict.level === 'safe') {
    if (mk.healthy) {
      summary = 'The contract has no obvious traps and the token has real trading liquidity. This is a check, not a guarantee, and it cannot predict the price.';
    } else {
      verdict = { level: 'unknown', label: 'Unverified', score };
      summary = 'The contract has no obvious traps, but we could not confirm deep trading liquidity, so we cannot call it safe.';
    }
  }

  const supplyUi = supplyRes.status === 'fulfilled' ? supplyRes.value?.value?.uiAmountString : undefined;
  const label = known ? `Token: ${known}` : market && market.name ? `Token: ${market.name}${market.symbol ? ` (${market.symbol})` : ''}` : 'Token';
  return build('token', address, label, findings, {
    verdict, summary, tables, intel: intel.summary(mintHit),
    meta: {
      creator: creatorAddr ? { address: creatorAddr, pct: creatorPct } : null,
      decimals: info.decimals, supply: supplyUi, program: parsed.program,
      sources, top10Pct, mintAuthority: Boolean(info.mintAuthority), freezeAuthority: Boolean(info.freezeAuthority),
      market: market && market.pairs ? { liquidityUsd: market.liquidityUsd, volume24h: market.volume24h, ageSeconds: market.ageSeconds, pairs: market.pairs, dexes: market.dexes, priceChange24h: market.priceChange24h, priceUsd: market.priceUsd, changes: market.changes, buys: market.buys, sells: market.sells, marketCap: market.marketCap, websites: (market.websites || []).map((u) => { try { return new URL(u).hostname; } catch { return ''; } }).filter(Boolean), socials: (market.socials || []).length } : null,
    },
  });
}

// ---------- wallets and programs ----------

async function checkWallet(address, account) {
  const findings = [];

  const hit = intel.lookupAddress(address);
  if (hit) findings.push(intel.finding(hit));

  if (!account) {
    findings.push(f('info', 'Address has no account yet',
      'Nothing has ever been sent here. If someone told you to send funds here, double check the address.'));
    return build('wallet', address, 'Wallet', findings, {
      verdict: hit ? verdictFor(findings.reduce((n, x) => n + (x.points || 0), 0)) : { level: 'unknown', label: 'Unverified', score: 0 },
      intel: intel.summary(hit),
    });
  }

  if (account.executable) {
    findings.push(f('warn', 'This is a program, not a wallet',
      'Only interact with programs from sources you trust. Verify the program address against the project\'s official docs.', 20));
  }

  const [sigsRes] = await Promise.allSettled([
    rpc('getSignaturesForAddress', [address, { limit: 100 }]),
  ]);

  if (sigsRes.status === 'fulfilled') {
    const sigs = sigsRes.value || [];
    if (sigs.length >= 100) {
      findings.push(f('ok', 'Established activity', '100+ recent transactions.'));
    } else if (sigs.length === 0) {
      findings.push(f('warn', 'No transaction history', 'This account has no recorded transactions.', 10));
    } else {
      const oldest = sigs[sigs.length - 1].blockTime;
      if (oldest) {
        const age = Math.max(0, Date.now() / 1000 - oldest);
        if (age < 86400) {
          findings.push(f('warn', `First activity ${ageText(age)} ago`, 'Brand new wallets are often used for scams.', 20));
        } else if (age < 7 * 86400) {
          findings.push(f('warn', `First activity ${ageText(age)} ago`, 'A fairly new wallet.', 10));
        } else {
          findings.push(f('ok', `Active for ${ageText(age)}`, `${sigs.length} transactions on record.`));
        }
      }
    }
  } else {
    findings.push(f('info', 'History unavailable', 'Could not read this wallet\'s history.'));
  }

  let tables = [];
  if (!account.executable) {
    const pr = portfolioResult(await portfolio(address).catch(() => null));
    findings.push(...pr.findings);
    tables = pr.tables;
  }

  const sol = (account.lamports || 0) / 1e9;
  findings.push(f('info', `Balance: ${sol.toFixed(4)} SOL`, 'Current SOL balance of this address.'));

  return build(account.executable ? 'program' : 'wallet', address, account.executable ? 'Program' : 'Wallet', findings, {
    tables, intel: intel.summary(hit), meta: { sol },
  });
}

// ---------- links ----------

function levenshtein(a, b) {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
  }
  return dp[a.length][b.length];
}

const matchesDomain = (host, domain) => host === domain || host.endsWith(`.${domain}`);

function checkLink(raw) {
  const findings = [];
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return build('link', raw, 'Link', [f('info', 'Not a valid link', 'Paste a full link, token address, or wallet address.')], {
      verdict: { level: 'unknown', label: 'Unverified', score: 0 },
    });
  }

  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const labels = host.split('.');
  const registrable = labels.slice(-2).join('.');
  const mainLabel = labels.length >= 2 ? labels[labels.length - 2] : host;
  const tld = labels[labels.length - 1];

  const domainHit = intel.lookupDomain(host);
  if (domainHit) findings.push(intel.finding(domainHit));

  const officialHit = OFFICIAL_DOMAINS.find((d) => matchesDomain(host, d));
  if (officialHit) {
    findings.push(f('ok', `Official domain: ${officialHit}`, 'Matches a known, official Solana ecosystem site.'));
  }

  if (!['https:', 'http:'].includes(url.protocol)) {
    findings.push(f('warn', `Unusual link type (${url.protocol})`, 'Only open web links you trust.', 20));
  } else if (url.protocol === 'http:') {
    findings.push(f('warn', 'Not using HTTPS', 'The connection is not encrypted. Real wallet and DeFi sites use HTTPS.', 15));
  }

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    findings.push(f('bad', 'Link points to an IP address', 'Real projects use proper domain names.', 30));
  }
  if (host.includes('xn--')) {
    findings.push(f('bad', 'Disguised characters in the domain', 'Punycode can make a fake site look like a real one.', 40));
  }
  if (url.username || url.password || raw.includes('@')) {
    findings.push(f('bad', 'Link hides its real destination', 'The "@" trick makes a link look like it goes somewhere else.', 30));
  }

  if (!officialHit) {
    // official domain used as a subdomain of something else, e.g. phantom.app.evil.com
    const decoy = OFFICIAL_DOMAINS.find((d) => host.includes(`${d}.`) || host.includes(`${d}-`));
    if (decoy) {
      findings.push(f('bad', `Pretends to be ${decoy}`, 'The real site name appears inside a different domain.', 50));
    } else {
      let flagged = false;
      for (const [brand, real] of BRANDS) {
        if (mainLabel !== brand && mainLabel.length >= 4 && brand.length >= 4 && levenshtein(mainLabel, brand) <= 2) {
          findings.push(f('bad', `Looks like a copy of ${real}`, `"${mainLabel}" is almost the same as "${brand}".`, 55));
          flagged = true;
          break;
        }
      }
      if (!flagged) {
        const brand = BRANDS.find(([b]) => b.length >= 5 && host.includes(b));
        if (brand) {
          findings.push(f('warn', `Uses the name "${brand[0]}" but is not ${brand[1]}`,
            'Check that this is the site you meant. Scam sites often borrow real names.', 45));
        }
      }
    }

    const words = BAD_WORDS.filter((w) => host.includes(w) || url.pathname.toLowerCase().includes(w));
    if (words.length) {
      findings.push(f('warn', 'Scam-style wording', `Contains: ${words.slice(0, 4).join(', ')}. Fake claim and airdrop pages use these words a lot.`, Math.min(30, words.length * 15)));
    }
    if (RISKY_TLDS.includes(tld)) {
      findings.push(f('warn', `Risky domain ending (.${tld})`, 'This ending is cheap and heavily used by throwaway scam sites.', 15));
    }
    if ((host.match(/-/g) || []).length >= 3) {
      findings.push(f('warn', 'Many hyphens in the domain', 'Long hyphenated names are common on fake sites.', 10));
    }
    if (labels.length >= 5) {
      findings.push(f('warn', 'Very long subdomain chain', 'Extra subdomains can hide the real domain.', 10));
    }
  }

  const bad = findings.some((x) => x.level === 'bad');
  const flags = findings.filter((x) => x.points > 0).length;

  if (!officialHit && !bad && flags === 0) {
    findings.push(f('info', `Not on our official list (${registrable})`,
      'We found no red flags, but we cannot confirm this site is safe. Check the address yourself.'));
    return build('link', raw, `Link: ${host}`, findings, {
      verdict: { level: 'unknown', label: 'Unverified', score: 0 },
      summary: 'No red flags found, but this site is not one we can confirm. Check it yourself before you connect a wallet.',
      meta: { host },
    });
  }

  return build('link', raw, `Link: ${host}`, findings, { meta: { host }, intel: intel.summary(domainHit) });
}

// ---------- entry point ----------

async function check(input) {
  const q = String(input || '').trim();
  if (!q) throw Object.assign(new Error('Paste a token address, wallet address, or link.'), { status: 400 });
  if (q.length > 500) throw Object.assign(new Error('Input is too long.'), { status: 400 });

  if (!BASE58.test(q)) return checkLink(q);

  const res = await rpc('getAccountInfo', [q, { encoding: 'jsonParsed' }]);
  const account = res?.value || null;

  if (!account) return checkWallet(q, null);

  const parsed = account.data && typeof account.data === 'object' ? account.data : null;
  if (TOKEN_PROGRAMS.has(account.owner) && parsed?.parsed?.type === 'mint') {
    return checkToken(q, { info: parsed.parsed.info, program: parsed.program });
  }
  if (TOKEN_PROGRAMS.has(account.owner)) {
    return build('unknown', q, 'Token account', [
      f('info', 'This is a token account', 'It holds a balance for someone. Paste the token mint address or the wallet owner instead.'),
    ], { verdict: { level: 'unknown', label: 'Unverified', score: 0 } });
  }
  if (account.owner === SYSTEM_PROGRAM || account.executable) return checkWallet(q, account);

  return build('unknown', q, 'Other account', [
    f('info', 'Not a wallet or token', `This account belongs to another program (${account.owner}). PlexShield cannot score it yet.`),
  ], { verdict: { level: 'unknown', label: 'Unverified', score: 0 } });
}

module.exports = { check, checkLink, levenshtein, verdictFor, summaryFor, build, f };

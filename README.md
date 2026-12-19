# PlexShield

**Check before you sign.** A free, open-source safety checker for Solana tokens, wallets and links.
Built by [AfriPlex Blockchain Lab](https://afriplexlab.xyz).

Paste a token address, wallet address or link and get **Safe**, **Risky**, **Danger** or **Unverified**, with plain-language reasons.

## What it checks (v0.1)

| Input | Checks |
|---|---|
| Token | mint authority, freeze authority, Token-2022 risks (permanent delegate, transfer hook, transfer fee, frozen default), holder concentration, token age |
| Wallet / program | age, activity, balance, program-vs-wallet, blocklist |
| Link | official-domain list, lookalike and decoy domains, punycode, scam wording, risky endings, HTTP, IP links, blocklist |

PlexShield gives **risk signals, not guarantees**. Unknown sites show as *Unverified*, never *Safe*.

## Run on Termux

```bash
pkg update && pkg install -y nodejs git unzip
unzip plexshield.zip && cd plexshield
npm test          # offline tests
npm start         # open http://127.0.0.1:3000 in your phone browser
```

No `npm install` needed. There are zero dependencies.

Optional: the free public Solana RPC is rate limited. For real traffic, get a free key from Helius and run:

```bash
SOLANA_RPC_URL="https://mainnet.helius-rpc.com/?api-key=YOUR_KEY" npm start
```

## API

```
GET /api/check?q=<token | wallet | link>
```

Returns JSON: `verdict`, `summary`, `findings[]`, `type`, `meta`.

## Push to GitHub (from Termux)

```bash
pkg install -y gh
gh auth login                 # choose GitHub.com > HTTPS > login with browser/token
git config --global user.name "Your Name"
git config --global user.email "you@example.com"
sh scripts/push.sh plexshield # creates the repo (public) and pushes
```

## Deploy (free) on Vercel

1. Go to vercel.com, sign in with GitHub, tap **Add New > Project**, and import `plexshield`.
2. Leave all settings as they are. Add `SOLANA_RPC_URL` under Environment Variables if you have one.
3. Tap **Deploy**. Every `git push` redeploys automatically.
4. Add your domain (for example `shield.afriplexlab.xyz`) under Project > Settings > Domains.

## What is new in v0.10.1: AI-search and professional SEO

- 11 guides, a glossary, a methodology page, an About page and a changelog, all with structured data.
- `llms.txt`, `llms-full.txt`, AI-crawler-friendly `robots.txt`, Dataset schema for the threat list, security headers, IndexNow.

## What is new in v0.10: search visibility

- SEO foundation: titles, descriptions, canonical URLs, social cards, structured data, sitemap and robots.txt.
- Six plain-language guides under `/guides` aimed at what people search for, each linking to the checker.
- Visible FAQ on the home page. See `SEO.md` for the checklist (Search Console, backlinks).

## What is new in v0.9: PlexShield Intelligence

PlexShield is now three layers: **Scan** (this app and API), **Guard** (the browser extension) and **Intelligence** (new).

- **Threat list** (`data/threats.json`): verified and reported scam wallets, tokens and domains. It feeds token, wallet, link and transaction checks. A verified entry is a hard stop; a reported one is a warning.
- **In-app reporting** with evidence links. Reports become public GitHub issues labelled `pending-review`. Set `GITHUB_TOKEN` (fine-grained token, Issues: write on this repo only) in Vercel to create issues automatically. Without it the app opens a prefilled GitHub page.
- **Curation tool:** `node scripts/add-threat.js wallet <address> drainer --evidence <link> --note "what happened"`. Verified entries require evidence.
- **Creator checks for tokens:** who created it, how old that wallet is, and how much of the supply the creator still holds.
- **Intelligence page** (`/intel.html`), a public lookup, and the free feed API: `GET /api/intel?feed=1`.
- `INTEL_POLICY.md`: evidence rules, review, disputes.

## What is new in v0.8: real app + more accurate + more reliable

- **App-style interface:** bottom tab bar (Check, Watchlist, More), tools for comparing tokens and checking transactions, share-to-check from other apps, home-screen shortcuts. See `MOBILE_APP.md` to package it as an Android app.
- **Sell test:** asks Jupiter whether the token can actually be sold for SOL. No route is a strong warning.
- **Second opinion from RugCheck** with attribution, and a "Based on" line that shows which sources a verdict used.
- **Reliability:** RPC fallbacks (`SOLANA_RPC_FALLBACKS`), caching, shared requests, a circuit breaker for failing sources, and stale-if-error: if live data is slow, you get a recent saved result with a notice instead of an error.
- **`/api/status`** and a Data sources panel in the app.

## What is new in v0.7: design refresh

- Sticky navigation, cleaner hero with a faded grid, a command-bar style search box and trust line.
- Icons throughout (actions, findings, theme), scrollable action row on phones.
- Step-by-step scan progress instead of a spinner.
- Desktop layout: the verdict sits in a side panel next to the details.
- Refined light and dark palettes, softer shadows, tabular numbers for data.

## What is new in v0.6: analyst tools

- **Top holders table** with owner wallets and % of supply.
- **Risk by area** for tokens: Contract, Holders, History and Market show clear, caution, high risk or unclear.
- **More market data:** price changes, buy and sell counts, liquidity against market cap, and whether the project lists a website or socials. The listed website is also scanned for lookalike scam domains.
- **Wallet portfolio scan:** what a wallet holds, estimated value, thin or unpriced holdings (common spam airdrops).
- **Compare 2 to 4 tokens** side by side: paste the addresses separated by spaces.
- **Watchlist** saved on your phone, with a Refresh all button that shows when a verdict changed.
- **Export:** copy a plain-text report, download JSON, or export the watchlist as CSV.
- **API docs page** at `/docs`.

## What is new in v0.5

- **Market data for tokens** (DexScreener, no key needed): liquidity, 24h volume, pool age, price swings. Thin liquidity and missing trading pools are flagged.
- **Pump.fun detection.** Pump.fun style launches get a high-risk flag, because a clean contract does not make a token a good one.
- **Honest verdicts.** A token is only called Safe when the contract is clean AND there is deep liquidity. Otherwise it shows Unverified.
- **Token name and symbol** in the result, plus liquidity, volume and pool-age tiles.
- **Plain-language scope note** on every result that says what the check does not cover.
- **Report button** that opens a pre-filled scam report on GitHub.

## What is new in v0.4

- **Token balance simulation.** Transaction checks now show what tokens you would send and receive (for example "You send 100 USDC", "You receive 0.5 SOL"), warn when a whole balance empties, and warn when you give tokens and get nothing back.
- **PlexShield Guard browser extension** (see `extension/`). Reviews each transaction before your wallet asks you to sign.

## What is new in v0.3: transaction check

Paste a serialized transaction (base64) before you sign. PlexShield decodes it locally and flags:

- Unlimited token spending permissions (the classic wallet drainer)
- Handing your token account or wallet to another address (SetAuthority, Assign)
- Programs it does not recognise
- Hidden accounts (address lookup tables)
- Simulation on Solana: errors, and transactions that take almost all of your SOL

```
POST /api/tx
{"tx": "<base64 transaction>"}
```


## What is new in v0.2

- New mobile-first interface: risk score ring, red flags first, expandable reasons
- Scan animation, recent checks, share result, open in Solscan
- Light and dark theme toggle
- Installable app (PWA) with offline shell

## Roadmap

- [x] Transaction check before signing (v0.3)
- [x] Simulate token balance changes (v0.4)
- [x] Browser extension (v0.4)
- [ ] Wallet Standard support in the extension
- [ ] Mobile: Mobile Wallet Adapter check for Solana Seeker
- [ ] Mobile Wallet Adapter integration for Solana Seeker / dApp Store
- [ ] Community-verified blocklist (`data/blocklist.json`) with pull requests
- [ ] Token metadata and liquidity checks
- [ ] Public API keys and usage dashboard

## Contribute

Add verified scam wallets or domains to `data/blocklist.json` and open a pull request. Only submit entries you can prove.

## License

MIT

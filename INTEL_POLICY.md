# PlexShield Intelligence policy

PlexShield Intelligence is an open list of scam wallets, tokens and websites that feeds every PlexShield check.
Labelling someone a scammer affects real people, so entries follow strict rules.

## Statuses
- **Reported:** submitted by the community. Shown as a warning, "not verified yet".
- **Verified:** a reviewer confirmed the evidence. Shown as a hard stop.

## What counts as evidence
A transaction link, a screenshot link, an official announcement, a site that copies a real one, or an on-chain pattern that anyone can check.
"Someone told me" is not enough. Verified entries always list at least one evidence link.

## Review
Reports arrive as public GitHub issues labelled `pending-review`. A maintainer checks the evidence and, if it holds up,
adds the entry with `node scripts/add-threat.js`. Every change is a commit, so the history is public and auditable.

## Disputes
Anyone can dispute a label with the "Dispute a label" issue template and supporting evidence.
Labels are corrected or removed when the evidence supports it. Mistakes are fixed publicly.

## What we never publish
Seed phrases, private keys, personal data, or claims about a person's identity. We label addresses, tokens and sites by what they did, not who is behind them.

## No guarantees
A missing entry does not mean something is safe. PlexShield is a risk signal, not legal or financial advice.

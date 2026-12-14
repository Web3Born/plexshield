'use strict';
// Who created this token, and how does that wallet look? Uses on-chain data only.

const { rpc } = require('./rpc');

// `sigs` = recent signatures for the mint, newest first. Only young tokens (under 1000 signatures) expose their creation.
async function findCreator(sigs) {
  if (!Array.isArray(sigs) || !sigs.length || sigs.length >= 1000) return null;
  const first = sigs[sigs.length - 1];
  if (!first || !first.signature) return null;
  const tx = await rpc('getTransaction', [first.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 0 }]);
  const k = tx && tx.transaction && tx.transaction.message && tx.transaction.message.accountKeys;
  const payer = k && k[0] && (k[0].pubkey || k[0]);
  return typeof payer === 'string' ? payer : null;
}

async function walletAge(address) {
  const sigs = await rpc('getSignaturesForAddress', [address, { limit: 100 }]);
  if (!Array.isArray(sigs) || !sigs.length) return { capped: false, ageSeconds: null };
  const oldest = sigs[sigs.length - 1].blockTime;
  return { capped: sigs.length >= 100, ageSeconds: oldest ? Math.max(0, Date.now() / 1000 - oldest) : null };
}

module.exports = { findCreator, walletAge };

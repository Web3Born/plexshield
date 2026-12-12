'use strict';
// Builds serialized Solana transactions for tests and for the in-app demo.
const { b58dec } = require('../lib/tx');

const TOKEN = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const SYSTEM = '11111111111111111111111111111111';
const key = (n) => Buffer.alloc(32, n);

function build({ keys, numReq = 1, ro1 = 0, ro2 = 0, ix }) {
  const parts = [Buffer.from([1]), Buffer.alloc(64)]; // one empty signature slot
  parts.push(Buffer.from([numReq, ro1, ro2]), Buffer.from([keys.length]), ...keys, Buffer.alloc(32, 9), Buffer.from([ix.length]));
  for (const i of ix) {
    parts.push(Buffer.from([i.program, i.accounts.length, ...i.accounts, i.data.length]), i.data);
  }
  return Buffer.concat(parts);
}
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; };
const prog = (addr) => Buffer.from(b58dec(addr));

module.exports = {
  key, prog, u64, build, TOKEN, SYSTEM,
  unlimitedApprove: () => build({
    keys: [key(1), key(2), key(3), prog(TOKEN)], numReq: 1, ro2: 2,
    ix: [{ program: 3, accounts: [1, 2, 0], data: Buffer.concat([Buffer.from([4]), u64('18446744073709551615')]) }],
  }),
  solTransfer: () => build({
    keys: [key(1), key(4), prog(SYSTEM)], numReq: 1, ro2: 1,
    ix: [{ program: 2, accounts: [0, 1], data: Buffer.concat([Buffer.from([2, 0, 0, 0]), u64(500000000)]) }],
  }),
  giveAwayOwner: () => build({
    keys: [key(1), key(2), key(3), prog(TOKEN)], numReq: 1, ro2: 2,
    ix: [{ program: 3, accounts: [1, 0], data: Buffer.concat([Buffer.from([6, 2, 1]), key(3)]) }],
  }),
  unknownProgram: () => build({
    keys: [key(1), key(5), key(6)], numReq: 1, ro2: 1,
    ix: [{ program: 2, accounts: [0, 1], data: Buffer.from([1, 2, 3]) }],
  }),
};

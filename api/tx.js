'use strict';
// Vercel serverless function: POST /api/tx  with  {"tx": "<base64 serialized transaction>"}
const { handleTx } = require('../lib/handler');
module.exports = (req, res) => handleTx(req, res);

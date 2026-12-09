'use strict';
// Vercel serverless function: GET /api/check?q=<token|wallet|link>
const { handleCheck } = require('../lib/handler');
module.exports = (req, res) => handleCheck(req, res);

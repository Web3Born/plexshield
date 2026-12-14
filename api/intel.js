'use strict';
// Vercel serverless function: GET /api/intel  (stats, lookup with ?q=, or ?feed=1)
const { handleIntel } = require('../lib/handler');
module.exports = (req, res) => handleIntel(req, res);

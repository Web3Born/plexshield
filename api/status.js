'use strict';
// Vercel serverless function: GET /api/status  (health of the data sources PlexShield depends on)
const { handleStatus } = require('../lib/handler');
module.exports = (req, res) => handleStatus(req, res);

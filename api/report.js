'use strict';
// Vercel serverless function: POST /api/report
const { handleReport } = require('../lib/handler');
module.exports = (req, res) => handleReport(req, res);

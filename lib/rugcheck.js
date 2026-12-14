'use strict';
// Optional second opinion from RugCheck's public API. Any failure or unexpected format is ignored.

const { getJson } = require('./http');
const clean = (s, n = 80) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, n);

async function rugcheck(mint) {
  try {
    const j = await getJson(`https://api.rugcheck.xyz/v1/tokens/${mint}/report/summary`, { ttl: 120000, timeout: 6000 });
    if (!j || typeof j !== 'object' || !Array.isArray(j.risks)) return null;
    const risks = j.risks.filter((r) => r && typeof r.name === 'string')
      .map((r) => ({ name: clean(r.name), level: String(r.level || '').toLowerCase(), description: clean(r.description, 160) }));
    const lp = Number(j.lpLockedPct);
    return { risks, lpLockedPct: Number.isFinite(lp) ? lp : null };
  } catch {
    return null;
  }
}

function rugcheckFindings(rc) {
  const f = (level, title, detail, points = 0) => ({ level, title, detail, points });
  if (!rc) return [];
  const out = [];
  const danger = rc.risks.filter((r) => r.level === 'danger').slice(0, 2);
  danger.forEach((r) => out.push(f('warn', `RugCheck flags: ${r.name}`, r.description || 'Flagged as a danger by RugCheck.', 12)));
  const warns = rc.risks.filter((r) => r.level === 'warn');
  if (warns.length) out.push(f('info', `RugCheck lists ${warns.length} warning${warns.length > 1 ? 's' : ''}`, warns.slice(0, 4).map((r) => r.name).join(', ') + '.'));
  if (!danger.length && !warns.length) out.push(f('ok', 'RugCheck found no major risks', 'A second opinion from rugcheck.xyz agrees.'));
  if (rc.lpLockedPct !== null) out.push(f('info', `Liquidity locked or burned: ${Math.round(rc.lpLockedPct)}%`, 'According to RugCheck. Locked liquidity is harder to pull out.'));
  return out;
}

module.exports = { rugcheck, rugcheckFindings };

// Balance bot: plays one scale at a fixed step (no wall-clock), rules on or off (?norules), and reports time to
// the apex, time to eat it, the fight's length, hits taken and lives lost (practice restarts the scale: `resets`).
// Avoids hunters (and spores and stinging trails), eats, aims perfectly at the nearest target or open weak point, dashes from close hunters, so it
// is a lower bound on how hard a scale is for a person.
//   node test/bot.cjs <tiers: 0-13 | 0,4,14> [rules|norules] [runs] [cap s] [base url]   ACTS=0: ?noacts, every hunter just chases; THUMB=1: ONE THUMB (no aim stick, fires straight ahead)
// Playwright from PLAYWRIGHT or C:/Users/ROBOT/Desktop/CULTURE/node_modules/playwright.
const { chromium } = require(process.env.PLAYWRIGHT || 'C:/Users/ROBOT/Desktop/CULTURE/node_modules/playwright');
const [,, TIERS = '0-13', MODE = 'rules', RUNS = '3', CAP = '300', BASE = 'http://localhost:5173'] = process.argv;
const list = TIERS.includes('-') ? (([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i))(TIERS.split('-').map(Number)) : TIERS.split(',').map(Number);
const HOOK = `;window.__H = { get P(){return P}, get foods(){return foods}, get enemies(){return enemies}, get pieces(){return pieces}, get hazards(){return hazards},
 get boss(){return boss}, get bBullets(){return bBullets}, get state(){return state}, get tier(){return tier}, get chunks(){return chunks}, get clearT(){return clearT},
 ms, as, get JR(){return JR}, update, isNeeded, get locked(){ return typeof locked === 'function' && locked(); }, get bossDead(){return bossDead}, dash(){ wantDash = true; }, wpPos: p => wpPos(p), wpOpen: (p, x, y) => wpOpen(p, x, y), get lives(){return lives}, get acts(){return ACTS.S} };`;
const BOT = `(() => {
 const H = window.__H, hp = Math.hypot; window.__scalar.slowmo(0);
 const S = window.__S = { t: 0, apexAt: null, eatenAt: null, hits: 0, resets: 0, tier: H.tier, done: false };
 function bot() {
  const P = H.P; let ax = 0, ay = 0, threat = null, td = 1e9;
  for (const e of H.enemies) { const d = hp(e.x - P.x, e.y - P.y) || 1; if (e.r > P.r * 1.05) { if (d - e.r < td) { td = d - e.r; threat = e; } if (d < 520 + e.r) { const w = 3.5 * (1 - (d - e.r) / 520); ax -= (e.x - P.x) / d * Math.max(0, w) * 2.2; ay -= (e.y - P.y) / d * Math.max(0, w) * 2.2; } } else if (P.r > e.r * 1.08) { ax += (e.x - P.x) / d * 1.6 * 300 / (d + 100); ay += (e.y - P.y) / d * 1.6 * 300 / (d + 100); } }
  let bf = null, bd = 1e9; for (const f of H.foods) { const d = hp(f.x - P.x, f.y - P.y); if (d < bd) { bd = d; bf = f; } }
  if (bf) { ax += (bf.x - P.x) / bd * .9; ay += (bf.y - P.y) / bd * .9; }
  if (!(H.boss && H.boss.prey)) for (const c of H.chunks) { const d = hp(c.x - P.x, c.y - P.y) || 1; ax += (c.x - P.x) / d * 3; ay += (c.y - P.y) / d * 3; }   // once the apex is prey, leave the chunks: three at 3 each out-pulled the apex at 6 and the bot hung at the balance point between them (PLANET, 2026-12-03)
  for (const p of H.pieces) if (H.isNeeded(p.type)) { const d = hp(p.x - P.x, p.y - P.y); if (d < 700) { ax += (p.x - P.x) / d * 1.2 * 300 / (d + 150); ay += (p.y - P.y) / d * 1.2 * 300 / (d + 150); } }
  if (H.locked) { let bp = null, pd = 1e9; for (const p of H.pieces) if (H.isNeeded(p.type)) { const d = hp(p.x - P.x, p.y - P.y); if (d < pd) { pd = d; bp = p; } } if (bp) { ax += (bp.x - P.x) / pd * 2.5; ay += (bp.y - P.y) / pd * 2.5; } }   // at a lock (game.js KEYS): go for the recipe
  for (const h of H.hazards) { if (h.x1 !== undefined) continue; const d = hp(h.x - P.x, h.y - P.y); if ((h.kind === 'drain' || h.kind === 'pull' || h.kind === 'rock') && d < (h.r || 40) + 120) { ax -= (h.x - P.x) / d * 1.5; ay -= (h.y - P.y) / d * 1.5; } }
  for (const h of H.hazards) { if (h.kind !== 'zap') continue; const dx = h.x2 - h.x1, dy = h.y2 - h.y1, L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((P.x - h.x1) * dx + (P.y - h.y1) * dy) / L2)), d = hp(P.x - h.x1 - dx * t, P.y - h.y1 - dy * t) || 1;
    if (d < P.r + 110) { const w = 2.4 * (1 - (d - P.r * .55) / 110); ax += (P.x - h.x1 - dx * t) / d * Math.max(0, w); ay += (P.y - h.y1 - dy * t) / d * Math.max(0, w); } }   // zap lines (QUARK flux tubes, VORTEX lightning): a player sees them and steers clear (added 2026-12-04; before, the bot ran into them)
  for (const q of H.acts.spores) { const dq = hp(q.x - P.x, q.y - P.y); if (dq < 170) { ax -= (q.x - P.x) / dq * 2.2; ay -= (q.y - P.y) / dq * 2.2; } }   // spitters' spores (src/acts.js)
  for (const n of H.acts.trail) { if (n.own.r <= P.r * 1.05) continue; const dn = hp(n.x - P.x, n.y - P.y) || 1; if (dn < n.r + P.r + 70) { ax -= (n.x - P.x) / dn * 1.6; ay -= (n.y - P.y) / dn * 1.6; } }   // stinging trails
  const B = H.boss; let aim = null;
  if (B) { const d = hp(B.x - P.x, B.y - P.y);
    if (B.prey) { ax += (B.x - P.x) / d * 6; ay += (B.y - P.y) / d * 6; }
    else { const want = B.r * 2.3, k = (d - want) / want; ax += (B.x - P.x) / d * k * 3; ay += (B.y - P.y) / d * k * 3; ax += -(B.y - P.y) / d * .8; ay += (B.x - P.x) / d * .8;
      for (const q of H.bBullets) { const dq = hp(q.x - P.x, q.y - P.y); if (dq < 160) { ax -= (q.x - P.x) / dq * 2; ay -= (q.y - P.y) / dq * 2; } }
      let wd = 1e9; for (const p of B.pts) { if (p.hp <= 0 || !H.wpOpen(p, P.x, P.y)) continue; const [px, py] = H.wpPos(p), dd = hp(px - P.x, py - P.y); if (dd < wd) { wd = dd; aim = [px, py]; } }
      if (!aim) aim = [B.x, B.y]; } }
  if (${process.env.THUMB === '1'} && B && !B.prey && aim) {   // THUMB=1: ONE THUMB fires only straight ahead, so in a fight it points at what it wants to shoot while that is safe
    const d = hp(aim[0] - P.x, aim[1] - P.y) || 1, db = hp(B.x - P.x, B.y - P.y), near = H.bBullets.some(q => hp(q.x - P.x, q.y - P.y) < 160);
    if (!near && db > B.r + P.r * 2.2 && td > 120) { ax = (aim[0] - P.x) / d; ay = (aim[1] - P.y) / d; } }
  if (!aim) { let ed = 650; for (const e of H.enemies) { const d = hp(e.x - P.x, e.y - P.y) - e.r; if (d < ed) { ed = d; aim = [e.x + e.vx * .15, e.y + e.vy * .15]; } } }
  const pr = hp(P.x, P.y); if (pr > 900) { ax -= P.x / pr * (pr - 900) / 100; ay -= P.y / pr * (pr - 900) / 100; }
  for (const h of H.hazards) { if (h.kind !== 'wall') continue; const dx = h.x2 - h.x1, dy = h.y2 - h.y1, L2 = dx * dx + dy * dy, t = Math.max(0, Math.min(1, ((P.x - h.x1) * dx + (P.y - h.y1) * dy) / L2)), qx = h.x1 + dx * t, qy = h.y1 + dy * t, d = hp(P.x - qx, P.y - qy) || 1;
    if (d < P.r + 90) { const nx = (P.x - qx) / d, ny = (P.y - qy) / d, dot = ax * nx + ay * ny; if (dot < 0) { ax -= dot * nx; ay -= dot * ny; const tx = -ny, ty = nx, s = (ax * tx + ay * ty) >= 0 ? 1 : -1; ax += tx * s * Math.abs(dot) * .8; ay += ty * s * Math.abs(dot) * .8; } } }
  const m = hp(ax, ay), JR = H.JR; H.ms.id = 991; if (m > .01) { H.ms.dx = ax / m * JR; H.ms.dy = ay / m * JR; } else { H.ms.dx = H.ms.dy = 0; }
  if (aim && ${process.env.THUMB !== '1'}) { const a = Math.atan2(aim[1] - P.y, aim[0] - P.x); H.as.id = 992; H.as.dx = Math.cos(a) * JR; H.as.dy = Math.sin(a) * JR; } else { H.as.id = null; H.as.dx = H.as.dy = 0; }
  if (threat && td < 90 && P.dash <= 0) H.dash();
 }
 function step() {
  for (let i = 0; i < 40 && !S.done; i++) {
   if (H.state !== 'play' || H.tier !== S.tier || H.clearT > 0) { S.done = true; S.eatenAt = S.eatenAt ?? +S.t.toFixed(1); return; }
   if (H.boss && S.apexAt === null) S.apexAt = +S.t.toFixed(1);
   if (H.bossDead > 0 && S.eatenAt === null) S.eatenAt = +S.t.toFixed(1);
   const inv0 = H.P.inv, P0 = H.P;
   bot(); H.update(1 / 60); S.t += 1 / 60;
   if (H.P !== P0) { if (H.tier === S.tier) S.resets++; } else if (H.P.inv > inv0 + .5) S.hits++;
   if (S.t > ${+CAP}) { S.done = true; return; }
  }
 }
 S.iv = setInterval(step, 4);
})();`;
(async () => {
  const b = await chromium.launch({ args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 } });
  await ctx.addInitScript(THUMB => { localStorage.setItem('scalar_settings', JSON.stringify({ music: false, sfx: false, thumb: THUMB, thumbV: 2 })); localStorage.setItem('scalar_tut', '{"EAT":1,"AVOID":1,"COLLECT":1}'); }, process.env.THUMB === '1');
  await ctx.route(/\/src\/game\.js(\?.*)?$/, async r => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()) + '\n' + HOOK }); });
  const out = [];
  for (const t of list) for (let n = 0; n < +RUNS; n++) {
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(`${BASE}/?tier=${t}${MODE === 'norules' ? '&norules' : ''}${process.env.ACTS === '0' ? '&noacts' : ''}`); await p.waitForFunction(() => window.__H && window.__H.state === 'play');
    await p.evaluate(BOT);
    await p.waitForFunction(() => window.__S.done, null, { timeout: 600000, polling: 500 });
    const S = await p.evaluate(() => window.__S);
    const r = { tier: t, mode: MODE, apexAt: S.apexAt, end: S.eatenAt, fight: S.apexAt != null && S.eatenAt != null ? +(S.eatenAt - S.apexAt).toFixed(1) : null, hits: S.hits, resets: S.resets, t: +S.t.toFixed(0), errs: errs.length };
    out.push(r); console.log(JSON.stringify(r));
    await p.close();
  }
  await b.close();
})();

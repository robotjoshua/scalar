// Performance audit on the canvas 2D fallback (what Bob's iPhone runs): real scenes at iPhone size (844×390, device
// pixel ratio 3; the game draws at 2), CPU raster (closer to a phone than swiftshader), no frame-rate cap, adaptive
// resolution pinned at full, the balance bot (test/bot.cjs) playing in real time. Per scene: frame interval (mean, p95;
// includes the browser's raster and compositing), the game's update and render JS, the top functions by self time from
// a sampling profile, and the canvas calls charged to the game function that made them.
//   node test/perf.cjs [base url] [scenes: play3,fight8,play20,fight20,fight13,play0] [seconds per scene, default 10]
//   TOP=n: functions listed (default 14) · DPR=n (default 3) · JSON=file: write the numbers
//   PROBE=1: each drawing block's own cost with its raster (a 1-pixel read before and after makes the canvas draw what
//     is queued), and drawWorld cut into sections (MARKS, put in by rewriting game.js as it is served); slower overall
//   ABL=bg,glow,vig,hud,ws67: turn a layer off (ws67: world at 67% resolution), for ablations
// Playwright from PLAYWRIGHT or C:/Users/ROBOT/Desktop/CULTURE/node_modules/playwright.
const { chromium } = require(process.env.PLAYWRIGHT || 'C:/Users/ROBOT/Desktop/CULTURE/node_modules/playwright');
const fs = require('fs'), path = require('path');
const [,, BASE = 'http://localhost:5173', LIST = 'play3,fight8,play20,fight20,fight13', SECS = '10'] = process.argv;
const TOP = +(process.env.TOP || 14), DPR = +(process.env.DPR || 3);
// the bot's steering, lifted from test/bot.cjs so the two stay the same
const botSrc = fs.readFileSync(path.join(__dirname, 'bot.cjs'), 'utf8');
const BOTFN = botSrc.slice(botSrc.indexOf(' function bot() {'), botSrc.indexOf(' function step() {'));
const HOOK = `;window.__H = { get P(){return P}, get foods(){return foods}, get enemies(){return enemies}, get pieces(){return pieces}, get hazards(){return hazards},
 get boss(){return boss}, get bBullets(){return bBullets}, get state(){return state}, get tier(){return tier}, get chunks(){return chunks}, get clearT(){return clearT},
 ms, as, get JR(){return JR}, update, isNeeded, get bossDead(){return bossDead}, dash(){ wantDash = true; }, wpPos: p => wpPos(p), wpOpen: (p, x, y) => wpOpen(p, x, y), get lives(){return lives}, get acts(){return ACTS.S} };
adaptRes = () => {};   // (pinned: the audit measures full resolution)
{ const ab = (new URLSearchParams(location.search).get('abl') || '').split(',');   // ablation: ABL (see the top)
  if (ab.includes('bg')) drawBackground = () => {};
  if (ab.includes('glow')) SET.glow = false;
  if (ab.includes('vig')) { const _e = gfx.end; gfx.end = o => _e(Object.assign({}, o, { vig: false })); }
  if (ab.includes('hud')) renderHUD = () => {};
  const wsA = ab.find(a => a.startsWith('ws')); if (wsA) setTimeout(() => gfx.setWorldScale(+wsA.slice(2) / 100), 50);
 }
// PROBE=1: each drawing block's own cost, raster included (a 1-pixel read makes a canvas draw what is queued)
if (/[?&]probe/.test(location.search)) {
  const fl = () => { gfx.V.canvas.getContext('2d').getImageData(0, 0, 1, 1); gfx.U.canvas.getContext('2d').getImageData(0, 0, 1, 1); };
  const PT = window.__pt = {}, stack = [];
  const wrap = (name, fn) => function (...a) { fl(); const t0 = performance.now(); stack.push(0); const r = fn.apply(this, a); fl(); const dt = performance.now() - t0, inner = stack.pop(); const q = PT[name] || (PT[name] = [0, 0]); q[0] += dt - inner; q[1]++; if (stack.length) stack[stack.length - 1] += dt; return r; };
  render = wrap('render (the rest: clear or sky, warp, labels)', render); drawWorld = wrap('drawWorld', drawWorld);
  let cur = null, last = 0; window.__mark = (name, start) => { fl(); const t = performance.now(); if (cur && !start) { const q = PT['  · ' + cur] || (PT['  · ' + cur] = [0, 0]); q[0] += t - last; q[1]++; } cur = name; last = performance.now(); };
  overlay = wrap('overlay (clear or vignette, debug)', overlay); renderHUD = wrap('renderHUD', renderHUD); drawControls = wrap('drawControls', drawControls); tutDraw = wrap('tutDraw', tutDraw);
  const _e = gfx.end; gfx.end = wrap('gfx.end (bloom, vignette, tints)', o => _e(o));
}
{ const _u = update; update = dt => { if (window.__bot && state === 'play') { try { window.__bot(); } catch (e) {} } _u(dt); }; }`;
const BOT = `(() => { const H = window.__H, hp = Math.hypot;\n${BOTFN}\n window.__bot = bot; })();`;
// drawWorld cut into sections by marks (PROBE=1): each anchor gets __mark('<section that starts here>') before it
const MARKS = [['  drawEvents(G, EV);', 'events, ghosts, hazards'], ['  for (const f of foods) if (Math.abs(f.x - cam.x) < vx', 'food, boosts, pieces'],
  ['  ACTS.drawUnder(', 'acts (trails, tells)'], ['    (e.sp ? drawSpecies : drawForm)(e.sp', 'enemy: body'], ['    if (e === target) {', 'enemy: target, marks'], ['  if (autoT) AX.drawLock', 'gulps, allies'], ['  if (chunks.length) drawChunks();', 'apex body'], ['  for (const q of bBullets) drawBolt(q);', 'bolts, rules, held'],
  ['  const pa = playerA * ruleAlpha();', 'you'], ['  for (const b of shots) drawShot(b);', 'your shots'], ['  for (const f of fx) drawFx(f);', 'fx'], ['  for (const p of parts) {', 'sparks'], ['  for (const r of rings) {', 'rings']];
function sections(t) {
  for (const [a, name] of MARKS) { const j = t.indexOf(a); if (j < 0) { console.log('PROBE: no anchor ' + a.slice(0, 40)); continue; } t = t.slice(0, j) + `  __mark('${name}');` + t.slice(j); }
  t = t.replace('function drawWorld(ti, playerA = 1) {', "function drawWorld(ti, playerA = 1) { __mark('background', true); try { return drawWorld_(ti, playerA); } finally { __mark(null); } }\nfunction drawWorld_(ti, playerA = 1) {");
  return t;
}
const SCENES = {
  play3: { url: '?tier=3', fight: false }, fight8: { url: '?tier=8', fight: true }, play20: { url: '?tier=20', fight: false },
  fight20: { url: '?tier=20', fight: true }, fight13: { url: '?tier=13', fight: true }, play0: { url: '?tier=0', fight: false },
};
(async () => {
  const b = await chromium.launch({ args: ['--mute-audio', '--disable-gpu', '--disable-accelerated-2d-canvas', '--disable-frame-rate-limit', '--disable-gpu-vsync'] });
  const out = {};
  for (const name of LIST.split(',')) {
    const sc = SCENES[name]; if (!sc) { console.log('no scene ' + name); continue; }
    const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: DPR, isMobile: false });
    await ctx.addInitScript(() => { localStorage.setItem('scalar_settings', JSON.stringify({ music: false, sfx: false })); localStorage.setItem('scalar_tut', '{"EAT":1,"AVOID":1,"COLLECT":1,"SPITS":1,"INHALES":1,"STINGS":1,"PACK":1}'); });
    await ctx.route(/\/src\/game\.js(\?.*)?$/, async r => { const res = await r.fetch(); let body = await res.text(); if (process.env.PROBE) body = sections(body); await r.fulfill({ response: res, body: body + '\n' + HOOK }); });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(`${BASE}/${sc.url}&seed=7&canvas2d${process.env.ABL ? '&abl=' + process.env.ABL : ''}${process.env.PROBE ? '&probe' : ''}`); await p.waitForFunction(() => window.__H && window.__H.state === 'play', null, { timeout: 60000 });
    await p.evaluate(BOT);
    if (sc.fight) { await p.waitForTimeout(1500); await p.keyboard.down('Shift'); await p.keyboard.press('KeyN'); await p.keyboard.up('Shift'); await p.waitForFunction(() => window.__H.boss, null, { timeout: 20000 }); }
    await p.waitForTimeout(2500);   // warm up (JIT, sprites, the apex's entrance)
    const cdp = await ctx.newCDPSession(p);
    await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); await cdp.send('Profiler.start');
    await p.evaluate(() => { window.__scalar.perf(); window.__ft = []; let l = performance.now(); const f = t => { window.__ft.push(t - l); l = t; if (window.__ft.length < 1e5) requestAnimationFrame(f); }; requestAnimationFrame(f); });
    await p.waitForTimeout(+SECS * 1000);
    const { profile } = await cdp.send('Profiler.stop');
    const r = await p.evaluate(() => { const ft = window.__ft.slice(5).sort((a, b) => a - b), d = window.__scalar.dbg(); return { n: ft.length, mean: ft.reduce((s, v) => s + v, 0) / ft.length, p95: ft[Math.floor(ft.length * .95)], js: window.__scalar.perf(), en: d.en, parts: d.parts, bb: d.bb, fx: d.fx, food: d.food, boss: d.boss, still: !!window.__H.boss }; });
    // self time per function
    const byId = new Map(profile.nodes.map(n => [n.id, n])), self = new Map(); let total = 0;
    profile.samples.forEach((id, i) => { const n = byId.get(id), dt = (profile.timeDeltas[i] || 0) / 1000; total += dt; const cf = n.callFrame, k = `${cf.functionName || '(anon)'} ${cf.url.split('/').pop().split('?')[0]}:${cf.lineNumber + 1}`; self.set(k, (self.get(k) || 0) + dt); });
    const top = [...self].sort((a, b) => b[1] - a[1]).slice(0, TOP);
    // native canvas calls (drawImage, fill…) charged to the game function that made them
    const parent = new Map(); for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n);
    const nat = new Map(); profile.samples.forEach((id, i) => { const n = byId.get(id), cf = n.callFrame; if (cf.url || !/^(drawImage|fill|stroke|fillRect|putImageData|getImageData|createRadialGradient|createLinearGradient|arc)$/.test(cf.functionName)) return; const q = parent.get(id), qc = q && q.callFrame, k = cf.functionName + ' ← ' + (qc ? `${qc.functionName || '(anon)'} ${qc.url.split('/').pop().split('?')[0]}:${qc.lineNumber + 1}` : '?'); nat.set(k, (nat.get(k) || 0) + (profile.timeDeltas[i] || 0) / 1000); });
    const natTop = [...nat].sort((a, b) => b[1] - a[1]).slice(0, 10);
    out[name] = { frame: +r.mean.toFixed(2), p95: +r.p95.toFixed(2), frames: r.n, update: r.js.update, render: r.js.render, en: r.en, parts: r.parts, bb: r.bb, fx: r.fx, top: top.map(([k, v]) => [k, +(v / total * 100).toFixed(1)]), calls: natTop.map(([k, v]) => [k, +(v / total * 100).toFixed(1)]) };
    console.log(`\n${name}: frame ${r.mean.toFixed(2)} ms (p95 ${r.p95.toFixed(2)}) over ${r.n} frames · JS update ${r.js.update} render ${r.js.render} · enemies ${r.en} parts ${r.parts} bullets ${r.bb} fx ${r.fx} · apex ${r.boss}${sc.fight && !r.still ? ' (gone before the end)' : ''}${errs.length ? ' · ERRORS ' + errs.join(' | ') : ''}`);
    for (const [k, v] of top) console.log(`   ${(v / total * 100).toFixed(1).padStart(5)}%  ${k}`);
    console.log('   canvas calls by caller:'); for (const [k, v] of natTop) console.log(`   ${(v / total * 100).toFixed(1).padStart(5)}%  ${k}`);
    if (process.env.PROBE) { const pt = await p.evaluate(() => window.__pt), nf = pt['render (the rest: clear or sky, warp, labels)'][1]; console.log('   per frame (ms, raster included):'); for (const [k, [ms, n]] of Object.entries(pt).sort((a, b) => b[1][0] - a[1][0])) console.log(`   ${(ms / nf).toFixed(2).padStart(6)}  ${k}  (${(n / nf).toFixed(1)}×)`); out[name].probe = Object.fromEntries(Object.entries(pt).map(([k, [ms]]) => [k, +(ms / nf).toFixed(2)])); }
    await ctx.close();
  }
  await b.close();
  if (process.env.JSON) fs.writeFileSync(process.env.JSON, JSON.stringify(out, null, 1));
})();

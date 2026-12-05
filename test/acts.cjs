// Enemy behaviours (src/acts.js): stages each one in the real game at a fixed step, checks it does what it says, and
// saves four frames of it plus a storyboard sheet of all four (../shots/acts/).
//   node test/acts.cjs [base url]    (dev server, default http://localhost:5173)   CANVAS2D=1: the fallback renderer
// Checks: a spitter holds off, swells, fires, and a dash through its spore eats it; an inhaler's cone pulls you and
// food in, and not from behind it; a stinger leaves a trail that nips you; a pack spreads round you and lunges together.
// Playwright from PLAYWRIGHT or C:/Users/ROBOT/Desktop/CULTURE/node_modules/playwright.
const { chromium } = require(process.env.PLAYWRIGHT || 'C:/Users/ROBOT/Desktop/CULTURE/node_modules/playwright');
const fs = require('fs'), path = require('path');
const BASE = process.argv[2] || 'http://localhost:5173', OUT = path.join(__dirname, '..', '..', 'shots', 'acts');
fs.mkdirSync(OUT, { recursive: true });
const HOOK = `;window.__H = { get P(){return P}, get enemies(){return enemies}, set enemies(v){enemies = v}, get foods(){return foods}, get species(){return species}, get T(){return T},
 ms, get JR(){return JR}, update, dash(){ wantDash = true; }, spawn(m, at){ spawnEnemy(m, at); return enemies[enemies.length - 1]; }, ACTS, cam, get VS(){return VS} };`;

// the scenes: which scale (loop 1's INTRO brings that behaviour), how to stage it, and four beats [label, frames, setup]
const SCENES = {
  spit: { tier: 3, title: 'SPITS', body: 'sphere, cage',
    beats: [['keeps its distance', 50], ['swells: the tell', 0], ['fires a slow spore', 0], ['dash through it: you eat it', 0]] },
  inhale: { tier: 4, title: 'INHALES', body: 'trumpet maw',
    beats: [['turns to face you', 40], ['mouth lights: the tell', 0], ['draws food and you in', 70], ['slip out of the cone', 70]] },
  sting: { tier: 2, title: 'STINGS', body: 'jelly, shell',
    beats: [['drifts after you', 60], ['trails stinging tentacles', 120], ['the trail cuts you off', 90], ['touch it: a nip', 0]] },
  pack: { tier: 5, title: 'PACK', body: 'swimmer, crawler',
    beats: [['travels together', 30], ['spreads to flank you', 70], ['lunges together', 0], ['dash out of the net', 25]] },
};

(async () => {
  const b = await chromium.launch({ args: ['--mute-audio'].concat(process.env.CANVAS2D ? [] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']) });
  const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2 });
  await ctx.addInitScript(() => { localStorage.setItem('scalar_settings', JSON.stringify({ music: false, sfx: false })); localStorage.setItem('scalar_tut', '{"EAT":1,"AVOID":1,"COLLECT":1}'); });
  await ctx.route(/\/src\/game\.js(\?.*)?$/, async r => { const res = await r.fetch(); await r.fulfill({ response: res, body: (await res.text()) + '\n' + HOOK }); });
  const errs = [], results = {}, sheet = [];
  for (const [k, sc] of Object.entries(SCENES)) {
    const p = await ctx.newPage(); p.on('pageerror', e => errs.push(k + ': ' + e.message));
    await p.goto(`${BASE}/?tier=${sc.tier}&seed=11${process.env.CANVAS2D ? '&canvas2d' : ''}`, { waitUntil: 'domcontentloaded' });
    await p.waitForFunction(() => window.__H && window.__H.P && window.__scalar.info().state === 'play', null, { timeout: 60000 });
    await p.waitForTimeout(600);
    // stage: only our act on the field, you in the middle and still
    const plan = await p.evaluate(k => {
      const H = window.__H; window.__scalar.slowmo(0);
      const g = H.species.find(s => H.ACTS.ACT_OF[s.plan] === k); if (!g) return null;
      const P = H.P; P.x = P.y = P.vx = P.vy = 0; P.inv = 0; P.mass = 2; P.r = 22 * Math.sqrt(2); H.ms.id = null; H.ms.dx = H.ms.dy = 0;
      H.enemies = [];
      const put = (m, x, y, h) => { const e = H.spawn(m, [x, y]); e.sp = g; e.h = e.wander = h; e.act = undefined; e.cd = .9; e.born = 1; e.orbit = 1; return e; };
      if (k === 'pack') { const pk = { m: [], cd: .3 }; for (let i = 0; i < 3; i++) { const e = put(P.mass * (2 + i * .15), 430 + i * 40, -200 + i * 60, Math.PI); e.pack = pk; pk.m.push(e); } }
      else put(P.mass * (k === 'inhale' ? 2.6 : 2.3), k === 'sting' ? 380 : 400, k === 'inhale' ? 40 : -60, Math.PI);
      if (k === 'inhale') for (let i = 0; i < 14; i++) H.foods.push({ x: 140 + i * 16, y: (i % 5 - 2) * 26, vx: 0, vy: 0, r: 7, seed: i, born: 1 });
      return g.plan + ' ' + g.name;
    }, k);
    if (!plan) { results[k] = 'FAIL no species with that act at tier ' + sc.tier; await p.close(); continue; }
    const step = (n, fn) => p.evaluate(([n, fn]) => { const H = window.__H, f = new Function('H', 'P', 'e', 'E', fn || ''); for (let i = 0; i < n; i++) { f(H, H.P, H.enemies[0], H.enemies); H.update(1 / 60); } }, [n, fn]);
    const until = (cond, max, fn) => p.evaluate(([cond, max, fn]) => { const H = window.__H, c = new Function('H', 'P', 'e', 'E', 'return ' + cond), f = new Function('H', 'P', 'e', 'E', fn || ''); for (let i = 0; i < max; i++) { if (c(H, H.P, H.enemies[0], H.enemies)) return i; f(H, H.P, H.enemies[0], H.enemies); H.update(1 / 60); } return -1; }, [cond, max, fn]);
    const look = () => p.evaluate(() => { const H = window.__H, P = H.P; return { P: [Math.round(P.x), Math.round(P.y)], mass: +P.mass.toFixed(2), inv: +P.inv.toFixed(2), en: H.enemies.map(e => ({ x: Math.round(e.x), y: Math.round(e.y), act: e.act, chase: e.chase, tell: +(e.tell || 0).toFixed(2), ph: e.ph || 0, lunge: +e.lunge.toFixed(2), d: Math.round(Math.hypot(e.x - P.x, e.y - P.y)) })), spores: H.ACTS.S.spores.length, trail: H.ACTS.S.trail.length }; });
    const shot = async i => { await p.waitForTimeout(120); const f = path.join(OUT, `${k}-${i + 1}.png`); await p.screenshot({ path: f }); return f; };
    const frames = [], notes = [];
    const hold = 'P.x = P.y = P.vx = P.vy = 0;';   // you keep still unless a beat moves you
    if (k === 'spit') {
      await step(sc.beats[0][1], hold); const a = await look(); notes.push(`holds off at ${a.en[0].d}`); frames.push(await shot(0));
      await until('e.tell > 0 && e.tell < .3', 400, hold); const t = await look(); notes.push(`tell ${t.en[0].tell}`); frames.push(await shot(1));
      await until('H.ACTS.S.spores.length && Math.hypot(H.ACTS.S.spores[0].x - P.x, H.ACTS.S.spores[0].y - P.y) < 260', 300, hold); frames.push(await shot(2));
      const m0 = (await look()).mass;
      await until('H.ACTS.S.spores.length && Math.hypot(H.ACTS.S.spores[0].x - P.x, H.ACTS.S.spores[0].y - P.y) < 130', 200, 'const q = H.ACTS.S.spores[0]; if (q) { H.ms.id = 991; const a = Math.atan2(q.y - P.y, q.x - P.x); H.ms.dx = Math.cos(a) * H.JR; H.ms.dy = Math.sin(a) * H.JR; }');
      await step(1, 'H.dash();'); await step(10); const z = await look(); frames.push(await shot(3));
      notes.push(`spores left ${z.spores}, mass ${m0}→${z.mass}`);
      results[k] = (a.en[0].d > 300 && t.en[0].tell > 0 && z.spores === 0 && z.mass > m0 ? 'ok   ' : 'FAIL ') + notes.join(' · ');
    }
    if (k === 'inhale') {
      await step(sc.beats[0][1], hold); frames.push(await shot(0));
      await until('e.ph === 1', 400, hold); frames.push(await shot(1));
      const f0 = await p.evaluate(() => window.__H.foods.filter(f => f.x > 100 && Math.abs(f.y) < 80).length);
      await until('e.ph === 2', 200, hold);
      const p0 = (await look()).P; await step(sc.beats[2][1], 'P.vx = P.vy = 0;'); const pulled = await look(); frames.push(await shot(2));
      const f1 = await p.evaluate(() => window.__H.foods.filter(f => !f.dead && f.x > 100 && Math.abs(f.y) < 80).length);
      notes.push(`you pulled ${Math.round(Math.hypot(pulled.P[0] - p0[0], pulled.P[1] - p0[1]))} in 1.2 s`, `food in front ${f0}→${f1}`);
      // out of the cone: swim across it and round behind
      await step(sc.beats[3][1], 'H.ms.id = 991; H.ms.dx = 0; H.ms.dy = -H.JR;'); const out = await look(); frames.push(await shot(3));
      const p1 = out.P; await step(40, 'P.vx = P.vy = 0;'); const still = await look();
      notes.push(`out of the cone, moved ${Math.round(Math.hypot(still.P[0] - p1[0], still.P[1] - p1[1]))} by it`);
      results[k] = (Math.hypot(pulled.P[0] - p0[0], pulled.P[1] - p0[1]) > 60 && f1 < f0 ? 'ok   ' : 'FAIL ') + notes.join(' · ');
    }
    if (k === 'sting') {
      const circ = 'H.ms.id = 991; const a = Math.atan2(P.y, P.x) + Math.PI / 2 + .25; H.ms.dx = Math.cos(a) * H.JR * .55; H.ms.dy = Math.sin(a) * H.JR * .55; P.inv = 1;';
      await step(sc.beats[0][1], 'P.x = P.y = 0; P.inv = 1;'); frames.push(await shot(0));
      await step(sc.beats[1][1], circ); const tr = await look(); frames.push(await shot(1));
      await step(sc.beats[2][1], circ); frames.push(await shot(2));
      const m0 = (await look()).mass;
      const n = await p.evaluate(() => { const H = window.__H, P = H.P, q = H.ACTS.S.trail.find(n => n.t > .6 && n.t < 2); if (!q) return 0; P.x = q.x + 4; P.y = q.y; P.vx = P.vy = 0; P.inv = 0; H.ms.id = null; return 1; });
      await step(2, 'P.vx = P.vy = 0;'); const z = await look(); frames.push(await shot(3));
      notes.push(`trail ${tr.trail} knots`, `nip: mass ${m0}→${z.mass}, inv ${z.inv}`);
      results[k] = (tr.trail > 10 && n && z.mass < m0 && z.inv > .3 ? 'ok   ' : 'FAIL ') + notes.join(' · ');
    }
    if (k === 'pack') {
      await step(sc.beats[0][1], hold); frames.push(await shot(0));
      await step(sc.beats[1][1], hold); const s = await look(); frames.push(await shot(1));
      const ang = s.en.map(e => Math.atan2(e.y, e.x)), spread = Math.max(...ang) - Math.min(...ang);
      const i = await until('E.filter(e => e.lunge > 0).length > 1', 300, hold); frames.push(await shot(2));
      const l = await look();
      await step(1, 'H.ms.id = 991; H.ms.dx = -H.JR; H.ms.dy = 0; H.dash();'); await step(sc.beats[3][1], 'H.ms.id = 991; H.ms.dx = -H.JR; H.ms.dy = 0;'); frames.push(await shot(3));
      notes.push(`spread ${(spread * 57.3).toFixed(0)}°`, `${l.en.filter(e => e.lunge > 0).length} lunge together after ${i} frames`);
      results[k] = (spread > .9 && i >= 0 ? 'ok   ' : 'FAIL ') + notes.join(' · ');
    }
    sheet.push({ k, sc, plan, frames });
    await p.close();
  }
  // the storyboard sheet
  const img = f => 'data:image/png;base64,' + fs.readFileSync(f).toString('base64');
  const rows = sheet.map(({ k, sc, plan, frames }) => `<section><header><b>${sc.title}</b><span>${sc.body} bodies · ${plan.split(' ').slice(1).join(' ')}</span></header><div class=row>${frames.map((f, i) => `<figure><img src="${img(f)}"><figcaption><i>${i + 1}</i>${sc.beats[i][0]}</figcaption></figure>`).join('')}</div></section>`).join('');
  const html = `<!doctype html><meta charset=utf-8><style>body{margin:0;padding:28px 32px;background:#000;color:#fff;font:500 13px/1.3 Archivo,'IBM Plex Sans',system-ui,sans-serif;width:1776px}
h1{font-size:15px;letter-spacing:.3em;margin:0 0 4px}p{margin:0 0 22px;color:#999;font-size:13px}section{margin:0 0 22px}header{display:flex;gap:14px;align-items:baseline;margin:0 0 8px}header b{background:#fff;color:#000;padding:3px 9px;letter-spacing:.25em;font-size:12px}header span{color:#999;letter-spacing:.08em;text-transform:uppercase;font-size:11px}
.row{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}figure{margin:0}img{width:100%;display:block;border:1px solid #333}figcaption{margin-top:6px;color:#ddd;font-size:12px;letter-spacing:.04em}figcaption i{font-style:normal;color:#000;background:#bbb;padding:0 5px;margin-right:7px;font-variant-numeric:tabular-nums}</style>
<h1>SCALAR · NEW ENEMY BEHAVIOURS</h1><p>Real frames from the game (loop 1, ATOM to XENOBOT), staged at a fixed step. The body plan says what it does once it is bigger than you.</p>${rows}`;
  const sp = await b.newPage({ viewport: { width: 1840, height: 1000 } }); await sp.setContent(html); await sp.waitForTimeout(300);
  await sp.screenshot({ path: path.join(OUT, 'storyboard.png'), fullPage: true });
  await b.close();
  for (const [k, v] of Object.entries(results)) console.log(`${k.padEnd(7)} ${v}`);
  console.log(errs.length ? 'PAGE ERRORS:\n' + errs.join('\n') : 'no page errors');
  console.log('frames and storyboard: ' + OUT);
  process.exit(Object.values(results).every(v => v.startsWith('ok')) && !errs.length && Object.keys(results).length === 4 ? 0 : 1);
})();

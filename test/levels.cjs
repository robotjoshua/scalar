// The headless 14-level check from CLAUDE.md, plus deep generated scales in the real game.
//   node test/levels.cjs [base url]    (dev server, default http://localhost:5173)
// Plays QUARK → GALAXY with the debug keys (Shift+N grow, wait for the apex, Shift+K eat it, take orb 0, Enter on
// GALAXY's EVOLVE), expects tiers 0..13 then a generated tier 14 on loop 2, then opens ?tier=14 / 50 / 200 / 999 with
// two seeds on both renderers (GPU and ?canvas2d), grows to the apex, eats it and waits for the next scale.
// Fails on any page error.
const pw = process.env.PLAYWRIGHT || (() => { try { return require.resolve('playwright'); } catch (e) { return 'C:/Users/ROBOT/Desktop/CULTURE/node_modules/playwright'; } })();
const { chromium } = require(pw);
const BASE = process.argv[2] || 'http://localhost:5173';
const sleep = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch({ args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errs = [], log = s => console.log(s);
  const page = async url => {
    const p = await b.newPage({ viewport: { width: 844, height: 390 } }); p.setDefaultTimeout(90000);
    p.on('pageerror', e => errs.push(url + ': ' + e)); await p.goto(BASE + url, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.__scalar); return p;
  };
  const shift = async (p, k) => { await p.keyboard.down('Shift'); await p.keyboard.press(k); await p.keyboard.up('Shift'); };
  const info = p => p.evaluate(() => window.__scalar.info());
  const until = async (p, fn, ms = 20000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = await p.evaluate(fn); if (v) return v; await sleep(200); } return null; };
  // grow to the apex, wait for it, eat it
  const apex = async p => { await shift(p, 'KeyN'); await until(p, () => window.__scalar.dbg().boss, 8000); await sleep(300); await shift(p, 'KeyK'); };

  // 1. the 14 hand-made levels (DEEP=200,999 skips to part 2 with only those tiers)
  let okLevels = true;
  if (!process.env.DEEP) {
  const p = await page('/');
  await p.evaluate(() => localStorage.clear()); await p.reload({ waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.__scalar); await sleep(800);
  await p.keyboard.press('Enter'); await sleep(800);
  const seen = [];
  for (let n = 0; n < 20; n++) {
    const i = await info(p); seen.push(`${i.tier}/${i.loop}`);
    if (i.tier >= 14) break;
    await apex(p);
    const t0 = Date.now();
    while (Date.now() - t0 < 30000) {   // the zoom to the next scale, or GALAXY's finale and EVOLVE menu
      await sleep(250); const j = await info(p), z = await p.evaluate(() => window.__scalar.zoom());
      if (j.state === 'finale') { await p.keyboard.press('Enter'); await sleep(500); continue; }
      if (j.state === 'mutate') { await sleep(300); await p.keyboard.press('Enter'); await until(p, () => window.__scalar.info().state === 'play' && window.__scalar.info().tier >= 14, 10000); await sleep(2500); break; }
      if (j.tier !== i.tier && z === null && j.state === 'play') { await p.evaluate(() => window.__scalar.takeOrb(0)); await sleep(300); break; }
    }
  }
  log('tiers/loop: ' + seen.join(' '));
  const tiers = seen.map(s => +s.split('/')[0]), last = seen[seen.length - 1].split('/').map(Number);
  okLevels = Array.from({ length: 14 }, (_, t) => t).every((t, k) => tiers[k] === t) && last[0] >= 14 && last[1] >= 2;
  log((okLevels ? 'PASS' : 'FAIL') + ' 14 levels → generated');
  const perf = await p.evaluate(() => window.__scalar.perf()); log('render JS ms (swiftshader, last scale): ' + perf.render);
  await p.close();
  }

  // 2. deep generated scales, on both renderers
  let okDeep = true;
  // (LEVELS_ONLY=1 skips this part)
  for (const t of (process.env.DEEP || (process.env.LEVELS_ONLY ? '' : '14,50,200,999')).split(',').filter(Boolean).map(Number)) for (const seed of [1, 4242]) for (const r of ['', '&canvas2d']) {
    const q = await page(`/?tier=${t}&seed=${seed}${r}`); await sleep(1200);
    const i0 = await info(q);
    await apex(q);
    const i1 = await until(q, () => { const i = window.__scalar.info(); return i.tier > 0 && window.__scalar.zoom() === null && i.state === 'play' && i.tier !== +new URLSearchParams(location.search).get('tier') ? i : null; }, 20000) || await info(q);
    const name = await q.evaluate(() => document.title);
    const good = i0.tier === t && i1.tier === t + 1; okDeep = okDeep && good;
    log(`${good ? 'ok  ' : 'FAIL'} tier ${t} seed ${seed}${r ? ' canvas2d' : ''}: species ${i0.species.join(' / ')} → next tier ${i1.tier} (${i1.state})`);
    await q.close();
  }
  await b.close();
  log(errs.length ? 'PAGE ERRORS:\n' + errs.join('\n') : 'no page errors');
  process.exit(okLevels && okDeep && !errs.length ? 0 : 1);
})();

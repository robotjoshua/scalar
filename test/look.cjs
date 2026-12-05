// Frozen frames for before/after looks on the canvas 2D fallback at iPhone size (844×390 at 3×): a scene plays for a
// moment (bot steering, as test/perf.cjs), then the game is frozen and shot.
//   node test/look.cjs <label> [base url] [scenes: play3,fight8,fight13,play20]   → ../shots/perf/<label>-<scene>.png
// Placement is random, so compare looks (glow, sky, vignette, sharpness), not positions.
const { chromium } = require(process.env.PLAYWRIGHT || 'C:/Users/ROBOT/Desktop/CULTURE/node_modules/playwright');
const fs = require('fs'), path = require('path');
const [,, LABEL = 'now', BASE = 'http://localhost:5173', LIST = 'play3,fight8,fight13,play20'] = process.argv;
const OUT = path.join(__dirname, '..', '..', 'shots', 'perf'); fs.mkdirSync(OUT, { recursive: true });
const SC = { play3: ['?tier=3', 0], fight8: ['?tier=8', 1], fight13: ['?tier=13', 1], play20: ['?tier=20', 0], play11: ['?tier=11', 0] };
(async () => {
  const b = await chromium.launch({ args: ['--mute-audio', '--disable-gpu', '--disable-accelerated-2d-canvas'] });
  for (const k of LIST.split(',')) {
    const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 3 });
    await ctx.addInitScript(() => { localStorage.setItem('scalar_settings', JSON.stringify({ music: false, sfx: false })); localStorage.setItem('scalar_tut', '{"EAT":1,"AVOID":1,"COLLECT":1,"SPITS":1,"INHALES":1,"STINGS":1,"PACK":1}'); });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(`${BASE}/${SC[k][0]}&seed=7&canvas2d`); await p.waitForFunction(() => window.__scalar && window.__scalar.info().state === 'play', null, { timeout: 60000 });
    await p.waitForTimeout(1500);
    if (SC[k][1]) { await p.keyboard.down('Shift'); await p.keyboard.press('KeyN'); await p.keyboard.up('Shift'); await p.waitForFunction(() => window.__scalar.dbg().boss, null, { timeout: 20000 }); await p.waitForTimeout(3500); }
    await p.evaluate(() => window.__scalar.slowmo(0)); await p.waitForTimeout(400);
    await p.screenshot({ path: path.join(OUT, `${LABEL}-${k}.png`) });
    console.log(`${k}: ${errs.length ? 'ERRORS ' + errs.join(' | ') : 'ok'} · world scale ${(await p.evaluate(() => window.__scalar.info().ws))}`);
    await ctx.close();
  }
  await b.close();
})();

// Before/after frames of the screen effects (src/engine/gl.js COMP_FS) at iPhone size (844×390 at 2×), GPU path.
// Each scene is staged, frozen, shot with every effect on, then the effects are switched off on the same frozen frame
// (__scalar.fxSet) and shot again, so the two line up.
//   node test/fxshots.cjs [base url] [scenes]   → ../shots/fx/<scene>-after.png, -before.png
// scenes: tone, ripple, split, zoom, lens, trail, bg0 … bg13 (the pattern under a scale)
const { chromium } = require(process.env.PLAYWRIGHT || 'C:/Users/ROBOT/Desktop/CULTURE/node_modules/playwright');
const fs = require('fs'), path = require('path');
const [,, BASE = 'http://localhost:5173', LIST = 'tone,ripple,split,zoom,lens,trail,bg0,bg2,bg4,bg6,bg8,bg10,bg13'] = process.argv;
const OUT = path.join(__dirname, '..', '..', 'shots', 'fx'); fs.mkdirSync(OUT, { recursive: true });
const shift = async (p, key) => { await p.keyboard.down('Shift'); await p.keyboard.press(key); await p.keyboard.up('Shift'); };
const fight = async p => { await shift(p, 'KeyN'); await p.waitForFunction(() => window.__scalar.dbg().boss, null, { timeout: 20000 }); await p.waitForTimeout(3500); };
// advance game time with a frame drawn each 1/60 s, as in play (the glow's trail only sees frames that are drawn)
const run = (p, secs) => p.evaluate(async n => { for (let i = 0; i < n; i++) { __scalar.step(1 / 60); await new Promise(r => requestAnimationFrame(r)); } }, Math.round(secs * 60));
const SC = {
  tone: { q: '?tier=13', prep: fight },
  ripple: { q: '?tier=5', frozen: async p => { await p.evaluate(() => __scalar.fxTest('ripple')); await run(p, .3); }, strip: [.12, .3, .55, .85] },
  split: { q: '?tier=0', prep: async p => { for (let i = 0; i < 4; i++) await shift(p, 'KeyG'); await p.waitForTimeout(600); }, frozen: async p => { await p.evaluate(() => __scalar.hurt()); await run(p, .1); } },
  zoom: { q: '?tier=4', prep: async p => { await fight(p); await shift(p, 'KeyK'); await p.waitForFunction(() => window.__scalar.zoom() !== null && window.__scalar.zoom() > .42, null, { timeout: 20000, polling: 16 }); } },
  lens: { q: '?tier=13', frozen: async p => { const r = await p.evaluate(() => __scalar.fxTest('lens')); await run(p, .1); return r; } },
  trail: { q: '?tier=6', prep: async p => { await p.keyboard.down('d'); await p.keyboard.down('s'); await p.waitForTimeout(1200); }, release: async p => { await p.keyboard.up('d'); await p.keyboard.up('s'); } },
};
for (let i = 0; i < 14; i++) SC['bg' + i] = { q: '?tier=' + i, bg: true };
(async () => {
  const b = await chromium.launch({ args: ['--mute-audio', '--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  for (const k of LIST.split(',')) {
    const s = SC[k]; if (!s) { console.log(k + ': unknown'); continue; }
    const ctx = await b.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2 });
    await ctx.addInitScript(() => { localStorage.setItem('scalar_settings', JSON.stringify({ music: false, sfx: false })); localStorage.setItem('scalar_tut', '{"EAT":1,"AVOID":1,"COLLECT":1,"SPITS":1,"INHALES":1,"STINGS":1,"PACK":1}'); });
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.goto(`${BASE}/${s.q}&seed=7`); await p.waitForFunction(() => window.__scalar && window.__scalar.info().state === 'play', null, { timeout: 60000 });
    await p.waitForTimeout(1500);
    if (s.prep) await s.prep(p);
    await p.evaluate(() => window.__scalar.slowmo(0));
    const note = s.frozen ? await s.frozen(p) : '';
    if (s.release) await s.release(p);
    await p.waitForTimeout(350);
    await p.screenshot({ path: path.join(OUT, `${k}-after.png`) });
    if (s.strip) {   // the same moment again, as a strip over time (game time from the staged start)
      await p.goto(`${BASE}/${s.q}&seed=7`); await p.waitForFunction(() => window.__scalar && window.__scalar.info().state === 'play', null, { timeout: 60000 });
      await p.waitForTimeout(1500); await p.evaluate(() => window.__scalar.slowmo(0)); await p.evaluate(() => __scalar.fxTest('ripple'));
      let at = 0; for (const t of s.strip) { await run(p, t - at); at = t; await p.waitForTimeout(200); await p.screenshot({ path: path.join(OUT, `${k}-t${String(t).slice(2)}.png`) }); }
    }
    // the same frame without the effects (for a pattern: without just the pattern, the rest as shipped)
    await p.evaluate(bg => window.__scalar.fxSet(bg ? ['tone', 'ripple', 'split', 'zoom', 'lens', 'grain', 'trail'] : []), !!s.bg);
    await p.waitForTimeout(350);
    await p.screenshot({ path: path.join(OUT, `${k}-before.png`) });
    const gpu = await p.evaluate(() => { const g = document.createElement('canvas').getContext('webgl2'), d = g && g.getExtension('WEBGL_debug_renderer_info'); return g ? (d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'webgl2') : 'none'; });
    console.log(`${k}: ${errs.length ? 'ERRORS ' + errs.join(' | ') : 'ok'}${note ? ' · ' + note : ''} · ${gpu.slice(0, 60)}`);
    await ctx.close();
  }
  await b.close();
})();

// Frozen PNGs of the asset test pages, for before/after comparisons.
//   node test/shots.cjs <label> [base]   → ../shots/gen/<label>-<page>.png  (base: dev server, default http://localhost:5173)
// Needs Playwright: PLAYWRIGHT=<path to the playwright package>, or one the default require can find.
const path = require('path'), fs = require('fs');
const pw = process.env.PLAYWRIGHT || (() => { try { return require.resolve('playwright'); } catch (e) { return 'C:/Users/ROBOT/Desktop/CULTURE/node_modules/playwright'; } })();
const { chromium } = require(pw);
const label = process.argv[2] || 'now', BASE = process.argv[3] || 'http://localhost:5173';
const OUT = path.resolve(__dirname, '../../shots/gen'); fs.mkdirSync(OUT, { recursive: true });
const T = 4.2;   // the frozen clock every page is drawn at
const PAGES = [
  ['species', '/test/species.html?run=3&loop=2', { width: 1600, height: 1400 }],
  ['species-rare', '/test/species.html?run=5&loop=2&rare=1', { width: 1600, height: 1400 }],
  ...[0, 5, 9, 14, 22, 30, 41, 50].map(i => [`one-${i}`, `/test/species.html?run=3&loop=2&one=${i}`, { width: 1000, height: 1000 }]),
  ['apex', '/test/apex.html?run=1', { width: 1180, height: 800 }],
  ['scales', '/test/scales.html?run=1', { width: 1600, height: 1000 }],
  ['food', '/test/food.html', { width: 1400, height: 760 }],
  ['pieces', '/test/pieces.html', { width: 1400, height: 980 }],
];
(async () => {
  const b = await chromium.launch({ args: ['--mute-audio', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errs = [];
  for (const [name, url, vp] of PAGES) {
    const p = await b.newPage({ viewport: vp });
    p.on('pageerror', e => errs.push(name + ': ' + e));
    await p.addInitScript(() => { const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = f => raf(t => { if (!window.__frozen) f(t); }); });
    await p.goto(BASE + url); await p.waitForFunction(() => window.ready); await p.waitForTimeout(400);
    await p.evaluate(async T => { await document.fonts.ready; window.__frozen = true; await new Promise(r => setTimeout(r, 50)); window.draw(T); }, T);
    await p.screenshot({ path: path.join(OUT, `${label}-${name}.png`), fullPage: true });
    await p.close();
  }
  await b.close();
  console.log(errs.length ? 'page errors:\n' + errs.join('\n') : 'ok', '→', OUT);
})();

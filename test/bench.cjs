// Canvas-2D cost of the generated assets on the CPU raster path, now vs test/_base (see test/bench.html).
//   node test/bench.cjs [base url]      (rounds alternate now / base so drift hits both alike)
const pw = process.env.PLAYWRIGHT || (() => { try { return require.resolve('playwright'); } catch (e) { return 'C:/Users/ROBOT/Desktop/CULTURE/node_modules/playwright'; } })();
const { chromium } = require(pw);
const BASE = process.argv[2] || 'http://localhost:5173', fs = require('fs'), path = require('path');
const haveBase = fs.existsSync(path.join(__dirname, '_base/species.js'));
const SCENES = ['field', 'species', 'apex', 'big', 'food', 'pieces', 'you'], ROUNDS = 5;
(async () => {
  const b = await chromium.launch({ args: ['--mute-audio', '--disable-gpu', '--disable-accelerated-2d-canvas'] });
  const res = {};
  for (let r = 0; r < ROUNDS; r++) for (const src of haveBase ? ['now', 'base'] : ['now']) for (const sc of SCENES) {
    const p = await b.newPage({ viewport: { width: 844, height: 390 } });
    const errs = []; p.on('pageerror', e => errs.push(String(e)));
    await p.goto(`${BASE}/test/bench.html?scene=${sc}${src === 'base' ? '&src=base' : ''}`); await p.waitForFunction(() => window.ready);
    const ms = await p.evaluate(() => window.bench(90));
    if (errs.length) console.log(src, sc, errs);
    (res[sc] ||= { now: [], base: [] })[src].push(ms); await p.close();
  }
  await b.close();
  const med = a => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
  console.log('ms per frame (median of ' + ROUNDS + '), CPU raster, 844x390 @2x');
  for (const [sc, o] of Object.entries(res)) console.log(`  ${sc.padEnd(8)} now ${med(o.now).toFixed(2).padStart(6)}${haveBase ? `   before ${med(o.base).toFixed(2).padStart(6)}   Δ ${(med(o.now) - med(o.base)).toFixed(2).padStart(6)}   (spread now ${Math.min(...o.now).toFixed(1)}-${Math.max(...o.now).toFixed(1)}, before ${Math.min(...o.base).toFixed(1)}-${Math.max(...o.base).toFixed(1)})` : ''}`);
})();

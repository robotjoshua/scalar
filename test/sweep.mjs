// Generator sweep: run with `node test/sweep.mjs` (no browser, no dev server; ~20-40 s).
// Grows the endless scales (src/gen/scales.js), species genomes and apex bodies (src/render/species.js)
// for hundreds of run seeds and a year of daily seeds, checks every number, name, label and table entry,
// checks determinism (same seed → same output, Continue rebuilds the same scales), and draws every body plan ×
// limb × tip × core × rare / apex, every food, piece and generated "you" through a recording canvas that
// rejects NaN / Infinity and counts the path points each draw costs. Prints a report; exits 1 on a failure.
//   node test/sweep.mjs            the full sweep
//   node test/sweep.mjs --quick    fewer seeds (a few seconds)
//   node test/sweep.mjs --cost     also print the per-plan draw cost table

// ---- the browser bits music.js and daily.js touch at load
const noop = () => {};
globalThis.addEventListener = noop;
globalThis.window = globalThis;
globalThis.document = { addEventListener: noop, visibilityState: 'hidden', fonts: { load: () => Promise.resolve() } };
if (!globalThis.navigator) globalThis.navigator = { userAgent: 'node' };
globalThis.localStorage = { getItem: () => null, setItem: noop, removeItem: noop };
globalThis.location = { search: '' };

const argv = process.argv.slice(2), QUICK = argv.includes('--quick'), COST = argv.includes('--cost');
const { TIERS, NT, CURVE, HZ, WEAPONS, BOSS_NAMES, FORMS, PIECE } = await import('../src/data.js');
const { R, drawForm, drawFood, drawPiece, FOOD_NAMES: FOOD } = await import('../src/render/forms.js');
const SP = await import('../src/render/species.js');
const { makeSpecies, speciesFor, apexBody, drawSpecies, drawTraits, TRAIT_SLOT, lineageName, hash } = SP;
const { resetGen, ensureScale, LAWS, PRE, ROOT } = await import('../src/gen/scales.js');
const { Mus } = await import('../src/audio/music.js');
const { today } = await import('../src/daily.js');
await import('../src/rules.js');   // sets the hand-made scales' laws

// ------------------------------------------------------------------ report
const fails = new Map(), notes = [];
let checks = 0;
function fail(kind, msg) { const a = fails.get(kind) || []; if (a.length < 6) a.push(msg); a.n = (a.n || 0) + 1; fails.set(kind, a); }
const ok = (cond, kind, msg) => { checks++; if (!cond) fail(kind, typeof msg === 'function' ? msg() : msg); return cond; };
const fin = v => typeof v === 'number' && Number.isFinite(v);
// every number anywhere inside a value (arrays, plain objects) must be finite
function allFinite(v, path = '', out = []) {
  if (typeof v === 'number') { if (!Number.isFinite(v)) out.push(path + '=' + v); }
  else if (v === undefined) out.push(path + '=undefined');
  else if (Array.isArray(v)) v.forEach((x, i) => allFinite(x, path + '[' + i + ']', out));
  else if (v && typeof v === 'object') for (const k in v) if (typeof v[k] !== 'function') allFinite(v[k], path + '.' + k, out);
  return out;
}
const isCol = c => Array.isArray(c) && c.length === 3 && c.every(v => fin(v) && v >= 0 && v <= 255);

// ------------------------------------------------------------------ a recording canvas
// Every numeric argument and style must be finite; points per draw are counted (a rough cost: the canvas-2D
// fallback pays per path point and per stroke/fill call).
const cost = { pts: 0, calls: 0 };
let where = '';
const bad = (args, name) => { for (const a of args) if (typeof a === 'number' && !Number.isFinite(a)) { fail('draw: non-finite argument', `${where}: ${name}(${args.map(x => typeof x === 'number' ? +x.toFixed?.(2) || x : typeof x).join(', ')})`); return true; } return false; };
// canvas 2D throws IndexSizeError on a negative radius (the GPU path doesn't)
const neg = (v, name) => { if (v < 0) fail('draw: negative radius (throws on canvas 2D)', `${where}: ${name} r = ${v.toFixed(3)}`); };
const styleOk = (k, v) => { if (typeof v === 'string' && /NaN|Infinity|undefined/.test(v)) fail('draw: bad style', `${where}: ${k} = ${v}`); if (typeof v === 'number' && !Number.isFinite(v)) fail('draw: bad style', `${where}: ${k} = ${v}`); };
function mkPath() {
  return {
    moveTo(...a) { bad(a, 'moveTo'); cost.pts++; }, lineTo(...a) { bad(a, 'lineTo'); cost.pts++; },
    arc(...a) { bad(a, 'arc') || neg(a[2], 'arc'); cost.pts += 8; }, ellipse(...a) { bad(a, 'ellipse') || neg(Math.min(a[2], a[3]), 'ellipse'); cost.pts += 8; },
    quadraticCurveTo(...a) { bad(a, 'quad'); cost.pts += 2; }, bezierCurveTo(...a) { bad(a, 'bezier'); cost.pts += 3; },
    rect(...a) { bad(a, 'rect'); cost.pts += 4; }, closePath() {},
  };
}
const grad = { addColorStop(o, c) { bad([o], 'addColorStop'); styleOk('colorStop', c); } };
const ctx = new Proxy(Object.assign(mkPath(), {
  newPath: mkPath, beginPath() {},
  createRadialGradient(...a) { bad(a, 'createRadialGradient') || neg(Math.min(a[2], a[5]), 'createRadialGradient'); return grad; },
  createLinearGradient(...a) { bad(a, 'createLinearGradient'); return grad; },
  fill() { cost.calls++; }, stroke() { cost.calls++; }, fillRect(...a) { bad(a, 'fillRect'); cost.calls++; },
  save() {}, restore() {}, translate(...a) { bad(a, 'translate'); }, rotate(...a) { bad(a, 'rotate'); }, scale(...a) { bad(a, 'scale'); },
  setTransform() {}, setLineDash() {}, measureText: s => ({ width: String(s).length * 6 }), fillText() {}, clip() {},
}), {
  set(o, k, v) { styleOk(k, v); o[k] = v; return true; },
  get(o, k) { if (k in o) return o[k]; return noop; },
});
R.ctx = ctx; R.LW = 1;
function draw(label, fn) {
  where = label; cost.pts = 0; cost.calls = 0;
  try { fn(); } catch (e) { fail('draw: throws', `${label}: ${e && e.stack ? e.stack.split('\n').slice(0, 2).join(' | ') : e}`); }
  return { pts: cost.pts, calls: cost.calls };
}

// ------------------------------------------------------------------ 1. generated scales
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const expOf = s => { const m = /^10([⁰¹²³⁴⁵⁶⁷⁸⁹]+) m$/.exec(s || ''); if (!m) return null; let n = 0; for (const ch of m[1]) n = n * 10 + SUP.indexOf(ch); return n; };
const strip = v => JSON.stringify(v, (k, x) => typeof x === 'function' ? String(x).length : x);   // recipe() is a closure: compare its shape
const snapshot = (from, to, px = true) => strip({ T: TIERS.slice(from, to), C: CURVE.slice(from, to), H: HZ.slice(from, to), W: WEAPONS.slice(from, to), B: BOSS_NAMES.slice(from, to), F: FORMS.slice(from, to), M: Mus.scales.slice(from, to), P: px ? Object.keys(PIECE).filter(k => k.startsWith('x:')).map(k => [k, PIECE[k]]) : Object.keys(PIECE).filter(k => !k.startsWith('x:')).map(k => [k, PIECE[k]]) });
const MODES = new Set(Object.values(Mus.modes));
const nameRe = /^[A-Z][A-Z ]*[A-Z]$/;
const VOW = /[AEIOU]/;

function checkScale(i, seed, seen) {
  const T = TIERS[i], tag = `seed ${seed} tier ${i}`;
  ok(T && typeof T.name === 'string' && nameRe.test(T.name) && T.name.length <= 22, 'scale: bad name', () => `${tag}: "${T && T.name}"`);
  { const w = T.name.replace(/ [IVXLCDM]+$/, ''), p = PRE.find(p => w.startsWith(p) && ROOT.includes(w.slice(p.length)));   // a fused name: does the seam read?
    if (p && !w.includes(' ')) { const a = p.at(-1), b = w[p.length]; ok(a !== b && !(VOW.test(a) && VOW.test(b)), 'scale: ugly fused name', () => `${tag}: ${T.name}`); } }
  ok(!seen.has(T.name), 'scale: name repeats in a run', () => `${tag}: ${T.name} (first at tier ${seen.get(T.name)})`);
  seen.set(T.name, i);
  const e = expOf(T.scale);
  ok(e !== null, 'scale: bad 10ⁿ m label', () => `${tag}: "${T.scale}"`);
  ok(T.scale.length <= 12, 'scale: label too long', () => `${tag}: "${T.scale}" (${T.scale.length} chars)`);
  if (i > NT && e !== null) ok(e > expOf(TIERS[i - 1].scale), 'scale: size does not grow', () => `${tag}: ${TIERS[i - 1].scale} → ${T.scale}`);
  ok(isCol(T.col) && isCol(T.food), 'scale: bad colour', () => `${tag}: ${T.col} / ${T.food}`);
  ok(!T.law || LAWS[T.law], 'scale: unknown law', () => `${tag}: ${T.law}`);
  ok(['spawner', 'chaser', 'turret', 'devourer'].includes(T.boss), 'scale: bad boss', () => `${tag}: ${T.boss}`);
  ok(fin(T.foodK) && T.foodK >= 0 && T.foodK < FOOD.length, 'scale: bad food painter', () => `${tag}: ${T.foodK}`);
  ok(T.pieces.length >= 2 && T.pieces.every(k => PIECE[k] && isCol(PIECE[k].col)), 'scale: bad pieces', () => `${tag}: ${T.pieces}`);
  for (const lp of [1, 2, 3]) { const rc = T.recipe(lp); ok(rc.length >= 3 && rc.every(k => T.pieces.includes(k)), 'scale: bad recipe', () => `${tag}: ${rc}`); }
  const C = CURVE[i], bc = allFinite(C);
  ok(!bc.length && C.goal > 10 && C.ne >= 4 && C.spd > .5 && C.spd < 1.5 && C.hi > C.lo, 'scale: bad tuning', () => `${tag}: ${JSON.stringify(C)} ${bc}`);
  const H = HZ[i]; ok(H && fin(H.n) && isCol(H.col), 'scale: bad terrain', () => `${tag}: ${JSON.stringify(H)}`);
  const W = WEAPONS[i]; ok(W && fin(W.rate) && W.rate > 0 && W.cols.every(isCol) && typeof W.name === 'string' && W.name.length <= 18, 'scale: bad weapon', () => `${tag}: ${W && W.name} ${W && W.rate}`);
  ok(typeof BOSS_NAMES[i] === 'string' && BOSS_NAMES[i].startsWith('THE '), 'scale: bad boss name', () => `${tag}: ${BOSS_NAMES[i]}`);
  const back = (A, n) => A.slice(Math.max(NT, i - n), i);
  ok(!back(BOSS_NAMES, 8).includes(BOSS_NAMES[i]), 'scale: boss name repeats within 8 scales', () => `${tag}: ${BOSS_NAMES[i]}`);
  ok(!back(WEAPONS, 4).some(w => w.name.split(' ')[0] === W.name.split(' ')[0]), 'scale: weapon word repeats within 4 scales', () => `${tag}: ${W.name}`);
  const F = FORMS[i]; ok(Array.isArray(F) && F.length && F.every(L => L.gen || L.mesh || L.custom), 'scale: bad form', () => `${tag}: ${strip(F)}`);
  Mus._triumph(Mus.scales[i]);   // as Mus.setTier does on arrival
  const M = Mus.scales[i], bm = allFinite({ root: M.root, bpm: M.bpm, prog: M.prog });
  ok(!bm.length && M.root >= 30 && M.root <= 60 && M.bpm >= 60 && M.bpm <= 200 && Array.isArray(M.mode) && M.mode.length >= 5 && M.mode.every(fin) && M.name === T.name, 'scale: bad music row', () => `${tag}: ${strip({ root: M.root, bpm: M.bpm, prog: M.prog, name: M.name })} ${bm}`);
}

const NRUN = QUICK ? 40 : 500, DEPTH = 40;
const runSeeds = Array.from({ length: NRUN }, (_, k) => k === 0 ? 1 : hash(k, 0x5ca1a7) >>> 0);
const day0 = Date.UTC(2026, 11, 1), dailySeeds = Array.from({ length: QUICK ? 30 : 366 }, (_, d) => today(day0 + d * 864e5).seed);
let tGen = performance.now();
// the 14 hand-made scales' tuning, after harden() (v44 shipped NaN speeds here: CURVE.forEach(harden) passed the array as k)
for (let i = 0; i < NT; i++) { const C = CURVE[i], bc = allFinite(C); ok(!bc.length && C.ne >= 4 && C.spd > .5 && C.spd < 1.6 && C.cd > .5 && C.hi > C.lo, 'hand-made: bad tuning', () => `tier ${i}: ${JSON.stringify(C)} ${bc}`); }
// loop 1 brings the enemy behaviours in one a scale (src/acts.js INTRO): its species' body plan must be one of them
{ const { INTRO } = await import('../src/acts.js'); for (const seed of runSeeds.slice(0, 40)) for (let i = 0; i < NT; i++) { const only = INTRO(i), g = speciesFor(seed, i, 1, 1)[0]; ok(!only || only.includes(g.plan), 'species: loop 1 intro plan', () => `run ${seed} tier ${i}: ${g.plan} not in ${only}`); } }
for (const [kind, seeds] of [['run', runSeeds], ['daily', dailySeeds]]) for (const seed of seeds) {
  resetGen(seed); ensureScale(NT + DEPTH);
  const seen = new Map(TIERS.slice(0, NT).map((t, i) => [t.name, i]));
  for (let i = NT; i <= NT + DEPTH; i++) checkScale(i, `${kind} ${seed}`, seen);
}
tGen = performance.now() - tGen;

// deep: tiers 50, 200, 1000 (and every scale on the way)
const deep = {};
for (const seed of [1, 7, 123456789, dailySeeds[0]]) {
  resetGen(seed); const t0 = performance.now(); ensureScale(1000); const ms = performance.now() - t0;
  const seen = new Map(TIERS.slice(0, NT).map((t, i) => [t.name, i]));
  for (let i = NT; i <= 1000; i++) checkScale(i, 'deep ' + seed, seen);
  deep[seed] = { ms: +ms.toFixed(0), t50: `${TIERS[50].name} ${TIERS[50].scale}`, t200: `${TIERS[200].name} ${TIERS[200].scale}`, t1000: `${TIERS[1000].name} ${TIERS[1000].scale}` };
  ok(ms < 1500, 'scale: growing 1000 scales is slow', `seed ${seed}: ${ms.toFixed(0)} ms`);
  // drawing deep scales: the generated you, food, pieces, apex
  for (const i of [50, 200, 999]) {
    draw(`deep ${seed} form ${i}`, () => drawForm(FORMS[i], 400, 300, 80, 3.1, .4, 2));
    draw(`deep ${seed} food ${i}`, () => drawFood(i, 400, 300, 20, 3.1, 2, TIERS[i].food));
    for (const p of TIERS[i].pieces) draw(`deep ${seed} piece ${p}`, () => drawPiece(p, 400, 300, 20, 3.1, 2));
    const g = apexBody(i, TIERS[i].boss); ok(!allFinite(g).length, 'apex: non-finite genome', `deep ${seed} tier ${i}`);
    draw(`deep ${seed} apex ${i}`, () => drawSpecies(g, 400, 300, 110, 3.1, .4, 2));
    for (const g2 of speciesFor(seed, i, 2, 3)) draw(`deep ${seed} species ${i}`, () => drawSpecies(g2, 400, 300, 60, 3.1, .4, 2));
  }
}

// determinism: same seed twice, another seed in between, and Continue (fresh reset, grow straight to the saved tier)
for (const seed of runSeeds.slice(0, QUICK ? 10 : 60)) {
  resetGen(seed); ensureScale(NT + 12); const a = snapshot(NT, NT + 13);
  resetGen(seed ^ 0xbeef); ensureScale(NT + 30);
  resetGen(seed); for (let i = NT; i <= NT + 12; i++) ensureScale(i); const b = snapshot(NT, NT + 13);   // grown one by one, as play does
  ok(a === b, 'determinism: scales differ for the same seed', `seed ${seed}`);
  const sa = JSON.stringify(speciesFor(seed, NT + 3, 2, 3)), sb = JSON.stringify(speciesFor(seed, NT + 3, 2, 3));
  ok(sa === sb, 'determinism: species differ for the same seed', `seed ${seed}`);
  const aa = JSON.stringify(apexBody(NT + 5, TIERS[NT + 5].boss)), ab = JSON.stringify(apexBody(NT + 5, TIERS[NT + 5].boss));
  ok(aa === ab, 'determinism: apex differs for the same seed', `seed ${seed}`);
}
// the hand-made tables are untouched by growing and resetting
{ const before = snapshot(0, NT, false); resetGen(9); ensureScale(NT + 50); resetGen(10); ok(snapshot(0, NT, false) === before && TIERS.length === NT, 'determinism: hand-made tables changed', 'after resetGen'); }
// hand-made apexes are the same whatever the run seed
{ resetGen(1); ensureScale(NT + 2); const a = JSON.stringify(TIERS.slice(0, NT).map((T, i) => apexBody(i, T.boss))); resetGen(777); ensureScale(NT + 2); const b = JSON.stringify(TIERS.slice(0, NT).map((T, i) => apexBody(i, T.boss))); ok(a === b, 'determinism: hand-made apex depends on the run', ''); }

// ------------------------------------------------------------------ 2. species genomes
const PLANS = ['radial', 'swimmer', 'branch', 'jelly', 'sphere', 'chain', 'shell', 'stalk', 'cage', 'manta', 'maw'];
const LIMBS = ['leaf', 'frond', 'plume', 'tendril', 'paddle', 'spine', 'claw'];
const spName = /^[A-Z]{4,16} [A-Z]{5,14}$/;
const genusSeen = new Map(); let nSp = 0, nRare = 0, sameSet = 0, sameRun = 0;
const planN = {}, limbN = {};
function checkGenome(g, tag) {
  const nf = allFinite(g);
  ok(!nf.length, 'species: non-finite genome', () => `${tag}: ${nf.slice(0, 3)}`);
  ok(PLANS.includes(g.plan) && LIMBS.includes(g.limb), 'species: unknown plan / limb', () => `${tag}: ${g.plan} ${g.limb}`);
  ok(isCol(g.col) && isCol(g.tipc), 'species: bad colour', () => `${tag}: ${g.col} ${g.tipc}`);
  ok(g.n >= 1 && g.n <= 20 && g.len > 0 && g.wid > 0 && g.core0 > 0, 'species: numbers out of range', () => `${tag}: n ${g.n} len ${g.len} wid ${g.wid}`);
  ok(spName.test(g.name), 'species: odd name', () => `${tag}: "${g.name}"`);
  ok(!/([AEIOUY])\1|([^AEIOUY ])\2\2|([A-Z]{2,3})\3/.test(g.name.split(' ')[0]), 'species: ugly name', () => `${tag}: "${g.name}"`);
}
resetGen(1); ensureScale(NT + DEPTH + 2);
for (const seed of runSeeds.slice(0, QUICK ? 50 : 500)) {
  const runNames = new Set();
  for (let ti = 0; ti < NT + 12; ti++) for (const loop of [1, 2, 3]) {
    const set = speciesFor(seed, ti, loop, 3), tag = `run ${seed} tier ${ti} loop ${loop}`;
    ok(new Set(set.map(g => g.plan)).size === 3, 'species: a set shares a body plan', () => `${tag}: ${set.map(g => g.plan)}`);
    if (new Set(set.map(g => g.name)).size < 3) sameSet++;
    for (const g of set) {
      checkGenome(g, tag); nSp++; if (g.rare) nRare++;
      planN[g.plan] = (planN[g.plan] || 0) + 1; limbN[g.limb] = (limbN[g.limb] || 0) + 1;
      if (runNames.has(g.name)) sameRun++; runNames.add(g.name);
    }
  }
}
ok(sameSet === 0, 'species: two of a set share a name', `${sameSet} sets`);
notes.push(`species: ${nSp} genomes, ${(100 * nRare / nSp).toFixed(1)}% rare, ${sameRun} name repeats within a run (of ${NT + 12} scales × 3 loops × 3)`);
notes.push('  plans ' + Object.entries(planN).map(([k, v]) => `${k} ${(100 * v / nSp).toFixed(0)}%`).join(' · '));
notes.push('  limbs ' + Object.entries(limbN).map(([k, v]) => `${k} ${(100 * v / nSp).toFixed(0)}%`).join(' · '));
// lineage names
for (let s = 0; s < 300; s++) { const n = lineageName(hash(s, 3), [{ limb: LIMBS[s % 7] }, { limb: 'wing' }]); ok(spName.test(n), 'lineage: odd name', `"${n}"`); }

// apex bodies for every scale of many runs
for (const seed of runSeeds.slice(0, QUICK ? 10 : 100)) {
  resetGen(seed); ensureScale(NT + 22);
  for (let ti = 0; ti < NT + 20; ti++) {
    const g = apexBody(ti, TIERS[ti].boss); checkGenome(g, `apex seed ${seed} tier ${ti}`);
    ok(g.apex && !g.rare && g.sats === 0, 'apex: flags', `seed ${seed} tier ${ti}`);
  }
}
// same-kind apexes never share a plan back to back
{ resetGen(1); ensureScale(NT + 40); const last = {}; for (let ti = 0; ti < NT + 40; ti++) { const k = TIERS[ti].boss, p = apexBody(ti, k).plan; ok(last[k] !== p, 'apex: same plan twice in a row', `tier ${ti} ${k} ${p}`); last[k] = p; } }

// ------------------------------------------------------------------ 3. drawing every combination
const CORES = ['dome', 'crystal', 'ring', 'eye'], TIPS = ['bead', 'bud', 'fork', 'none'];
const costT = {};
// a real genome of each plan (its own n, segs, coil ...), then every limb / tip / core on it
const BASE = {}; for (let s = 1; Object.keys(BASE).length < PLANS.length; s++) { const g = makeSpecies(hash(s, 41), 5); if (!BASE[g.plan]) BASE[g.plan] = g; }
const APEXB = {}; resetGen(1); ensureScale(NT + 60); for (let ti = 0; ti < NT + 60; ti++) { const g = apexBody(ti, TIERS[ti].boss); if (!APEXB[g.plan]) APEXB[g.plan] = g; }
const base = BASE.radial;
let nDraw = 0;
for (const plan of PLANS) for (const limb of LIMBS) for (const tip of TIPS) for (const core of CORES) for (const variant of ['plain', 'rare', 'apex', 'sats']) {
  const b0 = variant === 'apex' && APEXB[plan] ? APEXB[plan] : BASE[plan];
  const g = { ...b0, plan, limb, tip, core, rare: variant === 'rare', apex: variant === 'apex', sats: variant === 'sats' ? 6 : 0 };
  if (plan === 'branch' && limb === 'tendril') g.limb = 'leaf';   // (makeSpecies never pairs them)
  for (const [r, sz] of [[110, 'L'], [18, 'S']]) for (const t of [0, 1.7, 13.3]) {
    const c = draw(`${plan}/${limb}/${tip}/${core}/${variant} r${r} t${t}`, () => drawSpecies(g, 400, 300, r, t, .7, 3)); nDraw++;
    if (t === 1.7 && tip === 'bead' && core === 'dome') { const k = `${plan}`, o = costT[k] || (costT[k] = {}); const kk = `${variant}${sz}`; o[kk] = Math.max(o[kk] || 0, c.pts); }
  }
}
// extreme genomes: the edges of every range
for (const plan of PLANS) for (const lim of [[0, 0], [1, 1]]) {
  const g = { ...BASE[plan], plan, len: lim[0] ? 1 : .65, wid: lim[0] ? .34 : .14, n: plan === 'sphere' ? (lim[0] ? 16 : 8) : plan === 'branch' ? 3 : lim[0] ? 15 : 1, segs: lim[0] ? 9 : 6, coil: lim[0] ? 2.6 : 1.6, stem: lim[0] ? 1.05 : .75, span: lim[0] ? .95 : .7, ribs: lim[0] ? 5 : 3, lat: lim[0] ? 4 : 3, depth: 2, tail: lim[0] ? 4 : 2, lobes: lim[0] ? 10 : 0, bend: lim[0] ? .3 : -.3 };
  draw(`extreme ${plan} ${lim}`, () => drawSpecies(g, 400, 300, 110, 2.2, 0, 1)); nDraw++;
}
// traits (lineage) on every slot and limb
for (const slot of Object.keys(TRAIT_SLOT)) for (const limb of [...LIMBS, 'wing']) {
  draw(`trait ${slot}/${limb}`, () => drawTraits([{ limb, col: [200, 120, 255], tipc: [255, 255, 255], rare: limb === 'claw', slot, born: 0 }], 400, 300, 50, 4, .3, 1, 4.5)); nDraw++;
}
// foods, pieces, hand-made forms at sizes from a speck to the plate
for (let ti = 0; ti < FOOD.length; ti++) for (const r of [2, 9, 60]) { draw(`food ${ti} r${r}`, () => drawFood(ti, 400, 300, r, 2.3, 1, [255, 220, 120])); nDraw++; }
for (const k of Object.keys(PIECE)) for (const r of [3, 15, 60]) { draw(`piece ${k} r${r}`, () => drawPiece(k, 400, 300, r, 2.3, 1)); draw(`piece ${k} hud`, () => drawPiece(k, 400, 300, r, 2.3, 1, 1, .3)); nDraw += 2; }
resetGen(3); ensureScale(NT + 30);
for (let i = 0; i < NT + 30; i++) for (const r of [4, 30, 120]) { draw(`form ${i} r${r}`, () => drawForm(FORMS[i], 400, 300, r, 5.5, 1, 2)); draw(`hunter ${i} r${r}`, () => drawForm(FORMS[i], 400, 300, r, 5.5, 1, 2, .7, [255, 50, 50], .4)); nDraw += 2; }
// timing guard: draw time for every plan through the recording canvas (relative, catches runaway loops)
const tDraw0 = performance.now(); for (let k = 0; k < 200; k++) for (const plan of PLANS) drawSpecies({ ...BASE[plan], rare: true }, 400, 300, 110, k * .1, 0, 1); const tDraw = (performance.now() - tDraw0) / (200 * PLANS.length);

// ------------------------------------------------------------------ print
const W = s => process.stdout.write(s + '\n');
W(`SCALAR generator sweep${QUICK ? ' (quick)' : ''}`);
W(`  scales: ${runSeeds.length} run seeds + ${dailySeeds.length} daily seeds × ${DEPTH + 1} generated scales (${tGen.toFixed(0)} ms), 4 seeds to tier 1000`);
for (const [s, d] of Object.entries(deep)) W(`    seed ${s}: 1000 scales in ${d.ms} ms · 50 ${d.t50} · 200 ${d.t200} · 1000 ${d.t1000}`);
W(`  draws: ${nDraw} through the recording canvas · ${tDraw.toFixed(3)} ms per species (Node, no raster)`);
for (const n of notes) W('  ' + n);
if (COST) {
  W('  path points per species (t = 1.7, max over limbs and tips): plain/rare/apex/sats at 110 px | 18 px');
  for (const [p, o] of Object.entries(costT)) W(`    ${p.padEnd(8)} ${['plain', 'rare', 'apex', 'sats'].map(v => String(o[v + 'L']).padStart(5)).join('')}  | ${['plain', 'rare', 'apex', 'sats'].map(v => String(o[v + 'S']).padStart(6)).join('')}`);
}
W(`  ${checks} checks`);
if (!fails.size) { W('PASS'); process.exit(0); }
W(`FAIL (${fails.size} kinds)`);
for (const [k, a] of fails) { W(`  ✗ ${k}  ×${a.n}`); for (const m of a) W(`      ${m}`); }
process.exit(1);

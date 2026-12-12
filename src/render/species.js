// Mutation generator. On every repeat loop each scale grows new species from a random genome:
// a body plan (radial bloom, swimmer, branching star, jelly, sphere, and since 2026-12-02 (Bob: "more
// different looking options") a segmented crawler, a spiral shell, a sea-lily on a stalk, a lattice
// cage and a ray), a limb type (leaf, frond, plume, tendril, paddle, spine, claw), a core, tips,
// orbiting silica, colour and motion. They are drawn in the
// polyp's petal language (soft leaf outlines, a paler rib, glowing tips) and projected in 3D,
// so they turn in depth like the hand-made forms. Same seed, same creature.
import { TAU, PI, clamp, rgba, mix } from '../util.js';
import { COL, TIERS } from '../data.js';
import { R, newPath, drawMesh, mul3, HOOK } from './forms.js';
import { MESH, mat } from '../geom/meshes.js';
import { INTRO } from '../acts.js';

const rng = s => () => { s = s + 0x6D2B79F5 | 0; let q = Math.imul(s ^ s >>> 15, 1 | s); q = q + Math.imul(q ^ q >>> 7, 61 | q) ^ q; return ((q ^ q >>> 14) >>> 0) / 4294967296; };
export const hash = (...n) => n.reduce((h, v) => (Math.imul(h ^ (v | 0), 2654435761) ^ (h >>> 13)) >>> 0, 0x9e3779b9);

const PAL = [COL.cyn, COL.mag, COL.gold, COL.grn, COL.coral, COL.vio, COL.ice, COL.yel, COL.algae, COL.lattice, COL.serpent, COL.sun, COL.org, COL.pale];
const bright = c => { const k = 255 / Math.max(c[0], c[1], c[2], 1); return c.map(v => Math.min(255, v * k * .96)); };
export const RARE_CHANCE = 1 / 20;
const PLANS = ['radial', 'radial', 'swimmer', 'swimmer', 'branch', 'jelly', 'sphere', 'chain', 'chain', 'shell', 'shell', 'stalk', 'stalk', 'cage', 'cage', 'manta', 'manta', 'maw', 'maw'];
const LIMBS = ['leaf', 'frond', 'plume', 'tendril', 'paddle', 'spine', 'claw'];
const CORES = ['dome', 'crystal', 'ring', 'eye'];
const TIPS = ['bead', 'bud', 'fork', 'none'];
const SYL = ['ve', 'lo', 'xa', 'qu', 'mi', 'ra', 'sy', 'tho', 'phy', 'ka', 'ne', 'zo', 'ari', 'ul', 'cy', 'pe', 'or', 'ly', 'the', 'gro'];
const END = ['x', 'ra', 'nax', 'lis', 'don', 'phis', 'mo', 'tes', 'lia', 'rion'];
const EPI = { sphere: ['globosa', 'echinata'], radial: ['radiata', 'stellata'], swimmer: ['natans', 'velox'], branch: ['ramosa', 'dendrica'], jelly: ['velata', 'pulsans'],
  chain: ['catenata', 'articulata'], shell: ['spirata', 'conchata'], maw: ['tubaeformis', 'vorax'], stalk: ['stipitata', 'pedunculata'], cage: ['clathrata', 'reticulata'], manta: ['alata', 'volans'] };
const SIL = ['silicea', 'vitrea', 'hyalina', 'spiculata'];   // the ones with orbiting silica (one in five names was SILICEA; picked from the seed, no extra dice)
const EPL = { leaf: 'foliata', frond: 'frondosa', plume: 'plumosa', tendril: 'filosa', paddle: 'remigera', spine: 'spinosa', claw: 'unguiculata' };
// a genus from two syllables and an ending; when they clash (Kaxax, Lylylia, Kaarilis, Zorara) the second syllable
// and the ending step along until it reads well. No extra dice, so every other field of a genome stays the same.
// (test/sweep.mjs, 2026-12-02: 8% of names came out stuttering)
const ugly = w => /([aeiouy])\1|[aeiouy]{3}|[^aeiouy]{4}|([^aeiouy])\2\2|(..+)\3/.test(w);
function genus(i1, i2, ie) {
  for (let k = 0; k < SYL.length; k++) for (let j = 0; j < END.length; j++) {
    const s2 = (i2 + k) % SYL.length, w = SYL[i1] + (s2 === i1 ? SYL[(s2 + 1) % SYL.length] : SYL[s2]) + END[(ie + j) % END.length];
    if (!ugly(w)) return w[0].toUpperCase() + w.slice(1);
  }
  return 'Nova';
}

// a genome for scale ti (the colour leans toward that scale's enemy colour)
// avoid: body plans already used at this scale, so its species differ in shape; only: the plans it may take
export function makeSpecies(seed, ti, avoid = [], only = null) {
  const r = rng(seed), pick = a => a[r() * a.length | 0], rr = (a, b) => a + r() * (b - a);
  let plan = pick(only || PLANS); for (let i = 0; i < 20 && !only && avoid.includes(plan); i++) plan = pick(PLANS);
  const base = ti >= TIERS.length - 1 ? COL.hole : TIERS[ti + 1].col;
  const g = {
    seed, ti, plan, limb: pick(LIMBS), core: pick(CORES), tip: pick(TIPS),
    col: bright(mix(base, pick(PAL), rr(.25, .6))), tipc: bright(mix(pick(PAL), [255, 255, 255], .25)),
    n: plan === 'swimmer' ? 1 + (r() * 3 | 0) : plan === 'branch' ? 3 + (r() * 4 | 0) : plan === 'jelly' ? 5 + (r() * 6 | 0) : plan === 'sphere' ? 8 + (r() * 9 | 0) : 3 + (r() * 7 | 0),
    len: rr(.65, 1), wid: rr(.14, .34), bend: rr(-.3, .3), core0: rr(.16, .3),
    whorl: r() < .45, open: rr(.25, .65), beat: rr(1.1, 2.8), spin: rr(-.45, .45),
    fork: rr(.35, .7), depth: r() < .5 ? 3 : 2, arms: r() < .5 ? 2 + (r() * 3 | 0) : 0,
    body: rr(.2, .32), bellH: rr(.22, .6), lobes: r() < .5 ? 0 : 6 + (r() * 3 | 0) * 2, wave: rr(1.6, 3.4), amp: rr(.1, .24), tail: 2 + (r() * 3 | 0),
    sats: r() < .4 ? 3 + (r() * 4 | 0) : 0, tilt: rr(.55, 1.05),
  };
  // the newer plans' own numbers
  g.segs = 6 + (r() * 4 | 0); g.coil = rr(1.6, 2.6); g.stem = rr(.75, 1.05); g.span = rr(.7, .95); g.ribs = 3 + (r() * 3 | 0); g.lat = 3 + (r() * 2 | 0);
  if (plan === 'chain') g.n = 2;               // antennae
  if (plan === 'shell') g.n = 4 + (r() * 5 | 0);   // tentacles
  if (plan === 'stalk') g.n = 5 + (r() * 5 | 0);   // arms in the cup
  if (plan === 'cage') g.n = 8 + (r() * 7 | 0);    // spines
  if (plan === 'manta') g.n = 2;               // head lobes
  if (plan === 'maw') g.n = 9 + (r() * 6 | 0);     // teeth round the rim
  if (g.plan === 'branch') while (g.n * 2 ** (g.depth - 1) > 20) g.depth--;
  if (g.plan === 'branch' && g.limb === 'tendril') g.limb = 'leaf';
  if (g.plan === 'sphere') g.len = .55 + g.len * .35;
  const i1 = r() * SYL.length | 0, i2 = r() * SYL.length | 0, ie = r() * END.length | 0;
  g.name = (genus(i1, i2, ie) + ' ' + (r() < .5 ? EPL[g.limb] : g.sats ? SIL[(seed >>> 5) % SIL.length] : pick(EPI[plan]))).toUpperCase();
  g.rare = r() < RARE_CHANCE;   // a rare one: a golden halo, an extra crown of limbs, worth more
  if (g.rare) g.tipc = [255, 228, 150];
  const T = TIERS[ti];
  if (T && T.gen) { g.sn = T.name; g.sc = T.col; g.sl = T.scale; }   // a generated scale is gone next run: the book keeps its name
  return g;
}

// An apex predator's own body (2026-12-02, Bob: "give the apex its own body"; it used to be drawn as the
// scale's hunter, only bigger). One per scale, the same every run for a hand-made scale: a body plan per
// archetype (chaser: a long swimmer; turret: a sphere of spines; spawner: a jelly bell; devourer: a bloom
// round a ring maw), in the scale's own colour pulled toward red, with a crown of limbs (the rare ones'
// crown, without their gold) and white tips.
// each archetype walks through its list scale by scale (the k-th spawner gets plan k), so two apexes of the same
// kind never share a body plan back to back (2026-12-02, Bob: three spawners came out as jellies, "too similar")
const APEX_PLAN = { chaser: ['swimmer', 'manta', 'chain'], turret: ['sphere', 'cage'], spawner: ['stalk', 'jelly', 'branch'], devourer: ['radial', 'shell', 'maw'] };
export function apexBody(ti, kind) {
  const T = TIERS[ti], seed = hash(ti, ...[...T.name].map(c => c.charCodeAt(0)), 0xa9e7), r = rng(seed ^ 0x5bd1), pick = a => a[r() * a.length | 0], rr = (a, b) => a + r() * (b - a);
  const list = APEX_PLAN[kind] || ['radial']; let k = 0; for (let i = 0; i < ti; i++) if ((TIERS[i].boss || 'chaser') === kind) k++;
  const g = makeSpecies(seed, ti), plan = list[k % list.length];
  Object.assign(g, { plan, apex: true, rare: false, sats: 0, col: bright(mix(T.col, COL.danger, .38)), tipc: [255, 255, 255], beat: rr(1.4, 2.2) });
  if (plan === 'swimmer') Object.assign(g, { n: 2 + (r() * 2 | 0), tail: 3 + (r() * 2 | 0), body: rr(.3, .36), amp: rr(.12, .2), wave: rr(1.8, 2.6), limb: pick(['paddle', 'frond', 'plume']), len: rr(.75, .95), wid: rr(.22, .32) });
  if (plan === 'sphere') Object.assign(g, { n: 14 + (r() * 5 | 0), len: rr(.62, .78), wid: rr(.1, .18), limb: pick(['tendril', 'leaf', 'plume']), core: pick(['eye', 'crystal']), core0: rr(.26, .32), spin: rr(.2, .4) });
  if (plan === 'jelly') Object.assign(g, { n: 8 + (r() * 4 | 0), lobes: 8, bellH: rr(.45, .6), len: rr(.8, 1), limb: pick(['frond', 'leaf', 'plume']), wid: rr(.18, .28) });
  if (plan === 'manta') Object.assign(g, { span: rr(.85, 1), limb: pick(['leaf', 'paddle', 'claw']), len: rr(.7, .9), wid: rr(.2, .3), ribs: 4 });
  if (plan === 'chain') Object.assign(g, { segs: 8 + (r() * 2 | 0), body: rr(.3, .36), amp: rr(.12, .18), wave: rr(1.8, 2.4), limb: pick(['claw', 'spine', 'paddle']), len: rr(.8, 1), wid: rr(.2, .3) });
  if (plan === 'cage') Object.assign(g, { n: 12 + (r() * 4 | 0), lat: 4, len: rr(.7, .9), limb: pick(['spine', 'leaf', 'claw']), core: pick(['eye', 'crystal']), core0: rr(.24, .3), wid: rr(.16, .24) });
  if (plan === 'stalk') Object.assign(g, { n: 8 + (r() * 3 | 0), stem: rr(.9, 1.05), limb: pick(['frond', 'plume', 'leaf']), len: rr(.85, 1), wid: rr(.2, .3), core0: rr(.26, .32) });
  if (plan === 'shell') Object.assign(g, { n: 7 + (r() * 3 | 0), coil: rr(2, 2.6), limb: pick(['tendril', 'claw', 'frond']), len: rr(.8, 1), wid: rr(.2, .28) });
  if (plan === 'branch') { Object.assign(g, { n: 5 + (r() * 2 | 0), depth: 3, fork: rr(.45, .6), limb: pick(['leaf', 'frond', 'paddle']), tip: 'bud', len: rr(.8, 1), wid: rr(.22, .3), core0: rr(.26, .32), core: pick(['dome', 'eye']) }); while (g.n * 2 ** (g.depth - 1) > 20) g.depth--; }   // a coral colony that buds its brood
  if (plan === 'maw') Object.assign(g, { n: 12 + (r() * 4 | 0), limb: pick(['claw', 'spine']), len: rr(.85, 1), wid: rr(.22, .3) });
  if (plan === 'radial') Object.assign(g, { n: 9 + (r() * 4 | 0), core: 'ring', core0: rr(.28, .34), open: rr(.5, .65), whorl: true, limb: pick(['leaf', 'frond', 'paddle']), len: rr(.8, 1), wid: rr(.2, .3) });
  return g;
}

// a scale's set of species for one loop of one run (loop 1's one species a scale brings the enemy behaviours in in
// order, src/acts.js INTRO: its body plan says what it does)
export function speciesFor(run, ti, loop, n = 3) {
  const out = [], only = loop === 1 && n === 1 ? INTRO(ti) : null;
  for (let k = 0; k < n; k++) {
    const g = makeSpecies(hash(run, ti, loop, k), ti, out.map(g => g.plan), only);
    // two of a set with one name (about 1 set in 3000, test/sweep.mjs): the later one takes another genus
    for (let j = 1; j < 9 && out.some(o => o.name === g.name); j++) { const h = hash(g.seed, j); g.name = genus(h % SYL.length, (h >>> 8) % SYL.length, (h >>> 16) % END.length).toUpperCase() + g.name.slice(g.name.indexOf(' ')); }
    out.push(g);
  }
  return out;
}

// ------------------------------------------------------------------ drawing
// One shared scratch state: the rotation, the screen centre and scale, and the paths being built
// (outline and strong lines split into back and front halves so the far side draws dimmer).
// (2026-12-02: limbs got their own paths, A* outlines and K* lines, so they can take a second colour)
const S = { x: 0, y: 0, k: 1, X: 0, Y: 0, Z: 0, Ob: null, Of: null, Lb: null, Lf: null, Ab: null, Af: null, Kb: null, Kf: null, D: null, dots: [], lights: [], spine: null };
// every plan sets S.m; the setter lays the caller's motion (R.mo: banking, a lunge's dive) over it
Object.defineProperty(S, 'm', { get() { return this._m; }, set(v) { this._m = R.mo ? mul3(R.mo, v) : v; } });
function P(u, v, z) {   // unit space -> screen, with a little perspective
  const m = S.m, Z = m[6] * u + m[7] * v + m[8] * z, q = 1 / (1 - clamp(Z, -2, 2) * .16);
  S.X = S.x + (m[0] * u + m[1] * v + m[2] * z) * S.k * q; S.Y = S.y + (m[3] * u + m[4] * v + m[5] * z) * S.k * q; S.Z = Z;
}
const to = (p, first) => first ? p.moveTo(S.X, S.Y) : p.lineTo(S.X, S.Y);
const LEAFP = u => Math.sin(PI * u) * (1 - .35 * u);
const PADP = u => Math.sqrt(Math.sin(PI * Math.min(1, u * .95 + .05))) * (.4 + .6 * u);

// one limb from o along forward f, widening along side d, curling out along n by lift(u)
// (flat limbs pass f, d in the body plane and n = its normal; the sphere plan points them anywhere)
const FX = [0, 0, 0], DX = [0, 0, 0], NZ = [0, 0, 1];
function limb(g, ox, oy, oz, ang, L, W, bend, lift, t, ph, small, f, d, n) {
  if (!f) { const c = Math.cos(ang), s = Math.sin(ang); f = FX; d = DX; n = NZ; f[0] = c; f[1] = s; f[2] = 0; d[0] = -s; d[1] = c; d[2] = 0; }
  if (!(L > .005)) return;   // (a limb of no length would divide by zero)
  const f0 = f[0], f1 = f[1], f2 = f[2], d0 = d[0], d1 = d[1], d2 = d[2], n0 = n[0], n1 = n[1], n2 = n[2], seg = small ? 4 : 7;
  const Q = (lx, ly) => { const u = lx / L, v = ly + bend * u * u, z = lift(u); P(ox + f0 * lx + d0 * v + n0 * z, oy + f1 * lx + d1 * v + n1 * z, oz + f2 * lx + d2 * v + n2 * z); };
  Q(L * .5, 0); const front = S.Z > 0, O = front ? S.Af : S.Ab, Ln = front ? S.Kf : S.Kb, D = S.D;
  const kind = g.limb;
  if (kind === 'spine') {   // a needle: thin diamond, two barbs, a bead at the tip
    for (let side = 1; side >= -1; side -= 2) for (let i = 0; i <= 2; i++) { const u = side > 0 ? i / 2 : 1 - i / 2; Q(u * L, side * W * .28 * Math.sin(PI * Math.min(1, u * 1.6)) * (1 - u)); to(O, side > 0 && i === 0); }
    O.closePath();
    if (!small) for (const q of [.45, .7]) for (const sd of [-1, 1]) { Q(q * L, 0); D.moveTo(S.X, S.Y); Q((q - .1) * L, sd * W * .5); D.lineTo(S.X, S.Y); }
    Q(L, 0); S.dots.push(S.X, S.Y, S.k * .03);
  } else if (kind === 'claw') {   // a crescent that hooks round at the end
    const hk = u => W * 2.2 * u ** 2.4, pr = u => W * .75 * (1 - u) ** .7 * Math.min(1, u * 5);
    for (let side = 1; side >= -1; side -= 2) for (let i = 0; i <= seg; i++) { const u = (side > 0 ? i : seg - i) / seg; Q(u * L * (1 - .25 * u), hk(u) + side * pr(u)); to(O, side > 0 && i === 0); }
    O.closePath();
    for (let i = 0; i <= 4; i++) { const u = i / 4 * .85; Q(u * L * (1 - .25 * u), hk(u)); to(D, !i); }
    Q(L * .75, hk(1));
  } else if (kind === 'tendril') {
    for (let i = 0; i <= seg + 2; i++) { const u = i / (seg + 2); Q(u * L, W * .7 * u * Math.sin(u * 8 - t * 4 + ph)); to(Ln, !i); }
    if (!small) for (let i = 2; i <= seg; i += 2) { const u = i / (seg + 2); Q(u * L, W * .7 * u * Math.sin(u * 8 - t * 4 + ph)); S.dots.push(S.X, S.Y, S.k * .022); }
    Q(L, W * .7 * Math.sin(8 - t * 4 + ph));
  } else if (kind === 'plume') {
    for (let i = 0; i <= seg; i++) { Q(i / seg * L, 0); to(Ln, !i); }
    const nl = small ? 2 : 4;
    for (let j = 1; j <= nl; j++) {
      const u = j / (nl + 1), ll = L * .34 * (1 - u * .4), ww = ll * .26;
      for (const sd of [-1, 1]) {   // leaflets swept toward the tip
        const a = sd * (.75 + .1 * Math.sin(t * 2 + j + ph)), ca = Math.cos(a), sa = Math.sin(a);
        for (let side = 1; side >= -1; side -= 2) for (let i = 0; i <= 4; i++) {
          const q = (side > 0 ? i : 4 - i) / 4, w = side * ww * LEAFP(q);
          Q(u * L + ca * q * ll - sa * w, sa * q * ll + ca * w); to(O, side > 0 && i === 0);
        }
        O.closePath();
      }
    }
    Q(L, 0);
  } else {
    const prof = kind === 'paddle' ? PADP : LEAFP;
    for (let side = 1; side >= -1; side -= 2) for (let i = 0; i <= seg; i++) { const u = (side > 0 ? i : seg - i) / seg; Q(u * L, side * W * prof(u)); to(O, side > 0 && i === 0); }
    O.closePath();
    for (let i = 0; i <= 4; i++) { Q(i / 4 * L * .92, 0); to(D, !i); }
    if (kind === 'frond' && !small) for (let k = 1; k <= 3; k++) {
      const u = k / 4 * .85; for (const w of [-.85, .85]) { Q(u * L, 0); D.moveTo(S.X, S.Y); Q((u + .14) * L, w * W * prof(u + .14)); D.lineTo(S.X, S.Y); }
    }
    if (kind === 'paddle' && !small) { for (let i = 0; i <= 6; i++) { const u = .55 + .4 * i / 6; Q(u * L, W * .55 * Math.sin(i / 6 * PI) * (i % 2 ? 1 : -1)); to(D, !i); } }
    Q(L, 0);
  }
  // the tip
  const tx = S.X, ty = S.Y;
  if (kind === 'spine' || kind === 'claw') return;   // they end in their own point
  if (g.tip === 'bead' || kind === 'tendril') S.dots.push(tx, ty, S.k * .04);
  else if (g.tip === 'bud' && !small) { D.moveTo(tx + S.k * .05, ty); D.arc(tx, ty, S.k * .05, 0, TAU); S.dots.push(tx, ty, S.k * .02); }
  else if (g.tip === 'fork') for (const sd of [-1, 1]) { Q(L, 0); D.moveTo(S.X, S.Y); Q(L * 1.16, sd * L * .1); D.lineTo(S.X, S.Y); }
}
function circle(p, cx, cy, cz, rad, n = 24) { for (let i = 0; i <= n; i++) { const th = i / n * TAU; P(cx + Math.cos(th) * rad, cy + Math.sin(th) * rad, cz); to(p, !i); } }

function drawCore(g, t, beat, col, a, small) {
  const c0 = g.core0, D = S.D;
  if (g.core === 'crystal') { drawMesh(MESH.ico1, S.x, S.y, S.k * c0 * (1 + .1 * beat), S.m, mix(col, [255, 255, 255], .45), a, 1.3, .35); return; }
  circle(S.Of, 0, 0, 0, c0 * (1 + .08 * beat), small ? 14 : 24);
  if (g.core === 'dome') { circle(D, 0, 0, c0 * .5, c0 * .75, 18); if (!small) circle(D, 0, 0, c0 * .85, c0 * .4, 14); P(0, 0, c0); S.dots.push(S.X, S.Y, S.k * .035); }
  else if (g.core === 'ring') { circle(D, 0, 0, 0, c0 * .55, 18); for (let k = 0; k < 6; k++) { const th = k * TAU / 6 + t * .5; P(Math.cos(th) * c0 * .55, Math.sin(th) * c0 * .55, 0); D.moveTo(S.X, S.Y); P(Math.cos(th) * c0, Math.sin(th) * c0, 0); D.lineTo(S.X, S.Y); } }
  else { circle(D, 0, 0, c0 * .2, c0 * .45, 16); P(0, 0, c0 * .35); S.dots.push(S.X, S.Y, S.k * c0 * .2); }   // eye
}
function sats(g, t, small) {   // silica spicules on tipped orbits; the far ones dimmer
  for (let k = 0; k < g.sats; k++) {
    const inc = .4 + k * .47, node = k * 2.1, rad = 1.05 + .08 * (k % 3), u0 = t * (.5 + (k % 3) * .15) + k * 1.9;
    const ox = Math.cos(u0) * rad, oy = Math.sin(u0) * rad * Math.cos(inc), oz = Math.sin(u0) * rad * Math.sin(inc);
    P(ox * Math.cos(node) - oy * Math.sin(node), ox * Math.sin(node) + oy * Math.cos(node), oz);
    const cx = S.X, cy = S.Y, O = S.Z > 0 ? S.Of : S.Ob;
    if (small) { S.dots.push(cx, cy, S.k * .04); continue; }
    // a glass spicule: a long diamond that spins about its own axis, so its width breathes
    const sp = t * 2.2 + k * 1.7, ax = Math.cos(sp) * .1, ay = Math.sin(sp * .7 + k) * .1, w = .03 * (.4 + .6 * Math.abs(Math.cos(sp * 1.3)));
    const bx = ox * Math.cos(node) - oy * Math.sin(node), by = ox * Math.sin(node) + oy * Math.cos(node);
    P(bx + ax, by + ay, oz); const x1 = S.X, y1 = S.Y; P(bx - ax, by - ay, oz); const x2 = S.X, y2 = S.Y;
    const l = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / l * w * S.k, ny = (x2 - x1) / l * w * S.k;
    O.moveTo(x1, y1); O.lineTo(cx + nx, cy + ny); O.lineTo(x2, y2); O.lineTo(cx - nx, cy - ny); O.closePath();
    S.dots.push(cx, cy, S.k * .018);
  }
}
// the rare ones' extra crown of limbs: a whorl round the core, a crest along a swimmer's back,
// a circlet on top of a jelly's bell
// lite (the apex): fewer limbs, so its crown stays cheap on the canvas-2D fallback
function crown(g, t, small, lite = small) {
  const f = [0, 0, 0], d = [0, 0, 0], n = [0, 0, 0], L = .3, W = .07;
  const put = (ox, oy, oz, k) => limb(g, ox, oy, oz, 0, L, W, 0, u => .05 * Math.sin(t * 3 + k + u * 4) * u, t, k, small, f, d, n);
  if (g.plan === 'swimmer' || g.plan === 'chain' || g.plan === 'manta' || g.plan === 'shell' || g.plan === 'maw') {
    const sp = S.spine, N = sp.length - 1;
    for (let i = 2; i < N - 2; i += lite ? 3 : 2) { f[0] = -.35; f[1] = 0; f[2] = .94; d[0] = .94; d[1] = 0; d[2] = .35; n[0] = 0; n[1] = 1; n[2] = 0; put(sp[i][0], sp[i][1], sp[i][2] + S.wid(i / N) * .6, i); }
  } else if (g.plan === 'jelly') {
    const nj = lite ? 5 : 8;
    for (let k = 0; k < nj; k++) { const th = k * TAU / nj + t * .3, c = Math.cos(th), s = Math.sin(th); f[0] = .55; f[1] = .83 * c; f[2] = .83 * s; d[0] = 0; d[1] = -s; d[2] = c; n[0] = f[1] * d[2] - f[2] * d[1]; n[1] = f[2] * d[0] - f[0] * d[2]; n[2] = f[0] * d[1] - f[1] * d[0]; put(S.apex - .04, c * .08, s * .08, k); }
  } else {
    const m = lite ? 7 : 12, r0 = g.core0 * 1.05, cx = S.cx || 0;
    for (let k = 0; k < m; k++) { const th = k * TAU / m - t * .4, c = Math.cos(th), s = Math.sin(th); f[0] = c * .9; f[1] = s * .9; f[2] = .44; d[0] = -s; d[1] = c; d[2] = 0; n[0] = -c * .44; n[1] = -s * .44; n[2] = .9; put(cx + c * r0, s * r0, .04, k); }
  }
}
const PLAN = {
  // a bloom of limbs around a core that opens and closes like a heartbeat
  radial(g, t, h, sd, small) {
    const beat = .5 + .5 * Math.sin(t * g.beat + sd), open = g.open + (1 - g.open) * beat * beat;
    S.m = mat(g.tilt + .12 * Math.sin(t * .6 + sd), .25 * Math.sin(t * .45 + sd), h + PI / 2 + t * g.spin);
    for (let w = 0; w < (g.whorl ? 2 : 1); w++) {
      const L = g.len * (w ? .55 : 1), W = g.wid * (w ? .8 : 1), z0 = w ? .06 : 0, f = w ? .6 : 1;
      for (let k = 0; k < g.n; k++) {
        const ang = k * TAU / g.n + (w ? PI / g.n : 0) + .06 * Math.sin(t * .7 + k), r0 = g.core0 * .8;
        limb(g, Math.cos(ang) * r0, Math.sin(ang) * r0, z0, ang, L, W, g.bend * L, u => f * (1.1 - 1.5 * open) * u * u + .06 * Math.sin(t * 3 + k + u * 4) * u, t, k + sd, small);
      }
    }
    return beat;
  },
  // arms that fork and curl into a cup, each twig ending in a small limb
  branch(g, t, h, sd, small) {
    const curl = .5 + .5 * Math.sin(t * g.beat * .45 + sd), sum = [1, 1.68, 2.14][g.depth - 1] + .3, L0 = .9 / sum;
    S.m = mat(g.tilt * .9 + .2 * Math.sin(t * .33 + sd), .35 * Math.sin(t * .27 + sd), t * g.spin * .5 + h * .2);
    const lift = (u, v) => { const d = Math.hypot(u, v); return .65 * curl * d * d; };
    const arm = (u, v, ang, L, lvl, sgn, k) => {
      const bend = sgn * (.15 + .45 * curl) * (1 + lvl * .3);
      P(u, v, lift(u, v)); const Ln = S.Z > 0 ? S.Lf : S.Lb; Ln.moveTo(S.X, S.Y);
      for (let i = 1; i <= 3; i++) { ang += bend / 3 + .05 * Math.sin(t * 1.7 + lvl + k); u += Math.cos(ang) * L / 3; v += Math.sin(ang) * L / 3; P(u, v, lift(u, v)); Ln.lineTo(S.X, S.Y); }
      if (lvl + 1 < g.depth) for (const s of [-1, 1]) arm(u, v, ang + s * g.fork, L * .68, lvl + 1, s, k * 2 + (s > 0));
      else { const z = lift(u, v); limb(g, u, v, z, ang, L0 * .55, g.wid * L0 * 1.1, 0, q => .3 * curl * q, t, k + sd, small); }
    };
    for (let k = 0; k < g.n; k++) { const a0 = k * TAU / g.n; arm(Math.cos(a0) * g.core0 * .8, Math.sin(a0) * g.core0 * .8, a0, L0, 0, k % 2 ? 1 : -1, k); }
    return curl;
  },
  // a pulsing bell, nose first, trailing tendrils and frilled oral arms; it rolls as it swims
  jelly(g, t, h, sd, small) {
    const p = .5 + .5 * Math.sin(t * g.beat + sd), rb = .5 * (1 - .16 * p), ht = g.bellH * (1 + .25 * p), x0 = .1 + g.bellH * .2, D = S.D;
    S.m = mul3(mat(.45 + .15 * Math.sin(t * .5 + sd), .25 * Math.sin(t * .37 + sd), h), mat(t * g.spin * 1.5 + sd, 0, 0));
    const sc = th => g.lobes ? 1 + .07 * Math.abs(Math.sin(th * g.lobes / 2)) - .035 : 1;   // scalloped rim
    const bell = (phi, th) => { const rr = rb * Math.cos(phi) * (phi < .3 ? sc(th) : 1); P(x0 - .1 + ht * Math.sin(phi), rr * Math.cos(th), rr * Math.sin(th)); };
    S.apex = x0 - .1 + ht; const nm = small ? 4 : 7;
    for (let j = 0; j < nm; j++) { const th = j * TAU / nm; for (let i = 0; i <= 6; i++) { bell(i / 6 * PI / 2, th); to(D, !i); } }   // meridians
    for (const phi of small ? [0] : [0, .55, 1.05]) { for (let i = 0; i <= 28; i++) { bell(phi, i / 28 * TAU); to(phi ? D : S.Of, !i); } }
    if (!small) for (let k = 0; k < 12; k++) { const w = .5 + .5 * Math.sin(t * 3.4 - k * 1.05 + sd); bell(.04, k * TAU / 12 + t * .25); if (S.Z > -.15) S.lights.push(S.X, S.Y, S.k * (.01 + .022 * w)); }   // lights chasing round the rim
    for (let k = 0; k < g.n; k++) {   // tendrils from the rim, waving behind
      const th = k * TAU / g.n, cy = Math.cos(th) * rb, cz = Math.sin(th) * rb, Lt = g.len * 1.15;
      P(x0 - .1, cy, cz); const Ln = S.Z > 0 ? S.Kf : S.Kb; Ln.moveTo(S.X, S.Y);
      for (let i = 1; i <= (small ? 4 : 8); i++) { const u = i / (small ? 4 : 8), w = .1 * u * Math.sin(u * 7 - t * 3.5 + k); P(x0 - .1 - u * Lt, cy * (1 - .3 * u) + w * Math.cos(th + 1.6), cz * (1 - .3 * u) + w * Math.sin(th + 1.6)); Ln.lineTo(S.X, S.Y); }
      S.dots.push(S.X, S.Y, S.k * .02);
    }
    const na = g.limb === 'tendril' ? 0 : 3;
    for (let k = 0; k < na; k++) { const th = k * TAU / na + .5; limb(g, x0 - .1, Math.cos(th) * .06, Math.sin(th) * .06, PI + (k - 1) * .25, g.len * .7, g.wid * .7, g.bend * .3, u => (k - 1) * .25 * u + .08 * Math.sin(t * 2.5 + k + u * 5) * u, t, k + sd, small); }
    return p;
  },
  // limbs radiating in every direction from a core, like a seed head or an urchin; it tumbles slowly
  sphere(g, t, h, sd, small) {
    const beat = .5 + .5 * Math.sin(t * g.beat + sd), n = small ? Math.min(g.n, 9) : g.n, GA = PI * (3 - Math.sqrt(5));
    S.m = mat(t * .3 * (g.spin + .5) + sd, t * .23 + sd * 2, t * .1);
    const f = [0, 0, 0], d = [0, 0, 0], nn = [0, 0, 0];
    for (let k = 0; k < n; k++) {
      const y = 1 - 2 * (k + .5) / n, rad = Math.sqrt(1 - y * y), th = k * GA;
      f[0] = Math.cos(th) * rad; f[1] = y; f[2] = Math.sin(th) * rad;
      // side vector: perpendicular to f, turned a little per limb so the blades fan
      let ax = -f[2], az = f[0], al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
      const tw = k * 1.3, ux = f[1] * az, uy = f[2] * ax - f[0] * az, uz = -f[1] * ax;
      d[0] = ax * Math.cos(tw) + ux * Math.sin(tw); d[1] = uy * Math.sin(tw); d[2] = az * Math.cos(tw) + uz * Math.sin(tw);
      nn[0] = f[1] * d[2] - f[2] * d[1]; nn[1] = f[2] * d[0] - f[0] * d[2]; nn[2] = f[0] * d[1] - f[1] * d[0];
      const r0 = g.core0 * .85, L = g.len * (.85 + .3 * beat * (k % 2));
      limb(g, f[0] * r0, f[1] * r0, f[2] * r0, 0, L, g.wid * .8, g.bend * .5, u => .12 * Math.sin(t * 2 + k + u * 3) * u, t, k + sd, small, f, d, nn);
    }
    return beat;
  },
  // a segmented crawler: a string of beads that ripples, a pair of legs on each, feelers in front
  chain(g, t, h, sd, small) {
    S.m = mul3(mat(.42 + .1 * Math.sin(t * .5 + sd), .12 * Math.sin(t * .4 + sd), h), mat(.2 * Math.sin(t * .7 + sd), 0, 0));
    const N = small ? Math.min(g.segs, 5) : g.segs, ph = t * g.wave * 1.3 + sd, O = S.Of, D = S.D, sp = [];
    for (let i = 0; i < N; i++) { const s = i / (N - 1); sp.push([.78 - 1.56 * s, g.amp * .9 * Math.sin(g.wave * s * 2.6 - ph) * (.3 + .7 * s), .04 * Math.sin(g.wave * s * 2.6 - ph + 1.3)]); }
    const rad = i => g.body * .62 * (1 - .45 * i / (N - 1)) * (i ? 1 : 1.2);
    S.spine = sp; S.wid = s => rad(Math.round(s * (N - 1)));
    for (let i = 0; i < N; i++) P(...sp[i]), to(D, !i);   // the thread through them
    for (let i = N - 1; i >= 0; i--) {   // beads, tail first so the head sits on top
      const [x, y, z] = sp[i], r0 = rad(i); circle(O, x, y, z, r0, small ? 10 : 16);
      if (!small) circle(D, x, y, z + r0 * .3, r0 * .55, 10);
      if (i === 0) continue;
      if (small && i % 2) continue;
      const a = Math.atan2(sp[i - 1][1] - y, sp[i - 1][0] - x), walk = .22 * Math.sin(t * 6 + i * 1.4 + sd);
      for (const s of [-1, 1]) limb(g, x + Math.cos(a + s * PI / 2) * r0 * .8, y + Math.sin(a + s * PI / 2) * r0 * .8, z, a + s * (PI / 2 + .45 + walk * s), g.len * .34 * (1 - .25 * i / N), g.wid * .55, s * g.bend * .2, u => .12 * u * Math.sin(t * 6 + i + s), t, i * 2 + (s > 0) + sd, small);
    }
    const [hx, hy, hz] = sp[0];
    for (const s of [-1, 1]) {   // feelers
      P(hx + rad(0) * .8, hy + s * rad(0) * .4, hz); const Ln = S.Z > 0 ? S.Kf : S.Kb; Ln.moveTo(S.X, S.Y);
      for (let i = 1; i <= (small ? 3 : 6); i++) { const u = i / (small ? 3 : 6); P(hx + rad(0) * .8 + u * g.len * .55, hy + s * (rad(0) * .4 + u * .22) + .05 * Math.sin(t * 4 + u * 5 + s), hz + .1 * u); Ln.lineTo(S.X, S.Y); }
      S.dots.push(S.X, S.Y, S.k * .03);
    }
    for (const s of [-1, 1]) { P(hx + rad(0) * .45, hy + s * rad(0) * .45, hz + .06); S.dots.push(S.X, S.Y, S.k * .03); }
    return .5 + .5 * Math.sin(ph);
  },
  // a coiled shell (a logarithmic spiral with chambers) and a fringe of tentacles at its mouth
  shell(g, t, h, sd, small) {
    S.m = mul3(mat(.3 + .08 * Math.sin(t * .5 + sd), .22 * Math.sin(t * .35 + sd), h + PI), mat(.12 * Math.sin(t * .6 + sd), 0, 0));
    const th1 = g.coil * TAU, R1 = .7, b = Math.log(R1 / .035) / th1, rr = th => R1 * Math.exp(b * (th - th1)), cx = .08, O = S.Of, D = S.D, n = small ? 40 : 90;
    const at = (th, k = 1, z = 0) => P(cx + Math.cos(th - th1) * rr(th) * k, Math.sin(th - th1) * rr(th) * k, z);
    for (let i = 0; i <= n; i++) { at(i / n * th1); to(O, !i); }   // the outer curve, centre to mouth
    for (let i = n; i >= 0; i--) { const th = Math.max(0, i / n * th1 - TAU); at(th); to(O, false); }   // back along the inner whorl
    O.closePath();
    const sp = []; for (let i = 0; i <= 10; i++) { const th = th1 - TAU * .75 + i / 10 * TAU * .75; at(th, .97, .06); sp.push([cx + Math.cos(th - th1) * rr(th) * .97, Math.sin(th - th1) * rr(th) * .97, .06]); }
    S.spine = sp; S.wid = () => .05;
    if (!small) {
      for (let i = 0; i <= 10; i++) { at(th1 - TAU * .75 + i / 10 * TAU * .75, .97, .06); to(D, !i); }   // keel
      for (let k = 1; k < 9; k++) {   // chamber walls, curving back
        const th = th1 - k * TAU / 7; if (th < TAU) break;
        for (let i = 0; i <= 4; i++) { const u = i / 4, tt = th - u * .25; P(cx + Math.cos(tt - th1) * (rr(th - TAU) + (rr(th) - rr(th - TAU)) * u), Math.sin(tt - th1) * (rr(th - TAU) + (rr(th) - rr(th - TAU)) * u), 0); to(D, !i); }
      }
    }
    // the mouth: the gap between the last whorl (xo) and the one inside it (xi); the shell grows toward +y there,
    // so the opening faces +y and the tentacles come out of it that way (2026-12-02, Bob: "tentacles should be
    // coming out of the shells")
    const xi = cx + rr(th1 - TAU), xo = cx + R1, mx = (xi + xo) / 2, hw = (xo - xi) / 2, beat = .5 + .5 * Math.sin(t * g.beat + sd), m = small ? Math.min(g.n, 4) : g.n;
    for (let i = 0; i <= (small ? 10 : 18); i++) { const th = i / (small ? 10 : 18) * TAU; P(mx + Math.cos(th) * hw, .01, Math.sin(th) * hw * .55); to(D, !i); }   // the lip of the opening
    for (let k = 0; k < m; k++) {   // tentacles out of the opening, fanned, in front and behind
      const u = m > 1 ? k / (m - 1) : .5, a = PI / 2 + (u - .5) * 1.1 + .1 * Math.sin(t * 1.3 + k);
      limb(g, mx + (u - .5) * hw * 1.3, .02, (k % 2 ? .5 : -.5) * hw * .5, a, g.len * (.55 + .2 * beat) * (1 - .3 * Math.abs(u - .5)), g.wid * .6, g.bend * .4, q => .15 * Math.sin(t * 3 + k + q * 4) * q, t, k + sd, small);
    }
    P(xo - hw * .35, .07, .06); S.dots.push(S.X, S.Y, S.k * .035);   // eye, at the outer edge of the mouth
    return beat;
  },
  // a sea-lily: roots, a swaying jointed stem, and a cup of arms at the top that opens and closes
  stalk(g, t, h, sd, small) {
    S.m = mul3(mat(.35 + .1 * Math.sin(t * .4 + sd), .2 * Math.sin(t * .3 + sd), h), mat(.3 * Math.sin(t * .5 + sd), 0, 0));
    const N = small ? 6 : 12, sw = .1 + .06 * Math.sin(t * .8 + sd), x0 = -.9, x1 = -.9 + g.stem * 1.15, D = S.D, sp = [];
    for (let i = 0; i <= N; i++) { const s = i / N; sp.push([x0 + (x1 - x0) * s, sw * Math.sin(s * 2.2 + t * 1.1 + sd) * s, .05 * Math.sin(s * 3 + t + sd) * s]); }
    for (const o of [-.025, .025]) for (let i = 0; i <= N; i++) { P(sp[i][0], sp[i][1] + o, sp[i][2]); to(S.Lf, !i); }
    if (!small) for (let i = 1; i < N; i += 2) { circle(D, sp[i][0], sp[i][1], sp[i][2], .04, 8); const w = .5 + .5 * Math.sin(t * 3 - i * .9 + sd); P(...sp[i]); S.lights.push(S.X, S.Y, S.k * (.008 + .016 * w)); }   // joints, a light climbing them
    for (let k = 0; k < 4; k++) {   // holdfast roots
      const a = PI + (k - 1.5) * .45; P(x0, 0, 0); D.moveTo(S.X, S.Y);
      for (let i = 1; i <= 3; i++) { const u = i / 3; P(x0 + Math.cos(a) * u * .18, Math.sin(a) * u * .18 + .02 * Math.sin(k * 3 + u * 4), 0); D.lineTo(S.X, S.Y); }
    }
    const [cxx, cy, cz] = sp[N]; S.cx = cxx;
    circle(S.Of, cxx, cy, cz, g.core0 * .7, small ? 10 : 18);   // the cup
    if (!small) circle(D, cxx + .04, cy, cz, g.core0 * .45, 12);
    const beat = .5 + .5 * Math.sin(t * g.beat * .8 + sd), op = .35 + .55 * beat, f = [0, 0, 0], d = [0, 0, 0], nn = [0, 0, 0];
    for (let k = 0; k < g.n; k++) {   // arms round the rim, a cone that opens
      const ph = k * TAU / g.n + t * .2, c = Math.cos(ph), s = Math.sin(ph);
      f[0] = Math.cos(op); f[1] = Math.sin(op) * c; f[2] = Math.sin(op) * s; d[0] = 0; d[1] = -s; d[2] = c;
      nn[0] = f[1] * d[2] - f[2] * d[1]; nn[1] = f[2] * d[0] - f[0] * d[2]; nn[2] = f[0] * d[1] - f[1] * d[0];
      limb(g, cxx, cy + c * g.core0 * .6, cz + s * g.core0 * .6, 0, g.len * .62, g.wid * .7, 0, u => -.25 * (1 - beat) * u * u + .05 * Math.sin(t * 2 + k + u * 4) * u, t, k + sd, small, f, d, nn);
    }
    return beat;
  },
  // a radiolarian: a latticed glass sphere with pores, long spines through it, a core inside
  cage(g, t, h, sd, small) {
    S.m = mat(t * .18 + sd, t * .13 + sd * 2, t * .06 + h * .2);
    const R1 = .5, D = S.D, nl = small ? 2 : g.lat, nm = small ? 5 : 8 + g.lat;
    P(0, 0, 0); S.Of.moveTo(S.X + R1 * S.k, S.Y); S.Of.arc(S.X, S.Y, R1 * S.k, 0, TAU);   // the outline faces you
    for (let j = 1; j <= nl; j++) {   // latitude rings
      const la = -PI / 2 + j * PI / (nl + 1), y = Math.sin(la) * R1, rr = Math.cos(la) * R1;
      for (let i = 0; i <= 20; i++) { const th = i / 20 * TAU; P(Math.cos(th) * rr, y, Math.sin(th) * rr); to(D, !i); }
    }
    for (let j = 0; j < nm; j++) {   // meridians, with a pore where they cross the rings
      const th = j * PI / nm; for (let i = 0; i <= 12; i++) { const la = -PI / 2 + i / 12 * PI; P(Math.cos(th) * Math.cos(la) * R1, Math.sin(la) * R1, Math.sin(th) * Math.cos(la) * R1); to(D, !i); }
      if (!small) for (let k = 1; k <= nl; k++) { const la = -PI / 2 + k * PI / (nl + 1); P(Math.cos(th) * Math.cos(la) * R1, Math.sin(la) * R1, Math.sin(th) * Math.cos(la) * R1); if (S.Z > 0) S.dots.push(S.X, S.Y, S.k * .012); }
    }
    const GA = PI * (3 - Math.sqrt(5)), n = small ? Math.min(g.n, 6) : g.n, beat = .5 + .5 * Math.sin(t * g.beat + sd), f = [0, 0, 0], d = [0, 0, 0], nn = [0, 0, 0];
    for (let k = 0; k < n; k++) {   // spines; every third ends in one of its limbs
      const y = 1 - 2 * (k + .5) / n, rad = Math.sqrt(1 - y * y), th = k * GA, L = g.len * (.75 + .25 * (k % 2)) * (1 + .06 * beat);
      f[0] = Math.cos(th) * rad; f[1] = y; f[2] = Math.sin(th) * rad;
      P(f[0] * R1 * .2, f[1] * R1 * .2, f[2] * R1 * .2); const Ln = S.Z > 0 ? S.Kf : S.Kb; Ln.moveTo(S.X, S.Y);
      P(f[0] * (R1 + L * .55), f[1] * (R1 + L * .55), f[2] * (R1 + L * .55)); Ln.lineTo(S.X, S.Y);
      if (k % 3) { S.dots.push(S.X, S.Y, S.k * .022); continue; }
      let ax = -f[2], az = f[0], al = Math.hypot(ax, az) || 1; ax /= al; az /= al; d[0] = ax; d[1] = 0; d[2] = az;
      nn[0] = f[1] * d[2] - f[2] * d[1]; nn[1] = f[2] * d[0] - f[0] * d[2]; nn[2] = f[0] * d[1] - f[1] * d[0];
      const o = R1 + L * .55; limb(g, f[0] * o, f[1] * o, f[2] * o, 0, L * .4, g.wid * .55, 0, u => .08 * Math.sin(t * 2 + k + u * 3) * u, t, k + sd, small, f, d, nn);
    }
    return beat;
  },
  // a ray: broad wings that flap in a slow wave, ribs through them, head lobes and a whip tail
  manta(g, t, h, sd, small) {
    S.m = mul3(mat(.55 + .1 * Math.sin(t * .4 + sd), .1 * Math.sin(t * .35 + sd), h), mat(.1 * Math.sin(t * .5 + sd), 0, 0));
    const flap = Math.sin(t * g.beat * 1.2 + sd), span = g.span, O = S.Of, D = S.D, n = small ? 6 : 12;
    const wz = (y, u) => flap * .3 * (Math.abs(y) / span) ** 1.6 + .04 * Math.sin(t * 3 + u * 4);
    // rounded leading edge out to tips swept back, a trailing edge that curves forward between tip and tail
    const lead = (s, u) => [.42 - .6 * u * u - .08 * u, s * span * Math.sin(u * PI / 2)], trail = (s, u) => [-.26 - .1 * u + .2 * Math.sin(PI * u) * (1 - u * .4), s * (span * (1 - u) ** 1.25 + .05 * u)];
    for (const s of [1, -1]) {
      for (let i = 0; i <= n; i++) { const u = i / n, [x, y] = lead(s, s > 0 ? u : 1 - u); P(x, y, wz(y, u)); to(O, s > 0 && i === 0); }
      if (s > 0) for (let i = 0; i <= n; i++) { const u = i / n, [x, y] = trail(1, u); P(x, y, wz(y, u)); to(O, false); }
      else for (let i = n; i >= 0; i--) { const u = i / n, [x, y] = trail(-1, u); P(x, y, wz(y, u)); to(O, false); }
    }
    O.closePath();
    const sp = []; for (let i = 0; i <= 8; i++) { const x = .4 - i / 8 * .78; sp.push([x, 0, .05]); } S.spine = sp; S.wid = () => .06;
    for (let i = 0; i <= 8; i++) { P(...sp[i]); to(D, !i); }
    if (!small) for (const s of [-1, 1]) for (const [u, k] of [[.42, .07], [.72, .05]]) {   // eyespots on each wing, a light in each (2026-12-02)
      const [lx, ly] = lead(s, u), ex = lx - .16 - .05 * u, ey = ly * .62, ez = wz(ey, u); circle(S.Af, ex, ey, ez, k, 14); circle(S.D, ex, ey, ez, k * .5, 10); P(ex, ey, ez + .01); S.lights.push(S.X, S.Y, S.k * k * .35);
    }
    if (!small) for (const s of [-1, 1]) for (let k = 1; k <= g.ribs; k++) {   // ribs from the spine into each wing
      const u = k / (g.ribs + 1), [lx, ly] = lead(s, u * .95 + .05), x0 = .25 - u * .5;
      P(x0, 0, .03); D.moveTo(S.X, S.Y); P((x0 + lx) / 2, ly * .55, wz(ly * .55, u)); D.lineTo(S.X, S.Y); P(lx - .03, ly * .97, wz(ly, u)); D.lineTo(S.X, S.Y);
    }
    P(-.38, 0, .02); const Ln = S.Kf; Ln.moveTo(S.X, S.Y);   // the whip tail
    for (let i = 1; i <= (small ? 4 : 10); i++) { const u = i / (small ? 4 : 10); P(-.38 - u * .7, .08 * Math.sin(u * 5 - t * 4 + sd) * u, .03); Ln.lineTo(S.X, S.Y); }
    S.dots.push(S.X, S.Y, S.k * .025);
    for (const s of [-1, 1]) limb(g, .4, s * .08, .02, s * .35, g.len * .3, g.wid * .5, -s * .05, u => .06 * Math.sin(t * 3 + s + u * 3) * u, t, s + sd, small);   // head lobes
    for (const s of [-1, 1]) { P(.3, s * .1, .07); S.dots.push(S.X, S.Y, S.k * .03); }
    return .5 + .5 * flap;
  },
  // a trumpet maw (after the stentor, a trumpet-shaped protist that sucks its food in): a flared funnel with a
  // spiral groove, a crown of teeth curving in round the rim, swirls drawn down the throat, tendrils at the foot
  // (2026-12-02, Bob: "add a third devourer shape")
  maw(g, t, h, sd, small) {
    S.m = mul3(mat(.55 + .1 * Math.sin(t * .45 + sd), .22 * Math.sin(t * .33 + sd), h), mat(.3 * Math.sin(t * .5 + sd), 0, 0));
    const beat = .5 + .5 * Math.sin(t * g.beat + sd), xm = .42, xt = -.85, N = small ? 6 : 12, O = S.Of, D = S.D;
    const rho = s => .05 + .44 * s ** 2.1 * (1 + .1 * beat * s ** 4), X = s => xt + (xm - xt) * s, bow = s => .06 * Math.sin(s * 3 + t * .9 + sd) * (1 - s);
    // the outline: up one flank and back down the other, closed (then the rim as its own ring)
    for (let i = 0; i <= N; i++) { const s = i / N; P(X(s), bow(s) + rho(s), 0); to(O, i === 0); }
    for (let i = N; i >= 0; i--) { const s = i / N; P(X(s), bow(s) - rho(s), 0); to(O, false); }
    O.closePath();
    const rim = rho(1), nr = small ? 16 : 28;
    for (let i = 0; i <= nr; i++) { const th = i / nr * TAU; P(xm, bow(1) + Math.cos(th) * rim, Math.sin(th) * rim); to(O, !i); }
    if (!small) {
      for (const s of [.35, .6, .8]) for (let i = 0; i <= 16; i++) { const th = i / 16 * TAU; P(X(s), bow(s) + Math.cos(th) * rho(s), Math.sin(th) * rho(s)); to(D, !i); }   // rings
      for (let i = 0; i <= 18; i++) { const s = i / 18, th = s * 9 + t * .6; P(X(s), bow(s) + Math.cos(th) * rho(s), Math.sin(th) * rho(s)); to(D, !i); }   // the spiral groove
      for (let k = 0; k < 6; k++) {   // swirls drawn down the throat
        for (let i = 0; i <= 6; i++) { const u = i / 6, th = k * TAU / 6 - t * 2.2 + u * 2.4, rr = rim * (1 - .8 * u); P(xm - u * .22, bow(1) + Math.cos(th) * rr, Math.sin(th) * rr); to(D, !i); }
      }
    }
    circle(D, xm - .2, bow(1), 0, rim * .22, 12);   // the throat
    const sp = []; for (let i = 0; i <= 10; i++) { const s = .25 + i / 10 * .7; sp.push([X(s), bow(s), rho(s) * .95]); } S.spine = sp; S.wid = () => .04;
    const m = small ? Math.min(g.n, 7) : g.n, f = [0, 0, 0], d = [0, 0, 0], nn = [0, 0, 0], inK = .5 + .4 * beat;
    for (let k = 0; k < m; k++) {   // teeth: from the rim, forward and curling in
      const th = k * TAU / m + .15 * Math.sin(t * .8), c = Math.cos(th), s = Math.sin(th);
      f[0] = Math.cos(inK); f[1] = -Math.sin(inK) * c; f[2] = -Math.sin(inK) * s; d[0] = 0; d[1] = -s; d[2] = c;
      nn[0] = f[1] * d[2] - f[2] * d[1]; nn[1] = f[2] * d[0] - f[0] * d[2]; nn[2] = f[0] * d[1] - f[1] * d[0];
      limb(g, xm, bow(1) + c * rim, s * rim, 0, g.len * .42, g.wid * .55, 0, u => .06 * Math.sin(t * 3 + k + u * 3) * u, t, k + sd, small, f, d, nn);
    }
    for (let k = 0; k < 3; k++) {   // tendrils at the foot
      P(xt, bow(0), 0); const Ln = S.Kf; Ln.moveTo(S.X, S.Y);
      for (let i = 1; i <= (small ? 3 : 6); i++) { const u = i / (small ? 3 : 6), a = PI + (k - 1) * .5; P(xt + Math.cos(a) * u * .22, bow(0) + Math.sin(a) * u * .22 + .03 * Math.sin(t * 3 + k + u * 5), .02 * k); Ln.lineTo(S.X, S.Y); }
      S.dots.push(S.X, S.Y, S.k * .022);
    }
    return beat;
  },
  // a tapering ribbon body swimming in a wave, with paired fins and a fan of tail limbs
  swimmer(g, t, h, sd, small) {
    S.m = mul3(mat(.35 + .1 * Math.sin(t * .5 + sd), .15 * Math.sin(t * .4 + sd), h), mat(.35 * Math.sin(t * .8 + sd), 0, 0));
    const N = small ? 8 : 14, sp = [], ph = t * g.wave * 1.6 + sd;
    for (let i = 0; i <= N; i++) { const s = i / N; sp.push([.75 - 1.6 * s, g.amp * s ** 1.5 * Math.sin(g.wave * s * 3 - ph), .06 * Math.sin(g.wave * s * 3 - ph + 1.2) * s]); }
    const ang = i => { const a = sp[Math.max(0, i - 1)], b = sp[Math.min(N, i + 1)]; return Math.atan2(b[1] - a[1], b[0] - a[0]); };
    S.spine = sp; S.wid = s => g.body * Math.sin(PI * (.06 + .9 * s)) ** .7 * (1 - .45 * s);
    const wid = s => g.body * Math.sin(PI * (.06 + .9 * s)) ** .7 * (1 - .45 * s);
    const O = S.Of, D = S.D;
    for (let sd2 = 1; sd2 >= -1; sd2 -= 2) for (let j = 0; j <= N; j++) {
      const i = sd2 > 0 ? j : N - j, a = ang(i) + PI / 2, w = sd2 * wid(i / N);   // ang points tail-ward, so +90° is a side
      P(sp[i][0] + Math.cos(a) * w, sp[i][1] + Math.sin(a) * w, sp[i][2]); to(O, sd2 > 0 && j === 0);
    }
    O.closePath();
    for (let i = 0; i <= N; i++) { P(sp[i][0], sp[i][1], sp[i][2] + wid(i / N) * .5); to(D, !i); }   // spine ridge
    if (!small) for (let i = 2; i < N; i += 2) {   // bands that arch over the back, so it reads as round
      const a = ang(i) + PI / 2, w = wid(i / N);
      for (let q = 0; q <= 4; q++) { const th = q / 4 * PI, ww = Math.cos(th) * w; P(sp[i][0] + Math.cos(a) * ww, sp[i][1] + Math.sin(a) * ww, sp[i][2] + Math.sin(th) * w * .7); to(D, !q); }
    }
    for (let j = 0; j < g.n; j++) {   // paired fins, swept back
      const i = Math.round(N * (.16 + j * .45 / g.n)), a = ang(i), w = wid(i / N), flap = .3 * Math.sin(t * g.beat * 2 + j + sd);
      for (const sd2 of [-1, 1]) limb(g, sp[i][0] + Math.cos(a + PI / 2) * w * sd2, sp[i][1] + Math.sin(a + PI / 2) * w * sd2, sp[i][2], a + sd2 * 1.05, g.len * .72 * Math.max(.35, 1 - .2 * j), g.wid * 1.1, -sd2 * g.bend * .3, u => sd2 * flap * u * u, t, j * 2 + (sd2 > 0) + sd, small);
    }
    for (let k = 0; k < g.tail; k++) { const a = ang(N) + (k - (g.tail - 1) / 2) * .42; limb(g, sp[N][0], sp[N][1], sp[N][2], a, g.len * .42, g.wid * .8, 0, u => .1 * Math.sin(t * 3 + k) * u, t, 20 + k + sd, small); }
    for (const sd2 of [-1, 1]) { const a = ang(1) + PI / 2; P(sp[1][0] + Math.cos(a) * g.body * .45 * sd2, sp[1][1] + Math.sin(a) * g.body * .45 * sd2, sp[1][2] + .05); S.dots.push(S.X, S.Y, S.k * .035); }
    return .5 + .5 * Math.sin(ph);
  },
};

// photophores (2026-12-02, Bob: "make our assets even more beautiful"): a wave of light that runs down the
// spine of the long plans (swimmer, crawler, shell keel, ray, trumpet) or round the core of the radial ones;
// jellies light their rim and sea-lilies their stem in their own plan. Large sizes only.
function lights(g, t, sd) {
  const L = S.lights, sp = S.spine;
  if (sp) {
    const N = sp.length - 1;
    for (let i = 1; i < N; i += 2) { const w = .5 + .5 * Math.sin(t * 3.2 - i * .8 + sd); P(sp[i][0], sp[i][1], sp[i][2] + (S.wid ? S.wid(i / N) * .3 : 0)); if (S.Z > -.25) L.push(S.X, S.Y, S.k * (.008 + .02 * w)); }
  } else if (g.plan !== 'jelly' && g.plan !== 'stalk') {
    const n = 9, rad = g.core0 * (g.plan === 'cage' ? 1.25 : 1.3);
    for (let k = 0; k < n; k++) { const th = k * TAU / n + t * .35, w = .5 + .5 * Math.sin(t * 3 - k * 1.4 + sd); P(Math.cos(th) * rad, Math.sin(th) * rad, .03); L.push(S.X, S.Y, S.k * (.008 + .018 * w)); }
  }
}
// dots (tips, beads, lights) as one path and one fill on the canvas-2D fallback; the GPU draws each circle as a
// single exact quad, so there they stay one by one
function drawDots(ctx, d, LW, k = 1) {
  if (!ctx.newPath) {
    let p = null;
    for (let i = 0; i < d.length; i += 3) if (d[i + 2] / LW > .5) { p = p || new Path2D(); p.moveTo(d[i] + d[i + 2] * k, d[i + 1]); p.arc(d[i], d[i + 1], d[i + 2] * k, 0, TAU); }
    if (p) ctx.fill(p);
    return;
  }
  for (let i = 0; i < d.length; i += 3) if (d[i + 2] / LW > .5) { ctx.beginPath(); ctx.arc(d[i], d[i + 1], d[i + 2] * k, 0, TAU); ctx.fill(); }
}
// the limbs' colour: the body's, turned toward its tip colour, so a creature reads in two tones (body → limbs → tips)
// the limbs' colour: the body's hue turned 35-60° (which way is the genome's), saturated, so a creature reads in
// two tones, body → limbs → tips. An apex turns toward ember instead. Cached per genome without writing into it
// (genomes are saved in the specimen book).
const LC = new WeakMap();
function turn(c, deg, sat) {
  const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  let h = 0; if (d > 1e-6) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  const s2 = Math.max(sat, d < 1e-6 ? 0 : d / (1 - Math.abs(2 * l - 1))), H = (((h * 60 + deg) % 360) + 360) % 360 / 30, L = clamp(l, .55, .72), A = s2 * Math.min(L, 1 - L);
  const f = n => { const k = (n + H) % 12; return 255 * (L - A * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
}
export const limbCol = g => { let c = LC.get(g); if (!c || c.k !== g.col) { c = g.apex ? bright(mix(g.col, [255, 196, 120], .3)) : bright(turn(g.col, (g.seed & 1 ? 1 : -1) * (35 + (g.seed >>> 3) % 26), .7)); c.k = g.col; LC.set(g, c); } return c; };

// ------------------------------------------------------------------ tissue
// (2026-12-11, Bob picked D3 "TISSUE" of four detail concepts, test/detail.html): close up, a body is packed with
// small cells, each with a nucleus, smaller toward the edge. A field of cells per genome (cached, never written into
// it) turns with the heading, drifts a little and keeps the cells whose centre is inside the body's own front
// outline (S.Of): isPointInPath on canvas 2D (a clip cost ~4× as much on CPU raster), our own test on the GPU's
// VPath. It fades in from TIS_A to TIS_B px, so play size stays clean and hunters, the apex, the book and the run card get it.
const TS = new WeakMap(), TIS_A = 40, TIS_B = 90, TIS_SP = .15, TIS_R = 1.15;
function tissueField(g) {
  let f = TS.get(g); if (f) return f;
  const rnd = rng((g.seed ^ 0x7155e) | 0), out = [], n = Math.ceil(TIS_R / TIS_SP) + 1;
  for (let row = -n; row <= n; row++) for (let c = -n; c <= n; c++) {
    const u = (c + (row & 1) * .5 + (rnd() - .5) * .35) * TIS_SP, v = (row + (rnd() - .5) * .35) * TIS_SP * .87, d = Math.hypot(u, v);
    if (d > TIS_R) continue;
    out.push(u, v, TIS_SP * .5 * (.62 + .38 * (1 - d / TIS_R)) * (.85 + .3 * rnd()), .72 + .2 * rnd(), rnd() * PI, rnd() * TAU);
  }
  f = new Float32Array(out); TS.set(g, f); return f;
}
function inV(p, x, y) {   // inside any one subpath of a GPU path (even-odd per subpath)
  const q = p.p, subs = p.subs;
  for (let s = 0; s < subs.length; s++) {
    const i0 = subs[s], i1 = s + 1 < subs.length ? subs[s + 1] : p.n; let c = false;
    for (let i = i0, j = i1 - 2; i < i1; j = i, i += 2) { const yi = q[i + 1], yj = q[j + 1]; if ((yi > y) !== (yj > y) && x < (q[j] - q[i]) * (y - yi) / (yj - yi) + q[i]) c = !c; }
    if (c) return true;
  }
  return false;
}
function tissue(g, x, y, r, t, h, col, a) {
  const ctx = R.ctx, LW = R.LW, k = clamp((r / LW - TIS_A) / (TIS_B - TIS_A), 0, 1) * a * (g.apex ? .8 : 1);
  if (k <= .01) return;
  const f = tissueField(g), c = Math.cos(h), s = Math.sin(h), gpu = !!ctx.newPath, wall = newPath(), nuc = newPath();
  const O = S.Of, M = !gpu && ctx.getTransform ? ctx.getTransform() : null;   // canvas 2D: isPointInPath takes device pixels
  const inside = O.subs ? (px, py) => inV(O, px, py) : M && ctx.isPointInPath ? (px, py) => ctx.isPointInPath(O, M.a * px + M.c * py + M.e, M.b * px + M.d * py + M.f) : () => true;
  const pb = .5 + .5 * Math.sin(t * g.beat + g.seed), dx = .02 * Math.sin(t * .4), dy = .02 * Math.cos(t * .33);
  for (let i = 0; i < f.length; i += 6) {
    const u = f[i] + dx, v = f[i + 1] + dy, px = x + (u * c - v * s) * r, py = y + (u * s + v * c) * r;
    if (!inside(px, py)) continue;
    const rr = f[i + 2] * r, rot = f[i + 4] + h, nr = rr * (.2 + .05 * pb), nx = px + Math.cos(f[i + 5]) * rr * .18, ny = py + Math.sin(f[i + 5]) * rr * .18;
    wall.moveTo(px + Math.cos(rot) * rr, py + Math.sin(rot) * rr); wall.ellipse(px, py, rr, rr * f[i + 3], rot, 0, TAU);
    nuc.moveTo(nx + nr, ny); nuc.arc(nx, ny, nr, 0, TAU);
  }
  ctx.lineWidth = .8 * LW; ctx.strokeStyle = rgba(mix(col, [255, 255, 255], .3), .5 * k); ctx.stroke(wall);
  ctx.fillStyle = rgba(mix(col, [255, 255, 255], .6), .65 * k); ctx.fill(nuc);
}

// drawn like drawForm: (x,y) centre, r radius, heading h, seed per individual, tint/tk for the hunt flash
export function drawSpecies(g, x, y, r, t, h, seed, a = 1, tint = null, tk = 0) {
  if (a <= .01) return;
  const ctx = R.ctx, LW = R.LW, small = r / LW < 26, sd = seed * 1.7;
  tk = Math.min(1, tk);   // (a boss winding up can ask for more than a full tint)
  const col = tint ? mix(g.col, tint, tk) : g.col, tipc = tint ? mix(g.tipc, tint, tk) : g.tipc, pale = mix(col, [255, 255, 255], .45);
  const lc = tint ? mix(limbCol(g), tint, tk) : limbCol(g);
  S.x = x; S.y = y; S.k = r; S.dots.length = 0; S.lights.length = 0; S.cx = 0; S.spine = null; S.wid = null;
  S.Ob = newPath(); S.Of = newPath(); S.Lb = newPath(); S.Lf = newPath(); S.Ab = newPath(); S.Af = newPath(); S.Kb = newPath(); S.Kf = newPath(); S.D = newPath();
  // the apex is drawn clean (2026-12-03, Bob: "don't like the glass look on the boss"): no aura (boss.js gives it its red
  // halo), no glass highlight, no photophores (they read as more weak points), only lines and a faint flat fill
  const clean = g.apex;
  if (r / LW > 10 && !clean) {   // the aura, breathing with the creature's own beat
    const pb = .5 + .5 * Math.sin(t * g.beat + sd), rr = r * (1.16 + .08 * pb);
    const gr = ctx.createRadialGradient(x, y, r * .05, x, y, rr);
    gr.addColorStop(0, rgba(pale, (.13 + .06 * pb) * a)); gr.addColorStop(.5, rgba(mix(col, lc, .5), .06 * a)); gr.addColorStop(1, rgba(lc, 0));
    ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(x, y, rr, 0, TAU); ctx.fill();
  }
  const beat = PLAN[g.plan](g, t, h, sd, small);
  if (g.sats) sats(g, t, small);
  if (g.rare || g.apex) crown(g, t, small, small || g.apex);
  if (!small && !clean) lights(g, t, sd);
  // far half first, dimmer
  if (!small) { ctx.fillStyle = rgba(col, .05 * a); ctx.fill(S.Ob); ctx.fillStyle = rgba(lc, .05 * a); ctx.fill(S.Ab); }   // (at play size this fill is invisible: skipped, it pays for the extras)
  ctx.lineWidth = 1.2 * LW;
  ctx.strokeStyle = rgba(col, .45 * a); ctx.stroke(S.Ob); ctx.stroke(S.Lb);
  ctx.strokeStyle = rgba(lc, .42 * a); ctx.stroke(S.Ab); ctx.stroke(S.Kb);
  if (g.plan === 'radial' || g.plan === 'branch' || g.plan === 'sphere' || g.plan === 'cage') drawCore(g, t, beat, col, a, small);
  if (clean) ctx.fillStyle = rgba(col, .06 * a);
  else if (r / LW < 40) ctx.fillStyle = rgba(col, .1 * a);
  else {   // a glass body: lit from the upper left, clearing toward its rim
    const gl = ctx.createRadialGradient(x - r * .22, y - r * .28, r * .04, x, y, r * .95);
    gl.addColorStop(0, rgba(pale, .24 * a)); gl.addColorStop(.6, rgba(col, .09 * a)); gl.addColorStop(1, rgba(col, .03 * a));
    ctx.fillStyle = gl;
  }
  ctx.fill(S.Of);
  ctx.fillStyle = rgba(lc, .1 * a); ctx.fill(S.Af);
  if (!small && !R.noTissue) tissue(g, x, y, r, t, h, col, a);   // (R.noTissue: test pages, for before/after)
  if (!small) { const k = clean ? .5 : 1; ctx.lineWidth = 5 * LW * k; ctx.strokeStyle = rgba(col, .15 * a); ctx.stroke(S.Of); ctx.strokeStyle = rgba(lc, .13 * a); ctx.stroke(S.Af); }   // (the apex: a tighter glow, so its lines stay sharp)
  if (g.rare) {   // golden halo that shimmers, and sparks circling it
    const gold = [255, 222, 140], sh = .5 + .5 * Math.sin(t * 2.6 + sd);
    ctx.strokeStyle = rgba(gold, (.05 + .06 * sh) * a); ctx.lineWidth = (small ? 4 : 7) * LW; ctx.stroke(S.Of); ctx.stroke(S.Lf); ctx.stroke(S.Af);
    for (let k = 0; k < 5; k++) { const th = t * .9 + k * TAU / 5, rr = r * (1.2 + .06 * Math.sin(t * 3 + k)); S.dots.push(x + Math.cos(th) * rr, y + Math.sin(th) * rr * .8, r * .035 * (.6 + .4 * Math.sin(t * 5 + k * 2))); }
  }
  ctx.lineWidth = 1.5 * LW;
  ctx.strokeStyle = rgba(col, .95 * a); ctx.stroke(S.Of); ctx.stroke(S.Lf);
  ctx.strokeStyle = rgba(lc, .92 * a); ctx.stroke(S.Af); ctx.stroke(S.Kf);
  ctx.strokeStyle = rgba(pale, .5 * a); ctx.lineWidth = LW; ctx.stroke(S.D);
  ctx.fillStyle = rgba(tipc, (.65 + .35 * beat) * a); drawDots(ctx, S.dots, LW);
  if (S.lights.length) { ctx.fillStyle = rgba(mix(tipc, [255, 255, 255], .4), .9 * a); drawDots(ctx, S.lights, LW); }
}
HOOK.species = drawSpecies;   // so drawForm can draw a generated 'you' (FORMS[i] = [{ gen: genome }])

// ------------------------------------------------------------------ lineage: what you ate, worn on you
// (2026-12-02, Bob: "your creature becomes your story") Each trait (src/lineage.js) is a mirrored pair of one
// limb, in the colour of the species it came from, at an anatomical slot round your body: jaws in front, horns,
// spines on the back, fins at the sides, hips, a trailing tail. Slot: [angle from your heading, length, width].
export const TRAIT_SLOT = { jaw: [.55, .62, .9], horn: [.24, .95, .6], back: [1.1, .55, .7], fin: [1.62, .78, 1.05], hip: [2.3, .66, .9], tail: [2.84, 1.05, .7] };
// tr: { limb, col, tipc, rare, slot, born }; k: growth 0..1 per trait from born (now = the clock born is on)
export function drawTraits(traits, x, y, r, t, h, a = 1, now = t) {
  if (!traits || !traits.length || a <= .01) return;
  const ctx = R.ctx, LW = R.LW, small = r / LW < 18;
  S.x = x; S.y = y; S.k = r; S.m = mat(.32 + .06 * Math.sin(t * .5), .1 * Math.sin(t * .37), h);
  for (let i = 0; i < traits.length; i++) {
    const tr = traits[i], sl = TRAIT_SLOT[tr.slot]; if (!sl) continue;
    const age = now - (tr.born ?? -9), grow = age >= 1 ? 1 : age <= 0 ? 0 : 1 - (1 - age) ** 3 * Math.cos(age * 7);   // pops out, with a little overshoot
    if (grow <= .02) continue;
    const g = { limb: tr.limb === 'wing' ? 'leaf' : tr.limb, tip: tr.rare ? 'bead' : (tr.tip || 'bead') };
    S.dots.length = 0; S.Ob = S.Ab = newPath(); S.Of = S.Af = newPath(); S.Lb = S.Kb = newPath(); S.Lf = S.Kf = newPath(); S.D = newPath();
    const L = sl[1] * grow * (tr.limb === 'wing' ? 1.15 : 1), W = .2 * sl[2] * (tr.limb === 'wing' ? 1.9 : 1) * grow, wob = .08 * Math.sin(t * 2.2 + i * 1.7);
    for (const s of [1, -1]) {
      const ang = s * (sl[0] + wob), r0 = .55, ox = Math.cos(ang) * r0, oy = Math.sin(ang) * r0;
      // claws hook in toward your mouth; everything else sweeps back a little
      const w = tr.limb === 'claw' ? -s * W : s * W, bend = tr.limb === 'claw' ? 0 : -s * .12 * L;
      limb(g, ox, oy, 0, ang, L, w, bend, u => .14 * Math.sin(t * 2.6 + i + s + u * 3) * u, t, i * 2 + (s > 0 ? 1 : 0), small);
    }
    const col = tr.col, pale = mix(col, [255, 255, 255], .45), tipc = tr.rare ? [255, 228, 150] : tr.tipc;
    ctx.fillStyle = rgba(col, .05 * a); ctx.fill(S.Ob);
    ctx.strokeStyle = rgba(col, .45 * a); ctx.lineWidth = 1.2 * LW; ctx.stroke(S.Ob); ctx.stroke(S.Lb);
    ctx.fillStyle = rgba(col, .1 * a); ctx.fill(S.Of);
    if (tr.rare) { ctx.strokeStyle = rgba([255, 222, 140], (.08 + .05 * Math.sin(t * 2.6 + i)) * a); ctx.lineWidth = 6 * LW; ctx.stroke(S.Of); ctx.stroke(S.Lf); }
    ctx.strokeStyle = rgba(col, .95 * a); ctx.lineWidth = 1.5 * LW; ctx.stroke(S.Of); ctx.stroke(S.Lf);
    ctx.strokeStyle = rgba(pale, .5 * a); ctx.lineWidth = LW; ctx.stroke(S.D);
    const d = S.dots; ctx.fillStyle = rgba(tipc, .85 * a);
    drawDots(ctx, d, LW, 1.2);
  }
}
// the creature you became gets a name: genus from the run, epithet from what it wears most
export function lineageName(seed, traits) {
  const r = rng(seed ^ 0x11ea9e), i1 = r() * SYL.length | 0, i2 = r() * SYL.length | 0, ie = r() * END.length | 0;
  const n = {}; let top = null; for (const tr of traits) { const k = tr.limb === 'wing' ? 'paddle' : tr.limb; n[k] = (n[k] || 0) + 1; if (!top || n[k] > n[top]) top = k; }
  return (genus(i1, i2, ie) + ' ' + (top ? EPL[top] : 'nuda')).toUpperCase();
}

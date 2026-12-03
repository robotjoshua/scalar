// Scale generator. The 14 hand-made scales run QUARK → GALAXY; past GALAXY the run keeps going
// larger, into scales grown from the run's seed (same seed, same scales, so Continue brings them back).
// One seed makes a whole scale: name and size, a palette, what you look like (a generated organism
// or a recoloured wireframe body), food, recipe pieces, terrain, weapon, boss, music, and usually
// one LAW: a rule of that reality that changes how you move or eat.
// Generated scales are appended to the same tables the hand-made ones live in (TIERS, CURVE, HZ,
// WEAPONS, FORMS, BOSS_NAMES, PIECE, Mus.scales), so the rest of the game reads them by index as usual.
import { PIECE, FORMS, SPECIAL_ENEMY, TIERS, NT, CURVE, HZ, WEAPONS, BOSS_NAMES, harden } from '../data.js';
import { makeSpecies, hash } from '../render/species.js';
import { Mus } from '../audio/music.js';

const rng = s => () => { s = s + 0x6D2B79F5 | 0; let q = Math.imul(s ^ s >>> 15, 1 | s); q = q + Math.imul(q ^ q >>> 7, 61 | q) ^ q; return ((q ^ q >>> 14) >>> 0) / 4294967296; };
// hue in degrees, s and l 0..1 → [r, g, b]
const hsl = (h, s, l) => {
  h = (((h % 360) + 360) % 360) / 30;
  const a = s * Math.min(l, 1 - l), f = n => { const k = (n + h) % 12; return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
};

// the rules a generated reality can have (game.js applies them; see TIERS[i].law)
export const LAWS = {
  heavy: { name: 'HEAVY', line: 'BIG THINGS PULL YOU IN' },
  tide: { name: 'TIDES', line: 'THE CURRENTS ARE STRONG' },
  drift: { name: 'DRIFT', line: 'YOU GLIDE  ·  HARD TO STOP' },
  shy: { name: 'SHY FOOD', line: 'FOOD RUNS FROM YOU' },
};
const LAWK = Object.keys(LAWS);

// the first three past GALAXY are real; after that, reality gets its own names
const FIXED = [['CLUSTER', 23], ['COSMIC WEB', 25], ['UNIVERSE', 26]];
export const PRE = ['HYPER', 'META', 'NULL', 'OUTER', 'DEEP', 'PARA', 'OMNI', 'XENO', 'PROTO', 'ULTRA', 'TWIN', 'FOLDED', 'SILENT', 'BURNING'];
export const ROOT = ['FOAM', 'BRANE', 'VEIL', 'LOOM', 'STRAND', 'HALO', 'MANIFOLD', 'BULK', 'SHEAF', 'FLUX', 'CHORUS', 'WEFT', 'SPINDLE', 'MIRROR', 'ECHO', 'REEF', 'CANOPY', 'DOMAIN'];
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹', sup = n => String(n).split('').map(c => SUP[+c]).join('');
// fused names only while short and the seam reads (no OUTERREEF, ULTRAECHO, METAOMNI)
const VOW = /[AEIOU]/, fuses = (p, q) => (p + q).length <= 9 && p.at(-1) !== q[0] && !(VOW.test(p.at(-1)) && VOW.test(q[0]));
const roman = n => { let o = ''; for (const [v, c] of [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]) while (n >= v) { o += c; n -= v; } return o; };
const BOSSW = ['ARCHITECT', 'HUNGER', 'WARDEN', 'SOURCE', 'HERALD', 'ENGINE', 'CHOIR', 'TIDEMAKER', 'FIRST EYE', 'WEAVER', 'UNMAKER', 'MOTHER'];
const WADJ = ['HOLLOW', 'SILENT', 'FOLDED', 'BRIGHT', 'TWIN', 'NULL', 'WILD', 'DEEP', 'GLASS', 'SLOW'];
const ARCH = ['spawner', 'chaser', 'turret', 'devourer'];
const HZK = ['zap', 'drain', 'slow', 'wall', 'pull', 'rock'];
// hand-drawn piece shapes a generated piece can borrow (one of each look)
const PAINTS = ['qr', 'p', 'e', 'C', 'a0', 'a1', 'a2', 'a3', 'chan', 'pump', 'motor', 'skin', 'musc', 'bot', 'egg', 'leaf', 'shard', 'node', 'coil', 'glyph', 'cloud', 'bolt', 'rock', 'crys', 'gas', 'sunlet'];
// hand-made wireframe bodies a generated "you" can be built on (nucleus, atom, xenobot, swarm, planet, galaxy, black hole)
const BODIES = [FORMS[1], FORMS[2], FORMS[5], FORMS[6], FORMS[11], FORMS[13], SPECIAL_ENEMY[13]];

let SEED = 1, names = new Set(), exp = 21, lastBoss = null, lastLaw = null, recent = { p: [], q: [], b: [], w: [] };
// what was just used stays out for a few scales: the first pick from a list that isn't in `last` (no extra dice, so
// everything else a seed grows stays the same). 2026-12-02, test/sweep.mjs: 12 scales had THE ARCHITECT, THE HUNGER,
// THE MOTHER and THE WEAVER twice each, three ... CHORUS and three HOLLOW weapons.
const fresh = (list, v, last, keep) => { let i = list.indexOf(v); for (let n = 0; n < list.length && last.includes(list[i]); n++) i = (i + 1) % list.length; v = list[i]; last.push(v); if (last.length > keep) last.shift(); return v; };

// a new run: drop the last run's generated scales and grow from this seed
export function resetGen(seed) {
  SEED = (seed >>> 0) || 1;
  for (const A of [TIERS, CURVE, HZ, WEAPONS, FORMS, BOSS_NAMES, Mus.scales]) A.length = NT;
  for (const k in PIECE) if (k.startsWith('x:')) delete PIECE[k];
  names = new Set(); exp = 21; lastBoss = TIERS[NT - 1].boss; lastLaw = null; recent = { p: [], q: [], b: [], w: [] };
}
// make sure scales up to i exist (they are grown in order, so each depends only on the seed and its index)
export function ensureScale(i) { while (TIERS.length <= i) grow(); }
export const isGen = ti => ti >= NT;

function grow() {
  const i = TIERS.length, k = i - NT, r = rng(hash(SEED, i, 7177)), pick = a => a[r() * a.length | 0], rr = (a, b) => a + r() * (b - a);
  // name and size
  let name;
  if (k < FIXED.length) [name, exp] = FIXED[k];
  else {
    for (let n = 0; n < 40; n++) { const p = fresh(PRE, pick(PRE), recent.p.slice(), 3), q = fresh(ROOT, pick(ROOT), recent.q.slice(), 5); name = r() < .5 && fuses(p, q) ? p + q : p + ' ' + q; if (!names.has(name)) break; }   // (fused only while it stays readable)
    // ~250 names in all: deep runs (past ~200 scales) run out, so a name that comes round again is the next of its line
    { const w = name.split(' '); if (w.length > 1) { recent.p.push(w[0]); recent.q.push(w[1]); } else { const p = PRE.find(p => name.startsWith(p)); recent.p.push(p); recent.q.push(name.slice(p.length)); } if (recent.p.length > 3) recent.p.shift(); if (recent.q.length > 5) recent.q.shift(); }
    if (names.has(name)) { let n = 2; while (names.has(name + ' ' + roman(n))) n++; name += ' ' + roman(n); }
    exp += 2 + (r() * 5 | 0);
  }
  names.add(name);
  // palette: one hue for the scale, food across the wheel, pieces either side of it
  const hue = rr(0, 360), col = hsl(hue, .85, .64), food = hsl(hue + rr(140, 220), .7, .8);
  const pc = [hsl(hue + 45, .85, .66), hsl(hue - 55, .85, .68), hsl(hue + 170, .75, .72)];
  // the law of this reality (never the same twice in a row; the first scale past GALAXY has none)
  let law = null;
  if (k > 0 && r() < .85) { law = pick(LAWK); if (law === lastLaw) law = LAWK[(LAWK.indexOf(law) + 1) % LAWK.length]; }
  lastLaw = law;
  // recipe pieces: 2 or 3 kinds, each a borrowed shape in a new colour
  const np = r() < .55 ? 2 : 3, pool = PAINTS.slice(), keys = [];
  for (let j = 0; j < np; j++) {
    const src = pool.splice(r() * pool.length | 0, 1)[0], key = `x:${i}:${j}`;
    PIECE[key] = { ...PIECE[src], col: pc[j], paint: src }; keys.push(key);
  }
  const cnt = np === 2 ? pick([[3, 2], [2, 2], [2, 3]]) : pick([[1, 1, 1], [2, 1, 1], [2, 2, 1]]);
  const base = keys.flatMap((kk, j) => Array(cnt[j]).fill(kk)), ordered = r() < .15;
  const recipe = ordered ? () => Array.from({ length: base.length }, () => keys[Math.random() * np | 0]) : () => base.slice();
  let boss = pick(ARCH); if (boss === lastBoss) boss = ARCH[(ARCH.indexOf(boss) + 1 + (r() * 3 | 0)) % 4];
  if (boss === 'spawner' && law === 'tide') boss = lastBoss === 'devourer' ? 'turret' : 'devourer';   // its brood scatters in strong currents: too slow a fight
  lastBoss = boss;
  TIERS.push({ name, scale: `10${sup(exp)} m`, col, food, pieces: keys, recipe, ordered, boss, gravity: law === 'heavy', law, foodK: r() * 14 | 0, bossK: .7, gen: true });   // bossK: boss health (loop 2 bosses run long)

  // difficulty: a gentle climb, a peak every fourth scale and a breather after it
  // (BEYOND is loop 2 or later, which already adds +6 goal, +1 hunter and faster enemies)
  const peak = k % 4 === 3, rest = k > 0 && k % 4 === 0, d = Math.min(k, 10);
  CURVE.push(harden({ goal: 34 + 2 * Math.min(k, 6) + (peak ? 6 : 0) - (rest ? 4 : 0), ne: 6 + (peak ? 2 : 0) - (rest ? 1 : 0), lo: 4.5, hi: 14 + d + (peak ? 4 : 0),
    spd: (.86 + .012 * d) * (peak ? 1.1 : 1) * (rest ? .92 : 1), lunge: peak ? 2.4 : 2.1, cd: peak ? 3.2 : 3.9, grav: 1, prey: rest || k === 0 ? 2 : 1, peak: peak ? 1 : 0 }, i, .5));

  // terrain
  const hk = pick(HZK);
  HZ.push({ kind: hk, n: hk === 'rock' ? 8 : hk === 'pull' ? 3 : 5, col: hsl(hue + rr(-80, 80), .8, .66), pulse: hk === 'drain' && r() < .5, move: hk === 'drain' && r() < .4, core: hk === 'pull' && r() < .3 });

  // weapon: one of the hand-made ones, retuned and recoloured
  const tw = WEAPONS[r() * NT | 0];
  WEAPONS.push({ ...tw, snd: WEAPONS.indexOf(tw), name: fresh(WADJ, pick(WADJ), recent.w, 4) + ' ' + tw.name.split(' ').pop(), rate: tw.rate * rr(.9, 1.1), cols: tw.cols.map((c, j) => j ? hsl(hue + 120 * j, .7, .76) : hsl(hue + 15, .9, .72)) });
  BOSS_NAMES.push('THE ' + fresh(BOSSW, pick(BOSSW), recent.b, 8));

  // what you look like here: a generated organism, or a hand-made body recoloured (sometimes with an orbit)
  if (r() < .65) {
    const g = makeSpecies(hash(SEED, i, 99), i - 1);   // (leans to TIERS[i].col, this scale's colour)
    g.rare = false; g.col = col; g.tipc = hsl(hue + 180, .7, .84);
    FORMS.push([{ gen: g }]);
  } else {
    const cs = [col, hsl(hue + 35, .75, .72), hsl(hue - 35, .7, .76)];
    const f = pick(BODIES).map((L, j) => ({ ...L, col: cs[j % 3] }));
    if (r() < .5) f.push({ mesh: 'orbits', col: hsl(hue + 180, .6, .8), k: 1.05, fill: 0, a: .5 });
    FORMS.push(f);
  }

  // music: one of the hand-made scores, in a new key, mode, tempo and chord walk
  const S = Mus.scales, M = Mus.modes, tm = S[r() * NT | 0];
  S.push({ ...tm, name, root: 38 + (r() * 14 | 0), bpm: Math.round(tm.bpm * rr(.85, 1.12)), mode: M[pick(Object.keys(M))],
    prog: [0, pick([-2, -3, -4, -5, 2, 3, 5]), pick([-2, -3, -4, 2, 4, 5]), pick([0, -2, 2, -5, 5])] });
}

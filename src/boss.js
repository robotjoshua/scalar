// Bosses are apex predators: the biggest thing at each scale. One arrives partway through the level
// (the stage keeps going around it) and you finish the scale by outgrowing it and eating it.
// SHED (2026-12-02, Bob picked direction A): it arrives ARRIVE_K × your size with three weak points. Breaking one
// tears a chunk off its body: it drops a notch (CHUNK_K × your arrival mass) and the chunk flies out as big food
// (G.chunk). Whoever eats the chunk grows; it can win its chunks back. A ring on it shows your size and a red
// band how much bigger it still is (drawSize). Once it fits inside the ring it is prey: it stops attacking and
// flees (ph 'flee').
// Four archetypes, one per scale (TIERS[i].boss), rotated across the 14 scales, each with its own twist on
// how you make it shed (2026-12-02, Bob: "add the per-archetype twists"):
//   chaser: bait it into the wall (a lunge that reaches the wall slams it: stunned, and a weak point cracks);
//   spawner: its brood are its chunks (every brood you eat hurts the vent it came from);
//   turret: overheat (right after its beams fire, the emitters glow white-hot and take WEAK_HOT x damage);
//   devourer: choke it (while it inhales, shots into its body choke it and hurt its weakest point).
//   SPAWNER  births brood you must eat before it outgrows you; its vents open after each birth.
//   CHASER   winds up, lunges along a lane you can see; its weak points are on its back.
//   TURRET   stands still and sweeps rotating beams with gaps; break the emitters to kill the beams.
//   DEVOURER races you for food: it shrinks when hit and grows back when it feeds.
// Every boss keeps the shared weak-point list (pts) and the HUD health bar (sum of hp).
// game.js hands in G: live getters for the state this module reads, plus hit/burst/ring/eR.
import { TAU, PI, ARENA, R0, rnd, clamp, ease, angDiff, rgba, mix } from './util.js';
import { COL, TIERS, HARD } from './data.js';
import { MESH, mat } from './geom/meshes.js';
import { R, drawForm, drawMesh } from './render/forms.js';
import { apexBody } from './render/species.js';
import { teeth } from './access.js';
import { Mus } from './audio/music.js';

export const KIND_NAME = { spawner: 'SPAWNER', chaser: 'CHASER', turret: 'TURRET', devourer: 'DEVOURER' };
export const HINT = {   // one line each (2026-12-05: a dash into an open weak point bites it, game.js biteWeak)
  spawner: 'EAT ITS BROOD  ·  DASH INTO THE OPEN VENTS TO BITE',
  chaser: 'BAIT IT INTO THE WALL  ·  DASH INTO ITS BACK TO BITE',
  turret: 'SLIP THE BEAMS  ·  BITE OR SHOOT THE EMITTERS WHILE THEY GLOW',
  devourer: 'SHOOT IT WHILE IT INHALES  ·  DASH IN TO BITE',
};
// sizes, all × your mass when it arrives: it comes in at ARRIVE_K, each broken weak point takes CHUNK_K off it,
// a chunk is worth CHUNK_FOOD to you (before GROW); hits can't shrink you below FLOOR_K
// (2026-12-02, Bob: "make the apex bigger on screen": ARRIVE_K 2 -> 3, so it came in 1.7x your width, not 1.4x; then "a little bigger": 3.6, 1.9x)
// (2026-12-05, Bob: "when the boss appears they much larger and center of focus": 5, 2.2x your width; game.js arrival shot)
export const ARRIVE_K = 5, NPTS = 3, CHUNK_K = (ARRIVE_K - .5) / NPTS, CHUNK_FOOD = .4, FLOOR_K = .6;   // fully broken: .5, edible even from your floor
export const FED_K = .15;   // what it can put back on by eating hunters
// growth limit (2026-12-03, Bob: "you have to shoot the boss instead of swimming away getting bigger and then eating
// it ... we should eat it too, but just have a growth limit"): while it is alive you can't grow past CAP_K × your
// arrival mass. It only fits inside that once all three weak points are broken (two broken: 1.53 + what it has eaten,
// so you'd need 1.79), so you have to shoot it down before you can eat it. Chunks still heal you up to the cap.
export const CAP_K = 1.5;
const HPK = { spawner: 1.4, chaser: 1.7, turret: 1.8, devourer: 1.8 };     // × the old per-point hp
const HP_K = .5;
export const WEAK_HOT = 2.5, HOT_T = 1.8, CRACK_K = .6, BROOD_K = .34, CHOKE_K = 1.2;   // twist strengths (see the header)
// how hard a hit on a weak point lands right now (turret: white-hot emitters)
export const weakK = b => b && b.kind === 'turret' && b.hot > 0 ? WEAK_HOT : 1;
// one weak point left: shots into its body count against it (at LAST_K), so the last one can be finished from any
// side; before, its own body soaked up every shot from the wrong side (an ORGANISM turret could hold out for a minute)
export const LAST_K = .7;
export const lastPoint = b => { let q = null, n = 0; for (const p of b.pts) if (p.hp > 0) { q = p; n++; } return n === 1 ? q : null; };
const weakest = b => { let q = null; for (const p of b.pts) if (p.hp > 0 && (!q || p.hp < q.hp)) q = p; return q; };
// devourer twist: a shot into its body while it inhales chokes it (true if it did)
export function choke(G, b, dmg) {
  if (b.kind !== 'devourer' || b.ph !== 'inhale' || b.prey) return false;
  const q = weakest(b); if (!q) return false;
  b.choke = .3; G.hitWeak(q, dmg * CHOKE_K); return true;
}
// distance along a heading until it would hit the arena wall
function wallT(b, a) { const ux = Math.cos(a), uy = Math.sin(a), pu = b.x * ux + b.y * uy, L = ARENA - b.r * .5, c = b.x * b.x + b.y * b.y - L * L; return -pu + Math.sqrt(Math.max(0, pu * pu - c)); }   // shed (2026-12-02): a break every ~6-10 s, so the three notches are the fight's beats
// spawner: seconds gestating (vents shut) and open after each birth; turret: seconds its beams fire
const GEST = b => Math.max(2.2, 2.8 - .3 * b.L), OPEN_T = 6, FIRE_T = 3.4;
const hyp = Math.hypot;
const LUNGE_T = .5;
// the chaser's wind-up before it charges, the lane locked and shown (2026-12-10, Bob, after playing the harder pass:
// "boss has a little bit more of a delay before charge": 1.2 s. It was 1.1, and .95 since that day's apexPace)
const WIND_T = 1.2, windT = b => Math.max(.85, WIND_T - .15 * Math.max(0, b.L - 1));
const lungeT = G => LUNGE_T / (G.assist ? G.assist.lunge : 1);   // ASSIST (src/access.js): the same lane, covered more slowly

export const bossKind = ti => TIERS[ti].boss || 'chaser';

// ------------------------------------------------------------------ spawn
export function makeBoss(G, land) {
  const P = G.P, ti = G.tier, kind = bossKind(ti), L = TIERS[ti].gen ? 0 : Math.min(3, G.loop - 1), S = P.r / R0;   // generated scales fight like loop 1: fun, not a slog
  const mMax = P.mass * ARRIVE_K, r = R0 * Math.sqrt(mMax);
  // it comes in from just off screen along the screen's long axis (beside you in landscape), towards the arena centre
  const d = r + P.r * (kind === 'turret' ? 5 : 6.5), lim = ARENA - r * (kind === 'turret' ? 1.25 : .7);
  let best = null;
  for (const base of land ? [P.x > 0 ? PI : 0, P.x > 0 ? 0 : PI] : [P.y > 0 ? -PI / 2 : PI / 2, P.y > 0 ? PI / 2 : -PI / 2]) {
    const a = base + rnd(-.3, .3);
    let x = P.x + Math.cos(a) * d, y = P.y + Math.sin(a) * d;
    const rr = hyp(x, y); if (rr > lim) { x *= lim / rr; y *= lim / rr; }
    const gap = hyp(x - P.x, y - P.y);
    if (!best || gap > best.gap) best = { x, y, gap };
    if (gap > r + P.r * 1.8) break;
  }
  const n = NPTS;   // three weak points, three chunks: the ring shows a notch for each
  // generated scales (past GALAXY) keep their bosses short: GALAXY-level health at most, scaled by bossK
  const hp = 10 * (1 + .3 * L) * (1 + Math.min(ti, 13) * .06) * HPK[kind] * (kind === 'turret' ? 4 / n : 1) * (TIERS[ti].bossK || 1) * HP_K * HARD.apexHp;
  const pts = Array.from({ length: n }, (_, i) => ({ a: kind === 'chaser' ? (n > 1 ? (i / (n - 1) - .5) * 1.25 : 0) : i * TAU / n, hp, max: hp, hitT: 0 }));
  return {
    kind, x: best.x, y: best.y, vx: 0, vy: 0, r, r0: r, h: Math.atan2(P.y - best.y, P.x - best.x), t: 0, born: 0, seed: rnd(0, 9),
    body: [{ gen: apexBody(ti, kind) }],   // its own body, not the scale's hunter
    mass: mMax, mMax, a0: P.mass, extra: 0, fedM: 0, floor: P.mass * FLOOR_K, ceil: P.mass * CAP_K, prey: false, snap: 0, shed: 0, hits: 0, regain: 0,
    pts, S, L: Math.min(3, L + (TIERS[ti].gen ? 0 : HARD.apexPace)), ph: 'intro',   // (its tempo runs a loop-level up: data.js HARD.apexPace; its health above uses the real loop; generated scales keep loop 1's tempo)
     pt: 0, fired: 0, rot: rnd(0, TAU), spin: 1, trail: [], gulp: 0, flinch: 0, fed: 0, tgt: null, retarget: 0,
  };
}

// ------------------------------------------------------------------ weak points
export function wpPos(b, p) {
  if (b.kind === 'chaser') { const a = b.h + PI + p.a; return [b.x + Math.cos(a) * b.r * .9, b.y + Math.sin(a) * b.r * .9]; }
  if (b.kind === 'turret') { const a = b.rot + p.a; return [b.x + Math.cos(a) * b.r * 1.06, b.y + Math.sin(a) * b.r * 1.06]; }
  if (b.kind === 'spawner') { const a = p.a + b.rot; return [b.x + Math.cos(a) * b.r * .96, b.y + Math.sin(a) * b.r * .96]; }
  return [b.x + Math.cos(p.a + b.t * .38) * b.r * .92, b.y + Math.sin(p.a + b.t * .38) * b.r * .92];
}
export const wpR = b => b.kind === 'turret' ? b.r * .2 : b.r * .17;
// can a hit coming from (sx, sy) land on this weak point?
export function wpOpen(b, p, sx, sy) {
  if (p.hp > 0 && b.pts.every(q => q === p || q.hp <= 0)) return true;   // the last one left is exposed from every side
  if (b.kind === 'spawner') return b.ph === 'open';
  if (b.kind === 'chaser' || b.kind === 'turret') {   // on the shell, facing out: hittable from their own half of the arena
    const [px, py] = wpPos(b, p);
    const ax = sx - b.x, ay = sy - b.y, qx = px - b.x, qy = py - b.y;
    return ax * qx + ay * qy > (b.kind === 'turret' ? -.35 : 0) * hyp(ax, ay) * hyp(qx, qy);   // a turret's emitters: from a wider angle
  }
  return true;
}
export function onWeakHit(G, b, p) {
  b.flinch = .18;
  if (p.hp <= 0 && b.kind === 'turret') {   // its beam dies with it
    const [px, py] = wpPos(b, p);
    G.ring({ x: px, y: py, r: wpR(b), t: 0, dur: .9, col: COL.danger, blast: b.r * 1.4 });
  }
}

// ------------------------------------------------------------------ update
function shoot(G, b, x, y, a, k = 1, life = 5) {
  const sp = 230 * HARD.bullet * b.S ** .35 * (1 + .12 * b.L) * k * (G.assist ? G.assist.bullet : 1), r = 10 * b.S ** .5;   // (ASSIST slows them)
  G.bBullets.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r, life });
}
const live = b => b.pts.filter(p => p.hp > 0);
export const broken = b => b.pts.reduce((n, p) => n + (p.hp <= 0), 0);
// a weak point broke: a chunk of its body tears off and flies out, away from it
export function shed(G, b, p) {
  const [px, py] = wpPos(b, p), a = Math.atan2(py - b.y, px - b.x) + rnd(-.35, .35);
  b.snap = .35; b.shed++; b.flinch = .3;
  G.chunk({ x: px, y: py, a, sp: 520 * b.S ** .35, m: b.a0 * CHUNK_FOOD, own: 'it' });
  G.ring({ x: b.x, y: b.y, r: b.r, t: 0, dur: .7, col: COL.wht, blast: b.r * .5 });
}

export function updateBoss(G, b, dt) {
  const P = G.P;
  b.t += dt; b.pt += dt; b.born = Math.min(1, b.born + dt);
  b.gulp = Math.max(0, b.gulp - dt); b.flinch = Math.max(0, b.flinch - dt); b.hot = Math.max(0, (b.hot || 0) - dt); b.choke = Math.max(0, (b.choke || 0) - dt);
  for (const p of b.pts) p.hitT = Math.max(0, p.hitT - dt);
  // its size: a notch off for every broken weak point, plus whatever it has eaten back
  b.snap = Math.max(0, b.snap - dt);
  if (broken(b) === b.pts.length) b.extra = 0;   // all three gone: spent, it can't put anything back on
  b.mass = Math.max(b.a0 * .5, b.mMax - b.a0 * CHUNK_K * broken(b) + b.extra);
  b.r += (R0 * Math.sqrt(b.mass) - b.r) * (1 - Math.exp(-dt * (b.snap > 0 ? 14 : 3)));   // a break snaps it down
  const dx = P.x - b.x, dy = P.y - b.y, d = hyp(dx, dy) || 1;
  // outgrown: it stops attacking and runs; if it grows back past you, it starts over
  const prey = P.r > b.r * 1.08;
  if (prey !== b.prey) { b.prey = prey; b.ph = prey ? 'flee' : 'intro'; b.pt = 0; b.fired = 0; }
  b.regain = Math.max(0, b.regain - dt);
  if (prey) flee(G, b, dt, dx, dy); else UPDATE[b.kind](G, b, dt, dx, dy, d);
  const lim = ARENA - b.r * (b.kind === 'turret' ? 1.1 : .5), rr = hyp(b.x, b.y);
  if (rr > lim) {
    b.x *= lim / rr; b.y *= lim / rr;
    slam(G, b);
  }
}
// a chaser lunging into the arena's edge: stunned, back wide open (membrane and stone walls no longer touch the apex, 2026-12-10)
export function slam(G, b) {
  if (b.kind !== 'chaser' || b.ph !== 'lunge') return;
  b.ph = 'stun'; b.pt = 0; b.vx = b.vy = 0; G.shake = Math.max(G.shake, .9); Mus.boom();
  G.burst(b.x + Math.cos(b.dir) * b.r, b.y + Math.sin(b.dir) * b.r, COL.wht, 24, 300, .6);
  G.ring({ x: b.x, y: b.y, r: b.r, t: 0, dur: .8, col: COL.wht, blast: b.r * .8 });
  const q = weakest(b); if (q) G.hitWeak(q, q.max * CRACK_K);   // the twist: the wall cracks it
}

function flee(G, b, dt, dx, dy) {
  const P = G.P, k = 1 - Math.exp(-dt * 2.5);
  let a = Math.atan2(-dy, -dx) + .5 * Math.sin(b.t * .7 + b.seed);
  if (hyp(b.x, b.y) > ARENA * .7) { const out = Math.atan2(b.y, b.x); a = out + PI / 2 * (angDiff(a, out) > 0 ? 1 : -1) + PI * .15 * (angDiff(a, out) > 0 ? 1 : -1); }   // slides along the edge instead of pinning itself
  b.h += clamp(angDiff(a, b.h), -dt * 2.5, dt * 2.5);
  const sp = 340 * (P.r / R0) ** .08 * .72 * clamp((b.pt - .6) * 1.5, .15, 1) * clamp(1.25 - b.pt / 8, .3, 1);   // a beat of shock, a little slower than you, then it tires (after ~8 s it crawls)
  b.vx += (Math.cos(b.h) * sp - b.vx) * k; b.vy += (Math.sin(b.h) * sp - b.vy) * k;
  b.x += b.vx * dt; b.y += b.vy * dt; b.rot += dt * .3;
  if (b.trail.length) b.trail.length -= 2;
}
const UPDATE = {
  spawner(G, b, dt, dx, dy, d) {
    const P = G.P, want = b.r + P.r * 3.4, ux = dx / d, uy = dy / d;
    const vr = clamp((d - want) * .8, -110, 110) * (1 + .15 * b.L), vt = 50 * Math.sin(b.t * .3 + b.seed);
    const k = 1 - Math.exp(-dt * 2);
    b.vx += (ux * vr - uy * vt - b.vx) * k; b.vy += (uy * vr + ux * vt - b.vy) * k;
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.h += clamp(angDiff(Math.atan2(dy, dx), b.h), -dt * .8, dt * .8);
    b.rot += dt * .22;
    // the brood grows while it's alive: eat it before it outgrows you; grown brood drifts home and heals the boss
    for (const e of G.enemies) {
      if (!e.brood || e.dead) continue;
      e.mass = Math.min(e.mass + e.grow * dt, e.cap); e.mass0 = Math.max(e.mass0, e.mass); e.r = G.eR(G.tier, e.mass);
      if (e.mass >= e.cap) e.grownT = (e.grownT || 0) + dt;
      if (e.grownT > 5) {
        e.h = Math.atan2(b.y - e.y, b.x - e.x);
        if (hyp(e.x - b.x, e.y - b.y) < b.r * .9) {
          e.dead = true; e.eatenByPlayer = true;   // (no respawn during a boss either way)
          const lp = live(b); for (const p of lp) p.hp = Math.min(p.max, p.hp + p.max * .025);
          G.ring({ x: b.x, y: b.y, r: b.r, t: 0, dur: .7, col: COL.danger }); Mus.eat(-1);
        }
      }
    }
    if (b.born < 1) return;
    const gest = GEST(b), open = OPEN_T;
    if (b.ph === 'intro') { b.ph = 'gest'; b.pt = 0; b.fired = 0; }
    if (b.ph === 'gest') {
      if (!b.fired && b.pt > gest * .55) {
        b.fired = 1; const n = Math.min(14, 9 + (G.tier >> 1) + b.L), a0 = rnd(0, TAU);   // sparse enough to slip through
        for (let i = 0; i < n; i++) { const a = a0 + i * TAU / n; shoot(G, b, b.x + Math.cos(a) * b.r * .7, b.y + Math.sin(a) * b.r * .7, a, .8); }
        Mus.boom();
      }
      if (b.pt >= gest) { birth(G, b); b.ph = 'open'; b.pt = 0; b.fired = 0; }
    } else if (b.ph === 'open') {
      if (b.fired < 2 && b.pt > 1.2 + b.fired * 1.6) {
        b.fired++; const a0 = Math.atan2(dy, dx);
        for (let i = -1; i <= 1; i++) { const a = a0 + i * .2; shoot(G, b, b.x + Math.cos(a) * b.r * .7, b.y + Math.sin(a) * b.r * .7, a, 1.35, 4); }
      }
      if (b.pt >= open) { b.ph = 'gest'; b.pt = 0; b.fired = 0; }
    }
  },

  chaser(G, b, dt, dx, dy, d) {
    const P = G.P, aP = Math.atan2(dy, dx), k = 1 - Math.exp(-dt * 3);
    if (b.ph === 'intro') { b.ph = 'stalk'; b.pt = 0; b.dur = 1.6; b.fired = 0; }
    if (b.ph === 'stalk') {
      b.h += clamp(angDiff(aP, b.h), -dt * 1.5, dt * 1.5);
      const sp = (d > b.r + P.r * 3 ? 150 : 50) * (1 + .15 * b.L);
      b.vx += (Math.cos(b.h) * sp - b.vx) * k; b.vy += (Math.sin(b.h) * sp - b.vy) * k;
      if (b.born >= 1 && !b.fired && b.pt > b.dur * .4 && d > b.r + P.r * 2.2) {   // never point-blank
        b.fired = 1;
        for (let i = -1; i <= 1; i++) { const a = b.h + i * .22; shoot(G, b, b.x + Math.cos(a) * b.r * .8, b.y + Math.sin(a) * b.r * .8, a, 1.05, 4); }
      }
      if (b.born >= 1 && b.pt >= b.dur) {
        // lock the lane now: it doesn't track you during the wind-up
        b.ph = 'wind'; b.pt = 0; b.dir = aP; b.len = clamp(d + P.r * 1.6, P.r * 3, ARENA * 1.3);
        const w = wallT(b, aP); b.wall = w < d + P.r * 4.5; if (b.wall) b.len = w + b.r * .6;   // the wall is close behind you: it will carry on into it
        b.lx = b.x; b.ly = b.y; Mus.bump();
      }
    } else if (b.ph === 'wind') {
      const damp = Math.exp(-dt * 6); b.vx *= damp; b.vy *= damp;
      b.h += clamp(angDiff(b.dir, b.h), -dt * 7, dt * 7);
      b.lx = b.x; b.ly = b.y;
      if (b.pt >= windT(b)) { b.ph = 'lunge'; b.pt = 0; Mus.dash(true); G.shake = Math.max(G.shake, .35); }
    } else if (b.ph === 'lunge') {
      const sp = b.len / lungeT(G); b.vx = Math.cos(b.dir) * sp; b.vy = Math.sin(b.dir) * sp;
      if (b.pt >= lungeT(G)) { b.ph = 'recover'; b.pt = 0; b.vx *= .35; b.vy *= .35; }
    } else {   // recover / stun: it turns slowly, so its back stays open to you
      const damp = Math.exp(-dt * 3); b.vx *= damp; b.vy *= damp;
      if (b.pt > 1) b.h += clamp(angDiff(aP, b.h), -dt * .45, dt * .45);   // skids first, then turns back to you
      if (b.pt >= (b.ph === 'stun' ? 3 : Math.max(1.6, 2.4 - .25 * b.L))) { b.ph = 'stalk'; b.pt = 0; b.dur = rnd(1, 1.7) - .15 * b.L; b.fired = 0; }
    }
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (b.ph === 'lunge') { b.trail.unshift(b.x, b.y); if (b.trail.length > 12) b.trail.length = 12; }
    else if (b.trail.length) b.trail.length -= 2;
  },

  turret(G, b, dt, dx, dy, d) {
    const P = G.P;
    b.vx = b.vy = 0;
    b.h += clamp(angDiff(Math.atan2(dy, dx), b.h), -dt * .5, dt * .5);
    if (b.ph === 'intro') { b.ph = 'rest'; b.pt = 0; }
    const w = .42 * (1 + .15 * b.L) * (b.ph === 'rest' ? .25 : b.ph === 'charge' ? .6 : 1);
    b.rot += b.spin * w * dt;
    if (b.born < 1) return;
    if (b.ph === 'rest' && b.pt >= 1.8) { b.ph = 'charge'; b.pt = 0; b.spin = -b.spin; Mus.rise(); }
    else if (b.ph === 'charge' && b.pt >= Math.max(.9, 1.3 - .1 * b.L)) { b.ph = 'fire'; b.pt = 0; Mus.boom(); G.shake = Math.max(G.shake, .3); }
    else if (b.ph === 'fire' && b.pt >= FIRE_T) {
      b.ph = 'rest'; b.pt = 0; b.hot = HOT_T;   // the twist: white-hot emitters, open to a beating
      for (const p of live(b)) { const [px, py] = wpPos(b, p); shoot(G, b, px, py, Math.atan2(P.y - py, P.x - px), 1.25, 4.5); }
    }
    if (b.ph === 'fire' && P.inv <= 0) {
      for (const p of live(b)) {
        const q = beamHit(b, p, P);
        if (q) { G.hit({ x: q[0], y: q[1] }); return; }
      }
    }
  },

  devourer(G, b, dt, dx, dy, d) {
    const P = G.P, foods = G.foods;
    if (b.ph === 'intro') { b.ph = 'roam'; b.pt = 0; }
    const inhale = b.ph === 'inhale', reach = b.r * 3.6;
    // head for the nearest food; with none left, for you
    if ((b.retarget -= dt) <= 0 || (b.tgt && b.tgt.dead)) {
      b.retarget = .5; b.tgt = null; let bd = 1e9;
      for (const f of foods) { const q = hyp(f.x - b.x, f.y - b.y) + .35 * hyp(f.x - P.x, f.y - P.y); if (q < bd) { bd = q; b.tgt = f; } }
      for (const c of G.chunks) { const q = hyp(c.x - b.x, c.y - b.y) * .4; if (q < bd) { bd = q; b.tgt = c; } }   // its chunks first
    }
    const tx = b.tgt ? b.tgt.x : P.x, ty = b.tgt ? b.tgt.y : P.y, ta = Math.atan2(ty - b.y, tx - b.x);
    b.h += clamp(angDiff(ta, b.h), -dt * 2.2, dt * 2.2);
    const sp = (inhale ? 30 : 175) * (1 + .15 * b.L) * (b.r0 / b.r) ** .3, k = 1 - Math.exp(-dt * 2.5);
    b.vx += (Math.cos(b.h) * sp - b.vx) * k; b.vy += (Math.sin(b.h) * sp - b.vy) * k;
    b.x += b.vx * dt; b.y += b.vy * dt;
    // feed
    for (const f of foods) {
      if (f.dead) continue;
      const fx = f.x - b.x, fy = f.y - b.y, fd = hyp(fx, fy);
      if (fd < b.r * .85) { f.dead = true; feed(G, b); continue; }
      if (inhale && fd < reach && fd > 1) { const s = 520 * (1 - fd / reach) ** .5 * dt / fd; f.x -= fx * s; f.y -= fy * s; }
    }
    if (inhale) for (const c of G.chunks) { const cx = c.x - b.x, cy = c.y - b.y, cd = hyp(cx, cy); if (cd < reach && cd > 1) { const s = 380 * (1 - cd / reach) ** .5 * dt / cd; c.x -= cx * s; c.y -= cy * s; } }
    if (inhale && d < reach) { const g = 1500 * (1 - d / reach) ** 1.2; P.vx -= dx / d * g * dt; P.vy -= dy / d * g * dt; }
    if (b.born < 1) return;
    if (b.ph === 'roam' && b.pt >= Math.max(3.8, 5.6 - .6 * b.L)) { b.ph = 'inhale'; b.pt = 0; b.fed = 0; Mus.rise(); }
    else if (inhale && b.pt >= 2.4) {
      b.ph = 'roam'; b.pt = 0;
      const n = clamp(6 + (b.fed >> 1) + b.L, 6, 14), a0 = rnd(0, TAU);   // it spits what it swallowed
      for (let i = 0; i < n; i++) { const a = a0 + i * TAU / n + rnd(-.06, .06); shoot(G, b, b.x + Math.cos(a) * b.r * .7, b.y + Math.sin(a) * b.r * .7, a, rnd(.8, 1.1)); }
      Mus.boom(); G.shake = Math.max(G.shake, .4);
    }
  },
};

function birth(G, b) {
  const P = G.P, ti = G.tier, brood = G.enemies.filter(e => e.brood && !e.dead).length;
  const nb = Math.min(6 - brood, 2 + Math.min(2, b.L) + (ti >= 7 ? 1 : 0)), vents = live(b);
  for (let i = 0; i < nb && vents.length; i++) {
    const p = vents[i % vents.length], vent = b.pts.indexOf(p), [px, py] = wpPos(b, p), a = Math.atan2(py - b.y, px - b.x) + rnd(-.25, .25), m = P.mass * rnd(.1, .15);
    G.enemies.push({ x: px, y: py, vx: Math.cos(a) * 380, vy: Math.sin(a) * 380, mass: m, mass0: m, r: G.eR(ti, m), h: a, wander: a, seed: rnd(0, 9), lunge: 0, cd: rnd(2, 4),
      chase: false, flee: false, born: .3, hitT: 0, orbit: 0, brood: true, vent, grow: P.mass * .06 * (1 + .15 * b.L), cap: P.mass * .82 });   // it stays small enough to eat: brood is food you race it for
  }
  b.gulp = .35;
  G.ring({ x: b.x, y: b.y, r: b.r, t: 0, dur: .9, col: TIERS[ti].col, blast: b.r * .7 });
  G.burst(b.x, b.y, TIERS[ti].col, 30, b.r * 1.5, .6); Mus.eat(-1); G.shake = Math.max(G.shake, .45);
}
function feed(G, b) {
  b.fed++; b.gulp = .22;
  const lp = live(b); if (!lp.length) return;
  let low = lp[0]; for (const p of lp) if (p.hp / p.max < low.hp / low.max) low = p;
  low.hp = Math.min(low.max, low.hp + low.max * .006);
  if (Math.random() < .5) G.burst(b.x + Math.cos(b.h) * b.r * .8, b.y + Math.sin(b.h) * b.r * .8, TIERS[G.tier].food, 4, 140, .3);
}
// turret beam geometry: from the emitter straight out, with one gap that slides along it
function beamGeo(b, p) {
  const [ex, ey] = wpPos(b, p), a = b.rot + p.a, ux = Math.cos(a), uy = Math.sin(a);
  const span = ARENA * 1.15, gw = b.S * R0 * 2.8, gc = gw * .6 + (span - gw * 1.2) * (.5 + .5 * Math.sin(b.t * .32 + p.a * 2.3 + b.seed));
  return { ex, ey, ux, uy, len: ARENA * 2.4, g0: gc - gw / 2, g1: gc + gw / 2, hw: Math.max(10, 4.5 * b.S ** .7) };
}
function beamHit(b, p, P) {
  const g = beamGeo(b, p), rx = P.x - g.ex, ry = P.y - g.ey, along = rx * g.ux + ry * g.uy, perp = Math.abs(rx * g.uy - ry * g.ux), pr = P.r * .55;
  if (along < -pr || along > g.len || perp > g.hw + pr) return null;
  if (along - pr > g.g0 && along + pr < g.g1) return null;   // slipped through the gap
  return [g.ex + g.ux * along, g.ey + g.uy * along];
}

// ------------------------------------------------------------------ camera
// world-space box the camera must keep on screen for this boss (game.js adds the player)
export function bossBox(b) {
  const pad = b.r * (b.kind === 'chaser' ? 1.45 : 1.42) * (1 + b.gulp * .35), box = [b.x - pad, b.y - pad, b.x + pad, b.y + pad];
  if (b.kind === 'chaser' && (b.ph === 'wind' || b.ph === 'lunge')) {
    const ex = b.lx + Math.cos(b.dir) * b.len, ey = b.ly + Math.sin(b.dir) * b.len, q = b.r * .9;
    box[0] = Math.min(box[0], ex - q); box[1] = Math.min(box[1], ey - q); box[2] = Math.max(box[2], ex + q); box[3] = Math.max(box[3], ey + q);
  }
  return box;
}

// ------------------------------------------------------------------ draw
export function drawBoss(G, b) { drawBody(G, b); drawSize(G, b); }
// the size race, drawn on it: a white ring at your size (whatever fits inside it you can swallow), a red hatched
// band for how much bigger it still is, and a notch on the ring for each weak point (filled once broken).
// Canvas-2D cost: two arcs and one path of short strokes.
function drawSize(G, b) {
  const ctx = G.ctx, P = G.P, T = G.T, LW = R.LW, ba = G.A * ease(b.born), rr = P.r / 1.08, over = b.r - rr;
  if (over > 0) {
    // (2026-12-03, Bob: "make sure all levels are nice and clean": the hatch was every 12 px at .55 across the body,
    // which buried it; now every 20 px, finer and lighter, so the body reads through the band)
    ctx.strokeStyle = rgba(COL.danger, .1 * ba); ctx.lineWidth = over; ctx.beginPath(); ctx.arc(b.x, b.y, (b.r + rr) / 2, 0, TAU); ctx.stroke();
    const n = Math.min(60, Math.round(TAU * b.r / (20 * LW))), sk = Math.min(.14, over / b.r * .6);
    ctx.strokeStyle = rgba(COL.danger, .38 * ba); ctx.lineWidth = 1.2 * LW; ctx.beginPath();
    for (let k = 0; k < n; k++) { const q = k * TAU / n + T * .04; ctx.moveTo(b.x + Math.cos(q) * rr, b.y + Math.sin(q) * rr); ctx.lineTo(b.x + Math.cos(q + sk) * b.r, b.y + Math.sin(q + sk) * b.r); }
    ctx.stroke();
  }
  const prey = b.prey, pulse = prey ? .7 + .3 * Math.sin(T * 9) : 1;
  ctx.setLineDash(prey ? [] : [11 * LW, 7 * LW]); ctx.lineDashOffset = -T * 18 * LW;
  ctx.strokeStyle = rgba(COL.wht, (prey ? 1 : .85) * pulse * ba); ctx.lineWidth = (prey ? 4 : 2.6) * LW;
  ctx.beginPath(); ctx.arc(b.x, b.y, rr, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  if (G.marks && !prey) teeth(ctx, b.x, b.y, b.r * 1.02, LW, T, ba, b.kind === 'chaser' && b.ph === 'lunge' ? 1 : .5, b.seed);   // danger marks: it can eat you
  const nb = broken(b), np = b.pts.length, step = Math.min(.4, 17 * LW / rr), s = 6 * LW;
  ctx.lineWidth = 1.5 * LW; ctx.strokeStyle = rgba(COL.wht, .95 * ba); ctx.fillStyle = rgba(COL.wht, ba);
  for (let i = 0; i < np; i++) {
    const a = PI / 2 - (i - (np - 1) / 2) * step, x = b.x + Math.cos(a) * rr, y = b.y + Math.sin(a) * rr;
    ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * .8, y); ctx.lineTo(x, y + s); ctx.lineTo(x - s * .8, y); ctx.closePath();
    if (i < nb) ctx.fill(); ctx.stroke();
  }
}
// danger halo (in your colour once you can eat it). On the 2D fallback it goes in the low-resolution glow layer
// (game.js drawGlows, c = that layer), not here.
export function apexHalo(G, b, c) {
  const ba = G.A * ease(b.born), hc = b.prey ? TIERS[G.tier].col : COL.danger, g = c.createRadialGradient(b.x, b.y, b.r * .3, b.x, b.y, b.r * 2.2); g.addColorStop(0, rgba(hc, .08 * ba)); g.addColorStop(1, rgba(hc, 0));   // (.12 until 2026-12-03: a red fog over the body)
  c.fillStyle = g; c.beginPath(); c.arc(b.x, b.y, b.r * 2.2, 0, TAU); c.fill();
}
function drawBody(G, b) {
  const ctx = G.ctx, T = G.T, A = G.A, ti = G.tier, ba = A * ease(b.born), tcol = TIERS[ti].col, LW = R.LW;
  const P = G.P, form = b.body;
  if (!G.lowGlow) apexHalo(G, b, ctx);
  if (b.prey) {   // outgrown (your ring, drawn by drawSize, goes solid): it shows its belly
    drawForm(form, b.x, b.y, b.r, T * 1.4, b.h, b.seed, ba, null, 0);
    for (const p of b.pts) if (p.hp > 0) drawWeak(G, b, p, false, ba * .6);
    return;
  }
  const tk = (G.marks ? 0 : .25 + .1 * Math.sin(T * 3)) + b.flinch * 2;   // with danger marks its teeth say it, the body keeps its colour
  let bx = b.x, by = b.y, scale = 1 + b.gulp * .35 - b.flinch * .25;

  if (b.kind === 'spawner') {
    const gest = b.ph === 'gest' ? clamp(b.pt / GEST(b), 0, 1) : 0;
    scale *= 1 + .12 * ease(gest);
    // tethers to the brood that's still small enough to eat
    ctx.setLineDash([6 * LW, 7 * LW]); ctx.lineDashOffset = -T * 40 * LW; ctx.lineWidth = 1.8 * LW;
    for (const e of G.enemies) if (e.brood && !e.dead && P.r > e.r * 1.08) {   // from its vent: eat it and that vent takes the hit
      const v = b.pts[e.vent], [vx, vy] = v && v.hp > 0 ? wpPos(b, v) : [b.x, b.y];
      ctx.strokeStyle = rgba(tcol, .7 * ba); ctx.beginPath(); ctx.moveTo(vx, vy); ctx.lineTo(e.x, e.y); ctx.stroke(); }
    ctx.setLineDash([]);
    // womb: a counter-rotating dashed shell that fills as the next brood gestates
    ctx.setLineDash([14 * LW, 10 * LW]); ctx.lineDashOffset = T * 30 * LW;
    ctx.strokeStyle = rgba(tcol, (.25 + .5 * gest) * ba); ctx.lineWidth = 1.6 * LW; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 1.34 * scale, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    if (gest > 0) {
      ctx.strokeStyle = rgba(COL.wht, .85 * ba); ctx.lineWidth = 2.4 * LW; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 1.2 * scale, -PI / 2, -PI / 2 + TAU * gest); ctx.stroke();
    }
    drawForm(form, bx, by, b.r * scale, T * .7, b.h, b.seed, ba, COL.danger, tk);
    // vents: lips that part when they open
    const open = b.ph === 'open', ow = open ? Math.min(1, b.pt * 4) * Math.min(1, (OPEN_T - b.pt) * 3) : 0;
    for (const p of b.pts) {
      if (p.hp <= 0) continue;
      const [px, py] = wpPos(b, p), a = Math.atan2(py - b.y, px - b.x), wr = wpR(b);
      ctx.strokeStyle = rgba(open ? COL.wht : tcol, (.5 + .4 * ow) * ba); ctx.lineWidth = 2 * LW;
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(px - Math.cos(a) * wr * .4, py - Math.sin(a) * wr * .4, wr * (1.05 + .35 * ow), a + s * (.35 + .5 * ow) - .6, a + s * (.35 + .5 * ow) + .6); ctx.stroke(); }
      drawWeak(G, b, p, open, ba * (open ? 1 : .8));
    }
    return;
  }

  if (b.kind === 'chaser') {
    const wind = b.ph === 'wind' ? clamp(b.pt / windT(b), 0, 1) : 0;
    if (b.ph === 'wind' || b.ph === 'lunge') {
      // the lane it will lunge down: locked, drawn, filling up as it winds
      const ux = Math.cos(b.dir), uy = Math.sin(b.dir), nx = -uy, ny = ux, hw = b.r * .8, x0 = b.lx, y0 = b.ly, L = b.len;
      const la = (b.ph === 'lunge' ? 1 - b.pt / lungeT(G) : .35 + .65 * wind) * ba;
      ctx.setLineDash([18 * LW, 9 * LW]); ctx.lineDashOffset = -T * 160 * LW; ctx.lineWidth = 2.6 * LW; ctx.strokeStyle = rgba(COL.danger, la);
      ctx.beginPath(); for (const s of [-1, 1]) { ctx.moveTo(x0 + nx * hw * s, y0 + ny * hw * s); ctx.lineTo(x0 + ux * L + nx * hw * s, y0 + uy * L + ny * hw * s); } ctx.stroke(); ctx.setLineDash([]);
      const Lf = L * (b.ph === 'lunge' ? 1 : wind);   // the lane fills up as it winds (flat quad: the GPU context has no linear gradients)
      ctx.fillStyle = rgba(COL.danger, .13 * la); ctx.beginPath(); ctx.moveTo(x0 + nx * hw, y0 + ny * hw); ctx.lineTo(x0 + ux * Lf + nx * hw, y0 + uy * Lf + ny * hw); ctx.lineTo(x0 + ux * Lf - nx * hw, y0 + uy * Lf - ny * hw); ctx.lineTo(x0 - nx * hw, y0 - ny * hw); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = rgba(COL.wht, .7 * la); ctx.lineWidth = 2 * LW; ctx.beginPath();
      for (let i = 1; i <= 4; i++) { const u = ((i / 5 + T * .9) % 1) * L, cx = x0 + ux * u, cy = y0 + uy * u, c = hw * .45; ctx.moveTo(cx - ux * c + nx * c, cy - uy * c + ny * c); ctx.lineTo(cx, cy); ctx.lineTo(cx - ux * c - nx * c, cy - uy * c - ny * c); }
      ctx.stroke();
      if (b.wall) {   // it will slam the wall: a white crack where the lane meets it
        const cx = x0 + ux * (L - b.r * .1), cy = y0 + uy * (L - b.r * .1), cr = b.r * (.35 + .25 * (b.ph === 'lunge' ? 1 : wind));
        ctx.strokeStyle = rgba(COL.wht, .9 * la); ctx.lineWidth = 2 * LW; ctx.beginPath();
        for (let i = 0; i < 7; i++) { const a = b.dir + PI + (i - 3) * .42, j = i % 2 ? .55 : 1; ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(a + .2) * cr * .5 * j, cy + Math.sin(a + .2) * cr * .5 * j); ctx.lineTo(cx + Math.cos(a) * cr * j, cy + Math.sin(a) * cr * j); }
        ctx.stroke();
      }
      if (wind) { bx += (Math.random() - .5) * b.r * .06 * wind; by += (Math.random() - .5) * b.r * .06 * wind; }
    }
    // afterimages during the lunge
    for (let i = 2; i < b.trail.length; i += 4) drawForm(form, b.trail[i], b.trail[i + 1], b.r * .95, T * .7, b.h, b.seed, ba * (.3 - i * .025), COL.danger, .6);
    // beak in front, fins on the back
    const ch = Math.cos(b.h), sh = Math.sin(b.h), nx = -sh, ny = ch;
    ctx.strokeStyle = rgba(COL.danger, (.6 + .4 * wind) * ba); ctx.lineWidth = 2.2 * LW; ctx.beginPath();
    ctx.moveTo(bx + ch * b.r * .75 + nx * b.r * .45, by + sh * b.r * .75 + ny * b.r * .45); ctx.lineTo(bx + ch * b.r * (1.3 + .15 * wind), by + sh * b.r * (1.3 + .15 * wind)); ctx.lineTo(bx + ch * b.r * .75 - nx * b.r * .45, by + sh * b.r * .75 - ny * b.r * .45);
    ctx.stroke();
    ctx.strokeStyle = rgba(tcol, .55 * ba); ctx.lineWidth = 1.4 * LW; ctx.beginPath();
    for (const s of [-1, 1]) for (let j = 0; j < 3; j++) { const a = b.h + PI + s * (.75 + j * .22), r1 = b.r * (1.18 + j * .1); ctx.moveTo(bx + Math.cos(a) * b.r * .95, by + Math.sin(a) * b.r * .95); ctx.lineTo(bx + Math.cos(a + s * .12) * r1, by + Math.sin(a + s * .12) * r1); }
    ctx.stroke();
    drawForm(form, bx, by, b.r * scale, T * .7, b.h, b.seed, ba, COL.danger, tk + wind * .4);
    if (b.ph === 'stun') {   // dazed: sparks circling it
      ctx.fillStyle = rgba(COL.wht, .9 * ba);
      for (let i = 0; i < 4; i++) { const a = T * 4 + i * TAU / 4; ctx.beginPath(); ctx.arc(bx + Math.cos(a) * b.r * .6, by - b.r * .2 + Math.sin(a) * b.r * .2, 6 * b.S ** .5, 0, TAU); ctx.fill(); }
    }
    for (const p of b.pts) if (p.hp > 0) drawWeak(G, b, p, wpOpen(b, p, P.x, P.y), ba);
    return;
  }

  if (b.kind === 'turret') {
    // base: a heavy ring with ticks, a counter-rotating dashed ring outside it
    ctx.strokeStyle = rgba(tcol, .7 * ba); ctx.lineWidth = 2.4 * LW; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 1.06, 0, TAU); ctx.stroke();
    ctx.lineWidth = 1.2 * LW; ctx.beginPath();
    for (let i = 0; i < 24; i++) { const a = -b.rot * .5 + i * TAU / 24, r1 = b.r * (i % 3 ? 1.12 : 1.18); ctx.moveTo(b.x + Math.cos(a) * b.r * 1.06, b.y + Math.sin(a) * b.r * 1.06); ctx.lineTo(b.x + Math.cos(a) * r1, b.y + Math.sin(a) * r1); }
    ctx.stroke();
    ctx.setLineDash([10 * LW, 12 * LW]); ctx.lineDashOffset = -b.rot * b.r * .6; ctx.strokeStyle = rgba(COL.danger, .35 * ba);
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 1.36, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    drawForm(form, bx, by, b.r * .92 * scale, T * .4, b.h, b.seed, ba, COL.danger, tk);
    // beams
    const charge = b.ph === 'charge' ? clamp(b.pt / Math.max(.9, 1.3 - .1 * b.L), 0, 1) : 0, fire = b.ph === 'fire';
    const fadeOut = fire ? Math.min(1, (FIRE_T - b.pt) * 4, b.pt * 8) : 0, bc = mix(COL.danger, tcol, .25);
    for (const p of b.pts) {
      if (p.hp <= 0) continue;
      const q = beamGeo(b, p), segs = [[0, q.g0], [q.g1, q.len]], nx = -q.uy, ny = q.ux;
      if (fire) {
        for (const [w, al, c] of [[q.hw * 5, .12, bc], [q.hw * 2.2, .5, bc], [q.hw * .9, .95, COL.wht]]) {
          ctx.strokeStyle = rgba(c, al * fadeOut * ba); ctx.lineWidth = w; ctx.beginPath();
          for (const [s0, s1] of segs) { ctx.moveTo(q.ex + q.ux * s0, q.ey + q.uy * s0); ctx.lineTo(q.ex + q.ux * s1, q.ey + q.uy * s1); }
          ctx.stroke();
        }
      } else if (charge || b.ph === 'rest') {
        const al = charge ? .25 + .55 * charge * (.7 + .3 * Math.sin(T * 30)) : .1;
        ctx.setLineDash([12 * LW, 14 * LW]); ctx.lineDashOffset = -T * 120 * LW; ctx.strokeStyle = rgba(bc, al * ba); ctx.lineWidth = (charge ? 1.5 + 2 * charge : 1) * LW;
        ctx.beginPath(); for (const [s0, s1] of segs) { ctx.moveTo(q.ex + q.ux * s0, q.ey + q.uy * s0); ctx.lineTo(q.ex + q.ux * s1, q.ey + q.uy * s1); } ctx.stroke(); ctx.setLineDash([]);
      }
      // the gap: white brackets on both ends, so you can see where to cross
      if (fire || charge) {
        const c = q.hw * 3 + 10 * LW, al = (fire ? fadeOut : charge) * ba;
        ctx.strokeStyle = rgba(COL.wht, .9 * al); ctx.lineWidth = 2 * LW; ctx.beginPath();
        for (const [s, dir] of [[q.g0, 1], [q.g1, -1]]) { const cx = q.ex + q.ux * s, cy = q.ey + q.uy * s; ctx.moveTo(cx + nx * c + q.ux * c * .5 * dir, cy + ny * c + q.uy * c * .5 * dir); ctx.lineTo(cx + nx * c, cy + ny * c); ctx.lineTo(cx - nx * c, cy - ny * c); ctx.lineTo(cx - nx * c + q.ux * c * .5 * dir, cy - ny * c + q.uy * c * .5 * dir); }
        ctx.stroke();
      }
      // emitter: a spinning octahedron on the rim
      drawMesh(MESH.octa, q.ex, q.ey, wpR(b) * (.75 + .2 * charge), mat(T * 2 + p.a, T * 1.4, b.rot + p.a), fire || b.hot > 0 ? COL.wht : tcol, ba, 1.6, .35);
      if (b.hot > 0) {   // white-hot: a pulsing ring and a glow, fading as it cools
        const hk = Math.min(1, b.hot / HOT_T * 1.6), g = ctx.createRadialGradient(q.ex, q.ey, 0, q.ex, q.ey, wpR(b) * 2.4); g.addColorStop(0, rgba(COL.wht, .5 * hk * ba)); g.addColorStop(1, rgba(COL.wht, 0));
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(q.ex, q.ey, wpR(b) * 2.4, 0, TAU); ctx.fill();
        ctx.strokeStyle = rgba(COL.wht, (.6 + .4 * Math.sin(T * 14)) * hk * ba); ctx.lineWidth = 2.4 * LW; ctx.beginPath(); ctx.arc(q.ex, q.ey, wpR(b) * 1.7, 0, TAU); ctx.stroke();
      }
      drawWeak(G, b, p, wpOpen(b, p, P.x, P.y), ba);
    }
    return;
  }

  // devourer: a ring of inward teeth around the maw; streams of food when it inhales
  const inhale = b.ph === 'inhale', reach = b.r * 3.6;
  if (inhale || (b.ph === 'roam' && b.pt > Math.max(3.8, 5.6 - .6 * b.L) - .8)) {
    const k = inhale ? Math.min(1, b.pt * 3) * Math.min(1, (2.4 - b.pt) * 3) : .35;
    ctx.setLineDash([10 * LW, 26 * LW]); ctx.lineDashOffset = T * 420 * LW; ctx.strokeStyle = rgba(tcol, .45 * k * ba); ctx.lineWidth = 1.6 * LW; ctx.beginPath();
    for (let i = 0; i < 18; i++) { const a = i * TAU / 18 + T * .4; ctx.moveTo(b.x + Math.cos(a) * reach, b.y + Math.sin(a) * reach); ctx.lineTo(b.x + Math.cos(a + .5) * b.r * 1.15, b.y + Math.sin(a + .5) * b.r * 1.15); }
    ctx.stroke(); ctx.setLineDash([]);
    ctx.strokeStyle = rgba(COL.danger, .3 * k * ba); ctx.lineWidth = 1.2 * LW; ctx.beginPath(); ctx.arc(b.x, b.y, reach, 0, TAU); ctx.stroke();
  }
  const rs = b.r * scale, nT = 16, spin = T * (inhale ? 2.6 : .6);
  ctx.strokeStyle = b.choke > 0 ? rgba(COL.wht, ba) : rgba(COL.danger, .75 * ba); ctx.lineWidth = (b.choke > 0 ? 3 : 1.8) * LW; ctx.beginPath();
  for (let i = 0; i < nT; i++) { const a = spin + i * TAU / nT, w = TAU / nT * .42, r1 = rs * 1.22, r2 = rs * (inhale ? .9 : 1.02);
    ctx.moveTo(b.x + Math.cos(a - w) * r1, b.y + Math.sin(a - w) * r1); ctx.lineTo(b.x + Math.cos(a) * r2, b.y + Math.sin(a) * r2); ctx.lineTo(b.x + Math.cos(a + w) * r1, b.y + Math.sin(a + w) * r1); }
  ctx.stroke();
  ctx.strokeStyle = rgba(tcol, .4 * ba); ctx.lineWidth = 1.2 * LW; ctx.beginPath(); ctx.arc(b.x, b.y, rs * 1.3, 0, TAU); ctx.stroke();
  // ghost of its full size, so you can see how far it has shrunk
  ctx.setLineDash([4 * LW, 10 * LW]); ctx.strokeStyle = rgba(COL.wht, .16 * ba); ctx.beginPath(); ctx.arc(b.x, b.y, b.r0 * 1.3, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  drawForm(form, bx, by, rs, T * .7, b.h, b.seed, ba, COL.danger, tk);
  for (const p of b.pts) if (p.hp > 0) drawWeak(G, b, p, true, ba);
}

function drawWeak(G, b, p, open, ba) {
  const ctx = G.ctx, T = G.T, LW = R.LW, [px, py] = wpPos(b, p), wr = wpR(b) * (1 + .12 * Math.sin(T * 6 + p.a)), hk = p.hitT > 0;
  if (open) {   // clean (2026-12-03, Bob: no glass look on the boss; it was a white-hot gradient marble twice its size): a flat core, a crisp ring, a faint tint; white when hit
    const c = hk ? COL.wht : [255, 222, 120];
    ctx.fillStyle = rgba([255, 90, 50], .2 * ba); ctx.beginPath(); ctx.arc(px, py, wr * 1.05, 0, TAU); ctx.fill();
    ctx.fillStyle = rgba(c, .95 * ba); ctx.beginPath(); ctx.arc(px, py, wr * .42, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba(c, .9 * ba); ctx.lineWidth = 1.8 * LW; ctx.beginPath(); ctx.arc(px, py, wr * .82, 0, TAU); ctx.stroke();
    ctx.strokeStyle = rgba(COL.wht, .8 * ba); ctx.lineWidth = 1.5 * LW; ctx.beginPath(); ctx.arc(px, py, wr * 1.3, -PI / 2, -PI / 2 + TAU * p.hp / p.max); ctx.stroke();
  } else {   // shut: an iris, dim
    const a0 = T * .5 + p.a;
    ctx.strokeStyle = rgba(COL.wht, .32 * ba); ctx.lineWidth = 1.3 * LW; ctx.beginPath(); ctx.arc(px, py, wr * .85, 0, TAU);
    for (let i = 0; i < 5; i++) { const a = a0 + i * TAU / 5; ctx.moveTo(px + Math.cos(a) * wr * .85, py + Math.sin(a) * wr * .85); ctx.lineTo(px + Math.cos(a + 2.2) * wr * .25, py + Math.sin(a + 2.2) * wr * .25); }
    ctx.stroke();
    ctx.strokeStyle = rgba(COL.wht, .3 * ba); ctx.beginPath(); ctx.arc(px, py, wr * 1.3, -PI / 2, -PI / 2 + TAU * p.hp / p.max); ctx.stroke();
  }
}

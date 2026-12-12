// Rules of reality for the 14 hand-made scales (2026-12-02, Bob: "one rule of reality per hand-made scale").
// Generated scales already have a LAW each (src/gen/scales.js: HEAVY, TIDES, DRIFT, SHY FOOD); this gives
// QUARK..GALAXY one too, so the middle of every scale plays differently. A rule is named beside the scale
// name and under the weapon banner on arrival (lawOf). game.js calls the small hooks below; all a rule's
// state lives here (S) and is cleared by ruleReset() whenever a scale is set up.
// The apex fight stays fair: no rule hurts or shrinks the apex, and CAMOUFLAGE / LOCK AND KEY leave it alone.
import { TAU, PI, R0, ARENA, rnd, clamp, angDiff, rgba, mix } from './util.js';
import { COL, TIERS, FORMS, NT } from './data.js';
import { LAWS } from './gen/scales.js';
import { R, drawForm, drawPiece } from './render/forms.js';

export const RULES = {
  confine: { name: 'CONFINEMENT', line: 'WHAT YOU HOLD TRAILS ON STRINGS  ·  IT SWEEPS UP FOOD' },
  fission: { name: 'FISSION', line: 'SHOT HUNTERS SPLIT IN TWO' },
  leap: { name: 'QUANTUM LEAP', line: 'YOUR DASH JUMPS' },
  lock: { name: 'LOCK AND KEY', line: 'YOU EAT ONLY WITH YOUR FRONT' },
  divide: { name: 'DIVISION', line: 'DASH TO SPLIT  ·  YOUR TWIN HUNTS FOR YOU' },
  bud: { name: 'REPLICATION', line: 'EVERY 12 FOOD BUDS A COPY OF YOU' },
  flock: { name: 'FLOCKING', line: 'FOOD FLIES IN FLOCKS' },
  still: { name: 'CAMOUFLAGE', line: 'KEEP STILL AND HUNTERS LOSE YOU' },
  grid: { name: 'LATTICE', line: 'YOU MOVE IN SIX DIRECTIONS' },
  body: { name: 'BODY', line: 'YOUR TAIL CUTS WHAT CROSSES IT' },
  accrete: { name: 'ACCRETION', line: 'SMALL THINGS FALL INTO YOU' },
  wind: { name: 'SOLAR WIND', line: 'FIRING PUSHES YOU BACK' },
  orbit: { name: 'ORBIT', line: 'YOU GLIDE  ·  SLINGSHOT ROUND BIG THINGS' },
};
// one per hand-made scale, in TIERS order (VORTEX reuses the generated law TIDES)
const AT = ['confine', 'fission', 'leap', 'lock', 'divide', 'bud', 'flock', 'still', 'grid', 'body', 'tide', 'accrete', 'wind', 'orbit'];
AT.forEach((k, i) => { TIERS[i].law = k; });
export const lawOf = k => RULES[k] || LAWS[k];
const OFF = typeof location !== 'undefined' && /[?&]norules/.test(location.search);   // ?norules: the hand-made scales play without them (for comparisons)

// tuning
const LEAP_D = 330, SPLIT_K = .71, TWIN_T = 5, TWIN_SEEK = 720, TWIN_SP = 1.6, BUD_EVERY = 12, BUD_MAX = 3, BUD_LIFE = 22, STILL_T = .6, CUT_K = .35, WIND_K = 300, ORBIT_GRIP = 4.5, ORBIT_COAST = 1.1, ORBIT_TOP = 1.12, ORBIT_CAP = 1.4;

const S = { on: new Set(), tail: [], twin: null, ghost: null, path: [], beads: [], fed: 0, still: 0, flocks: [], ix: 0, iy: 0 };
export function ruleReset(G) {
  ruleLaws(G);
  S.tail = []; S.twin = null; S.ghost = null; S.path = []; S.beads = []; S.fed = 0; S.still = 0;
  S.flocks = on('flock') ? Array.from({ length: 5 }, (_, i) => { const a = i * TAU / 5 + rnd(-.3, .3), d = rnd(300, 750); return { x: Math.cos(a) * d, y: Math.sin(a) * d, h: rnd(0, TAU), turn: rnd(-.5, .5) }; }) : [];
}
// LAWS AS LOOT (2026-12-05, gameplay critique: the 14 laws lived for one scale each and the mutations were stat bumps).
// After an apex, one of the three orbs can be that scale's law: keep it for the rest of the run (game.js `kept`, at
// most KEEP_MAX, the oldest goes). Only the laws that are a power travel (LOOT); the ones that are a restriction or
// belong to their place (LOCK AND KEY, FLOCKING, LATTICE, TIDES, SOLAR WIND, ORBIT) stay where they are.
export const LOOT = ['confine', 'fission', 'leap', 'divide', 'bud', 'still', 'body', 'accrete'];
export const KEEP_MAX = 2;
const on = k => S.on.has(k);
// the laws in force: the scale's own and the ones you kept (call again when one is kept mid-scale; no state is cleared)
export function ruleLaws(G) {
  S.on = new Set();
  if (OFF && G.tier < NT) return;
  if (TIERS[G.tier].law) S.on.add(TIERS[G.tier].law);
  for (const k of G.kept || []) if (LOOT.includes(k)) S.on.add(k);
}
export const ruleOn = k => on(k);
// your alpha: camouflaged, you fade
export const ruleAlpha = () => on('still') ? 1 - .7 * clamp((S.still - STILL_T) / .4, 0, 1) : 1;
export const hidden = () => on('still') && S.still > STILL_T;

// ---- input: LATTICE snaps the stick to six directions
export function ruleInput(G, ix, iy) {
  if (!on('grid')) return [ix, iy];
  const m = Math.hypot(ix, iy); if (m < .05) return [ix, iy];
  const a = Math.round(Math.atan2(iy, ix) / (PI / 3)) * (PI / 3);
  return [Math.cos(a) * m, Math.sin(a) * m];
}

// ---- dash (called after the normal dash has set your velocity and cooldown)
export function ruleDash(G, dx, dy) {
  const P = G.P, col = TIERS[G.tier].col;
  if (on('leap')) {   // QUANTUM LEAP: you vanish and reappear further on
    const D = LEAP_D * (P.r / R0) ** .45; let x = P.x + dx * D, y = P.y + dy * D;
    const r = Math.hypot(x, y), lim = ARENA - P.r; if (r > lim) { x *= lim / r; y *= lim / r; }
    S.ghost = { x0: P.x, y0: P.y, x1: x, y1: y, t: 0, h: P.h, r: P.r };
    G.burst(P.x, P.y, col, 12, 220, .35); G.ring({ x: P.x, y: P.y, r: P.r, t: 0, dur: .5, col: COL.wht, blast: 60 });
    P.x = x; P.y = y; P.vx = dx * 380; P.vy = dy * 380;
    G.ring({ x, y, r: P.r * 1.6, t: 0, dur: .45, col, blast: -P.r });
  }
  if (on('divide') && !S.twin) {   // DIVISION: you dash as usual and a twin buds off to one side (twinUpdate)
    const sp = 900 * (R0 / P.r) ** .1, s = Math.random() < .5 ? 1 : -1, ax = dx + -dy * s * .45, ay = dy + dx * s * .45, am = Math.hypot(ax, ay) || 1;
    S.twin = { x: P.x + dx * P.r * .4, y: P.y + dy * P.r * .4, vx: ax / am * sp, vy: ay / am * sp, t: 0, h: Math.atan2(ay, ax), home: false, tgt: null, re: 0, hurt: 0 };
    G.ring({ x: P.x, y: P.y, r: P.r, t: 0, dur: .5, col, blast: 40 });
  }
}

// ---- your velocity: true when the rule moved you itself (ORBIT: a glide that keeps its momentum)
// 2026-12-03, Bob: "that movement sucks". It was raw thrust (560/s²) with almost no drag (.3/s) and a 1.7× cap:
// slow to turn, impossible to stop, and the gravity wells (up to ~420/s²) dragged you into hunters. Now it steers
// toward the stick like every scale, only softer (ORBIT_GRIP), and coasts when you let go (ORBIT_COAST), so you
// still carry speed round the wells and slingshot, but you can turn, stop and pull away.
export function ruleSteer(G, ix, iy, spd, dt) {
  const P = G.P;
  if (on('orbit') && P.dash <= 1.15) {
    const pushing = Math.hypot(ix, iy) > .05, top = spd * ORBIT_TOP * (G.boss ? 1.08 : 1);
    if (pushing) { const k = 1 - Math.exp(-dt * ORBIT_GRIP); P.vx += (ix * top - P.vx) * k; P.vy += (iy * top - P.vy) * k; }
    else { const dr = Math.exp(-dt * ORBIT_COAST); P.vx *= dr; P.vy *= dr; }
    const sp = Math.hypot(P.vx, P.vy), cap = spd * ORBIT_CAP; if (sp > cap) { P.vx *= cap / sp; P.vy *= cap / sp; }
    return true;
  }
  return false;
}

// ---- firing: SOLAR WIND pushes you back
export function ruleFire(G, a, strong) {
  if (!on('wind')) return;
  const P = G.P, k = WIND_K * (P.r / R0) ** .2 * (strong ? .6 : 1);
  P.vx -= Math.cos(a) * k; P.vy -= Math.sin(a) * k;
}

// ---- a shot or beam lands on an enemy: FISSION splits a hunter into two halves (once). True if it split.
export function ruleShot(G, e, kx, ky) {
  if (!on('fission') || e.split || e.brood || e.school || e.dead || e.mass < G.P.mass * 1.25) return false;
  const P = G.P, a = Math.atan2(ky, kx) + PI / 2, m = e.mass / 2;
  e.split = true; e.mass = e.mass0 = m; e.r = G.eR(G.tier, m);
  const o = G.spawn(m, [e.x - Math.cos(a) * e.r, e.y - Math.sin(a) * e.r]);
  o.split = true; o.sp = e.sp; o.h = e.h + PI; o.vx = -Math.cos(a) * 260; o.vy = -Math.sin(a) * 260; o.cd = 1.2; o.hunter = e.hunter;
  e.x += Math.cos(a) * e.r; e.y += Math.sin(a) * e.r; e.vx += Math.cos(a) * 260; e.vy += Math.sin(a) * 260; e.cd = Math.max(e.cd, 1.2);
  G.burst(e.x, e.y, COL.wht, 14, 260, .4); G.ring({ x: (e.x + o.x) / 2, y: (e.y + o.y) / 2, r: e.r, t: 0, dur: .5, col: TIERS[G.tier].col, blast: 70 });
  return true;
}

// ---- eating: LOCK AND KEY only lets things in through your front
export function ruleMouth(G, x, y) {
  if (!on('lock')) return true;
  const P = G.P; return Math.abs(angDiff(Math.atan2(y - P.y, x - P.x), P.h)) < 1.25;
}
// ---- hunters: CAMOUFLAGE, they lose you while you keep still (unless they are right on top of you)
export const ruleSeen = (G, e, d) => !hidden() || d < e.r + G.P.r * 2.5;
// ---- you ate a piece of food (REPLICATION counts them)
export function ruleAte(G) {
  if (!on('bud') || ++S.fed < BUD_EVERY) return;
  S.fed = 0;
  const P = G.P, buds = G.allies.filter(a => a.bud).length; if (buds >= BUD_MAX) return;
  const a = P.h + PI + rnd(-.6, .6);
  G.allies.push({ x: P.x + Math.cos(a) * P.r, y: P.y + Math.sin(a) * P.r, vx: Math.cos(a) * 200, vy: Math.sin(a) * 200, cd: .8, h: a, bud: BUD_LIFE });
  G.ring({ x: P.x, y: P.y, r: P.r * .8, t: 0, dur: .6, col: TIERS[G.tier].col, blast: 50 }); G.burst(P.x, P.y, COL.wht, 10, 180, .35);
}

// ---- every frame, after you moved
export function ruleUpdate(G, dt, ix, iy, spd) {
  const P = G.P; S.ix = ix; S.iy = iy;
  if (S.ghost && (S.ghost.t += dt) > .5) S.ghost = null;
  if (on('orbit')) { const l = S.path[0]; if (!l || Math.hypot(P.x - l[0], P.y - l[1]) > P.r * .5) { S.path.unshift([P.x, P.y]); if (S.path.length > 70) S.path.length = 70; } }
  if (on('body')) bodyUpdate(G, dt);
  if (on('confine')) beadUpdate(G, dt);
  if (on('still')) {
    const moving = Math.hypot(ix, iy) > .12 || Math.hypot(P.vx, P.vy) > 60;
    const was = hidden(); S.still = moving ? 0 : S.still + dt;
    if (!was && hidden()) G.ring({ x: P.x, y: P.y, r: P.r * 1.5, t: 0, dur: .6, col: COL.wht, blast: -P.r * .4 });
  }
  if (on('accrete')) {   // your gravity: food and edible prey fall toward you
    const reach = 320 + P.r * 3;
    for (const f of G.foods) { const dx = P.x - f.x, dy = P.y - f.y, d = Math.hypot(dx, dy); if (d < reach && d > 1) { const g = 420 * (1 - d / reach) * dt / d; f.vx += dx * g; f.vy += dy * g; } }
    for (const e of G.enemies) { if (e.dead || P.r <= e.r * 1.08) continue; const dx = P.x - e.x, dy = P.y - e.y, d = Math.hypot(dx, dy); if (d < reach && d > 1) { const g = 260 * (1 - d / reach) * dt / d; e.vx += dx * g; e.vy += dy * g; } }
  }
  if (on('flock')) flockUpdate(G, dt);
  if (on('bud') || G.allies.some(a => a.bud)) { for (const a of G.allies) if (a.bud && (a.bud -= dt) <= 0) { a.dead = true; G.burst(a.x, a.y, TIERS[G.tier].col, 10, 160, .4); } if (G.allies.some(a => a.dead)) G.setAllies(G.allies.filter(a => !a.dead)); }
  if (S.twin) twinUpdate(G, dt, spd);
}

// BODY: your path is your body; a hunter that crosses it is cut (loses a third of itself)
function bodyUpdate(G, dt) {
  const P = G.P, t = S.tail, step = P.r * .42, n = Math.min(64, 26 + Math.round(P.mass * .8));
  if (!t.length || Math.hypot(P.x - t[0][0], P.y - t[0][1]) > step) { t.unshift([P.x, P.y]); if (t.length > n) t.length = n; }
  const w = P.r * .22;
  for (const e of G.enemies) {
    if (e.dead) continue; e.cutT = Math.max(0, (e.cutT || 0) - dt); if (e.cutT > 0) continue;
    for (let i = 4; i < t.length - 1; i++) {
      const [ax, ay] = t[i], [bx, by] = t[i + 1];
      if (Math.abs(e.x - ax) > e.r + step * 2 || Math.abs(e.y - ay) > e.r + step * 2) continue;
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1;
      const u = clamp(((e.x - ax) * dx + (e.y - ay) * dy) / L2, 0, 1), qx = ax + dx * u, qy = ay + dy * u, d = Math.hypot(e.x - qx, e.y - qy);
      if (d < e.r * .55 + w) {
        e.cutT = .7; const nx = (e.x - qx) / (d || 1), ny = (e.y - qy) / (d || 1);
        G.burst(qx, qy, COL.wht, 10, 240, .35); G.ring({ x: qx, y: qy, r: e.r * .5, t: 0, dur: .45, col: TIERS[G.tier].col, blast: 50 });
        G.damage(e, Math.max(.8, e.mass * CUT_K), nx * 400, ny * 400, qx, qy);
        break;
      }
    }
  }
}

// CONFINEMENT: held pieces hang behind you on elastic strings, each from the one before; they sweep up food
function beadUpdate(G, dt) {
  const P = G.P, held = G.held, B = S.beads;
  while (B.length < held.length) { const l = B[B.length - 1] || P; B.push({ x: l.x - Math.cos(P.h) * 30, y: l.y - Math.sin(P.h) * 30, vx: 0, vy: 0 }); }
  B.length = held.length;
  const L = 20 + P.r * .9, k = 1 - Math.exp(-dt * 3);
  B.forEach((b, i) => {
    const o = i ? B[i - 1] : P, dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy) || 1, pull = Math.max(0, d - L) * 26;
    b.vx += (-dx / d * pull) * dt; b.vy += (-dy / d * pull) * dt; b.vx -= b.vx * k; b.vy -= b.vy * k;
    b.x += b.vx * dt; b.y += b.vy * dt;
    if (d > L * 3) { b.x = o.x + dx / d * L * 3; b.y = o.y + dy / d * L * 3; }
    for (const f of G.foods) if (!f.dead && Math.abs(f.x - b.x) < 22 && Math.abs(f.y - b.y) < 22 && Math.hypot(f.x - b.x, f.y - b.y) < 16 + f.r) { f.dead = true; G.feed(.09); G.burst(f.x, f.y, TIERS[G.tier].food, 4, 110, .3); }
  });
}
// true when CONFINEMENT drew the held pieces itself
export function ruleHeld(G) {
  if (!on('confine') || !S.beads.length) return false;
  const ctx = R.ctx, LW = R.LW, P = G.P, A = G.A, held = G.held, col = mix(TIERS[G.tier].col, COL.wht, .3);
  ctx.strokeStyle = rgba(col, .6 * A); ctx.lineWidth = 1.4 * LW; ctx.beginPath(); ctx.moveTo(P.x, P.y);
  S.beads.forEach((b, i) => {   // a gluon string that sags and wriggles
    const o = i ? S.beads[i - 1] : P, mx = (o.x + b.x) / 2, my = (o.y + b.y) / 2, nx = -(b.y - o.y) * .18, ny = (b.x - o.x) * .18, w = Math.sin(G.T * 7 + i * 1.7);
    ctx.quadraticCurveTo(mx + nx * w, my + ny * w, b.x, b.y);
  });
  ctx.stroke();
  S.beads.forEach((b, i) => held[i] && drawPiece(held[i].type, b.x, b.y, 12, G.T, i, A));
  return true;
}

// FLOCKING: food steers toward one of five slow flocks that wander the arena
function flockUpdate(G, dt) {
  const F = S.flocks; if (!F.length) return;
  for (const f of F) {
    f.turn += rnd(-1, 1) * dt; f.turn = clamp(f.turn, -.6, .6); f.h += f.turn * dt;
    const r = Math.hypot(f.x, f.y); if (r > ARENA * .72) f.h += angDiff(Math.atan2(-f.y, -f.x), f.h) * dt * 2;
    f.x += Math.cos(f.h) * 70 * dt; f.y += Math.sin(f.h) * 70 * dt;
  }
  for (const f of G.foods) {
    const L = F[(f.seed * 7 | 0) % F.length], a = f.seed * 11 + G.T * .8 * (f.seed > 4.5 ? 1 : -1), rr = 40 + (f.seed % 1) * 90;
    const tx = L.x + Math.cos(a) * rr, ty = L.y + Math.sin(a) * rr, dx = tx - f.x, dy = ty - f.y, d = Math.hypot(dx, dy) || 1, s = Math.min(1, d / 200) * 160;
    f.vx += (dx / d * s - f.vx) * dt * 1.4; f.vy += (dy / d * s - f.vy) * dt * 1.4;
  }
}

// DIVISION (reworked 2026-12-05, Bob: "the dash were you split yourself needs to be reworked"; he picked a dash plus a
// helper twin). It was: the dash threw you backwards, a twin copied your stick for 3.6 s, both halves were .71 of your
// size, and a hit on the twin was a hit on you. Now the dash is the usual dash; the twin (SPLIT_K of your radius, you
// stay full size) hunts on its own for TWIN_T seconds, the nearest food or prey it can swallow within TWIN_SEEK of it
// and of you, then swims home and merges. A hunter or the apex touching it only sends it home early.
function twinPick(G, w, r) {
  const P = G.P; let best = null, bd = TWIN_SEEK;
  for (const f of G.foods) { if (f.dead) continue; const d = Math.hypot(f.x - w.x, f.y - w.y); if (d < bd) { bd = d; best = f; } }
  for (const e of G.enemies) { if (e.dead || r <= e.r * 1.08) continue; const d = Math.hypot(e.x - w.x, e.y - w.y) * .7; if (d < bd) { bd = d; best = e; } }   // prey counts as nearer: it is worth more
  return best;
}
function twinUpdate(G, dt, spd) {
  const P = G.P, w = S.twin, r = P.r * SPLIT_K; w.t += dt; w.hurt = Math.max(0, w.hurt - dt);
  if (w.t > TWIN_T) w.home = true;
  let tx = null, ty = null, v = spd * TWIN_SP;
  if (w.home) { tx = P.x; ty = P.y; v = Math.max(v * 1.6, 1100); }
  else if (w.t > .3) {
    if ((w.re -= dt) <= 0 || (w.tgt && w.tgt.dead)) { w.re = .25; w.tgt = twinPick(G, w, r); }
    if (w.tgt) { tx = w.tgt.x; ty = w.tgt.y; }
    else { w.h += Math.sin(w.t * 2.3) * dt * 1.5; tx = w.x + Math.cos(w.h) * 200; ty = w.y + Math.sin(w.h) * 200; }   // nothing to hunt: it roams on (2026-12-11, Bob: "when I split I'm just dragging it"; it used to trail you)
  }
  if (tx !== null) { const dx = tx - w.x, dy = ty - w.y, d = Math.hypot(dx, dy) || 1, k = 1 - Math.exp(-dt * 6); w.vx += (dx / d * v - w.vx) * k; w.vy += (dy / d * v - w.vy) * k; }
  else { const k = Math.exp(-dt * 2); w.vx *= k; w.vy *= k; }
  w.x += w.vx * dt; w.y += w.vy * dt;
  const rr = Math.hypot(w.x, w.y); if (rr > ARENA - r) { w.x *= (ARENA - r) / rr; w.y *= (ARENA - r) / rr; }
  if (Math.hypot(w.vx, w.vy) > 25) w.h = Math.atan2(w.vy, w.vx);
  if (w.home) { if (Math.hypot(P.x - w.x, P.y - w.y) < P.r + r * .5) merge(G); return; }
  const mr = r * 2.2;
  for (const f of G.foods) {
    if (f.dead) continue; const d = Math.hypot(f.x - w.x, f.y - w.y);
    if (d < mr && d > 1) { const pull = 130 * dt / d; f.x -= (f.x - w.x) * pull; f.y -= (f.y - w.y) * pull; }
    if (d < r + f.r) { f.dead = true; G.feed(.09); G.burst(f.x, f.y, TIERS[G.tier].food, 4, 110, .3); }
  }
  const sent = () => { w.home = true; w.hurt = .5; w.tgt = null; G.burst(w.x, w.y, COL.wht, 10, 200, .35); G.ring({ x: w.x, y: w.y, r, t: 0, dur: .4, col: COL.danger }); };
  for (const e of G.enemies) {
    if (e.dead) continue; const d = Math.hypot(e.x - w.x, e.y - w.y);
    if (r > e.r * 1.08 && d < r * .9 + e.r * .3) { e.x = P.x + (e.x - w.x); e.y = P.y + (e.y - w.y); G.eatEnemy(e); }   // (its gulp plays as if you ate it)
    else if (e.r > r * 1.05 && d < e.r * .8 + r * .6) { sent(); return; }
  }
  const b = G.boss;
  if (b && !b.prey && Math.hypot(b.x - w.x, b.y - w.y) < b.r * .8 + r * .5) sent();
}
function merge(G) {
  const P = G.P; S.twin = null;
  G.ring({ x: P.x, y: P.y, r: P.r, t: 0, dur: .6, col: COL.wht, blast: 30 }); G.burst(P.x, P.y, TIERS[G.tier].col, 14, 200, .4);
}

// ---- drawing, under you (world coordinates)
export function ruleDraw(G, pa) {
  if (!S.on.size && !S.twin && !S.ghost) return;
  const ctx = R.ctx, LW = R.LW, P = G.P, A = G.A * pa, T = G.T, col = TIERS[G.tier].col;
  if (on('orbit') && S.path.length > 2) {   // the path you have flown, so the curve reads
    ctx.setLineDash([3 * LW, 9 * LW]); ctx.strokeStyle = rgba(mix(col, COL.wht, .4), .5 * A); ctx.lineWidth = 1.5 * LW;
    ctx.beginPath(); S.path.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke(); ctx.setLineDash([]);
  }
  if (on('body') && S.tail.length > 2) {   // a feathered body, thick at you and thin at the tip
    const t = S.tail, n = t.length, segs = 4;
    for (let s = 0; s < segs; s++) {
      const i0 = Math.floor(n * s / segs), i1 = Math.min(n - 1, Math.floor(n * (s + 1) / segs) + 1), k = 1 - s / segs;
      ctx.strokeStyle = rgba(col, .85 * k * A); ctx.lineWidth = P.r * (.34 * k + .06); ctx.beginPath();
      for (let i = i0; i <= i1; i++) i > i0 ? ctx.lineTo(t[i][0], t[i][1]) : ctx.moveTo(t[i][0], t[i][1]); ctx.stroke();
    }
    ctx.strokeStyle = rgba(COL.wht, .55 * A); ctx.lineWidth = 1.2 * LW; ctx.beginPath();
    for (let i = 3; i < n - 1; i += 2) {
      const [ax, ay] = t[i], [bx, by] = t[i + 1], a = Math.atan2(by - ay, bx - ax), L = P.r * .42 * (1 - i / n) + P.r * .08, sw = Math.sin(T * 6 - i * .5) * .35;
      for (const sd of [-1, 1]) { ctx.moveTo(ax, ay); ctx.lineTo(ax + Math.cos(a + sd * (1.9 + sw)) * L, ay + Math.sin(a + sd * (1.9 + sw)) * L); }
    }
    ctx.stroke();
  }
  if (on('grid')) {   // the six ways you can go; the one you are going lights up
    const m = Math.hypot(S.ix, S.iy), cur = m > .05 ? Math.round(Math.atan2(S.iy, S.ix) / (PI / 3)) : 99;
    ctx.lineWidth = 1.2 * LW;
    for (let i = 0; i < 6; i++) {
      const a = i * PI / 3, on = ((cur % 6) + 6) % 6 === i, r0 = P.r * 1.35, r1 = P.r * (on ? 2.6 : 1.9);
      ctx.strokeStyle = rgba(on ? COL.wht : col, (on ? .75 : .3) * A); ctx.beginPath(); ctx.moveTo(P.x + Math.cos(a) * r0, P.y + Math.sin(a) * r0); ctx.lineTo(P.x + Math.cos(a) * r1, P.y + Math.sin(a) * r1); ctx.stroke();
    }
  }
  if (on('lock')) {   // your mouth: the arc you eat through
    const r = P.r * 1.35; ctx.strokeStyle = rgba(mix(col, COL.wht, .5), .85 * A); ctx.lineWidth = 2.4 * LW;
    ctx.beginPath(); ctx.arc(P.x, P.y, r, P.h - 1.25, P.h + 1.25); ctx.stroke();
    ctx.lineWidth = 1.2 * LW; ctx.beginPath();
    for (const s of [-1, 1]) { const a = P.h + s * 1.25; ctx.moveTo(P.x + Math.cos(a) * r, P.y + Math.sin(a) * r); ctx.lineTo(P.x + Math.cos(a) * r * 1.25, P.y + Math.sin(a) * r * 1.25); }
    ctx.stroke();
  }
  if (on('still') && hidden()) {   // hidden: a dim dashed shell
    ctx.setLineDash([3 * LW, 7 * LW]); ctx.lineDashOffset = T * 6 * LW; ctx.strokeStyle = rgba(COL.wht, .7 * G.A); ctx.lineWidth = 1.6 * LW;
    ctx.beginPath(); ctx.arc(P.x, P.y, P.r * 1.5, 0, TAU); ctx.stroke(); ctx.strokeStyle = rgba(col, .4 * G.A); ctx.beginPath(); ctx.arc(P.x, P.y, P.r * 1.9, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  }
  if (S.ghost) {   // QUANTUM LEAP: where you were, and a dotted smear to where you are
    const g = S.ghost, u = g.t / .5, a = (1 - u) * A;
    (G.asHero || (f => f()))(() => drawForm(FORMS[G.tier], g.x0, g.y0, g.r * (1 + u * .5), T, g.h, 0, a * .6));
    ctx.fillStyle = rgba(mix(col, COL.wht, .5), a);
    for (let i = 1; i < 14; i++) { const v = i / 14, x = g.x0 + (g.x1 - g.x0) * v + Math.sin(i * 12.9 + g.x0) * g.r * .3, y = g.y0 + (g.y1 - g.y0) * v + Math.cos(i * 7.3 + g.y0) * g.r * .3; ctx.beginPath(); ctx.arc(x, y, 2.2 * LW, 0, TAU); ctx.fill(); }
  }
  if (S.twin) {   // DIVISION: the other half, on a thread back to you
    const w = S.twin, a = A * (w.hurt > 0 && Math.sin(T * 40) > 0 ? .35 : 1);
    (G.asHero || (f => f()))(() => drawForm(FORMS[G.tier], w.x, w.y, P.r * SPLIT_K, T + 1.3, w.h, 1, a));   // in your colour (game.js asHero)
    const sp = Math.hypot(w.vx, w.vy), rr = P.r * SPLIT_K;   // (no thread back to you: it is loose; a speed streak behind it)
    if (sp > 60) { const L = Math.min(rr * 3, sp * .09), ux = w.vx / sp, uy = w.vy / sp; ctx.strokeStyle = rgba(col, .35 * a); ctx.lineWidth = rr * .5; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(w.x - ux * rr * .4, w.y - uy * rr * .4); ctx.lineTo(w.x - ux * (rr * .4 + L), w.y - uy * (rr * .4 + L)); ctx.stroke(); ctx.lineCap = 'butt'; }
  }
}

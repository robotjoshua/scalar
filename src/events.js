// Level events: every half minute or so something happens, so the middle of a scale never goes flat.
//   BLOOM      food floods one spot nearby; idle hunters drift there too. Get there first.
//   MIGRATION  a school of small prey crosses the arena and leaves; catch what you can.
//   SHADOW     something vast from two scales up drifts across. Its body hurts and its wake shoves,
//              but it sheds food behind it. (Not while the apex is alive: one giant at a time.)
// game.js hands in G (live getters plus spawnFood / spawnFish / hurt) and keeps one state object per scale.
import { TAU, PI, ARENA, rnd, clamp, ease, rgba, mix } from './util.js';
import { COL, TIERS, FORMS } from './data.js';
import { teeth } from './access.js';
import { R, drawForm } from './render/forms.js';

export const EVENTS = {
  bloom: { name: 'BLOOM', line: 'FOOD IS BLOOMING  ·  GET THERE FIRST' },
  migration: { name: 'MIGRATION', line: 'A SCHOOL IS PASSING  ·  CATCH WHAT YOU CAN' },
  shadow: { name: 'SOMETHING VAST', line: 'STAY OUT OF ITS WAY  ·  EAT WHAT IT SHEDS' },
};
const KINDS = Object.keys(EVENTS);
const FIRST = [16, 22], GAP = [24, 34];   // seconds into a scale for the first, then between events
const hyp = Math.hypot;
const inArena = (x, y, k = .82) => { const r = hyp(x, y), m = ARENA * k; return r > m ? [x * m / r, y * m / r] : [x, y]; };

export const newEvents = () => ({ cur: null, next: rnd(...FIRST), bag: [] });

export function updateEvents(G, S, dt) {
  if (S.cur) { STEP[S.cur.k](G, S.cur, dt); S.cur.t += dt; if (S.cur.done) { S.cur = null; S.next = rnd(...GAP); } return; }
  if (G.busy || (S.next -= dt) > 0) return;
  startEvent(G, S);
}
// k: force one (test hook); otherwise the next from a shuffled bag. While the apex is alive only the bloom (food) may
// start: a migration dropped 9 fish into the fight and the shadow is too much on top of it (2026-12-02, Bob: "too many
// enemies are spawning during boss fight")
export function startEvent(G, S, k) {
  if (!k) {
    if (!S.bag.length) { S.bag = KINDS.slice(); for (let i = S.bag.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [S.bag[i], S.bag[j]] = [S.bag[j], S.bag[i]]; } }
    const i = S.bag.findIndex(q => !G.boss || q === 'bloom');
    if (i < 0) { S.next = 6; return; }
    k = S.bag.splice(i, 1)[0];
  }
  S.cur = START[k](G); S.cur.k = k; S.cur.t = 0;
  G.announce(k);
}

// ------------------------------------------------------------------ start
const START = {
  bloom(G) {
    const P = G.P, a = rnd(0, TAU), d = rnd(450, 750) * (P.r / 22) ** .3;
    const [x, y] = inArena(P.x + Math.cos(a) * d, P.y + Math.sin(a) * d, .78);
    return { x, y, dur: 14, left: 60, tick: 0, rad: 150 + P.r * 2 };
  },
  migration(G) {
    const P = G.P, dir = rnd(0, TAU), ux = Math.cos(dir), uy = Math.sin(dir), side = rnd(-260, 260);
    // it enters from off screen behind you and swims past within reach
    const [sx, sy] = inArena(P.x - ux * 900 - uy * side, P.y - uy * 900 + ux * side, .9);
    const n = 9, m = P.mass * rnd(.1, .15), sp = 250 * (P.r / 22) ** .1, form = G.species.length ? G.species[Math.random() * G.species.length | 0] : null, fish = [];
    for (let i = 0; i < n; i++) {   // a V, pointing the way it swims
      const row = Math.ceil(i / 2), lat = (i % 2 ? 1 : -1) * row * 34, back = row * 42;
      fish.push(G.spawnFish(m * rnd(.85, 1.15), sx - ux * back - uy * lat, sy - uy * back + ux * lat, { dir, sp }, form));
    }
    return { dir, fish, dur: 22 };
  },
  shadow(G) {
    const P = G.P, dir = rnd(0, TAU), ux = Math.cos(dir), uy = Math.sin(dir), off = rnd(-160, 160);
    const cx = P.x - uy * off, cy = P.y + ux * off, L = ARENA * 1.35;
    return { dir, x0: cx - ux * L, y0: cy - uy * L, len: L * 2, x: cx - ux * L, y: cy - uy * L, R: P.r * 5.5, warn: 2.4, sp: 230 * (P.r / 22) ** .25, shed: 0, form: FORMS[G.tier + 2] || FORMS[G.tier + 1], seed: rnd(0, 9) };
  },
};

// ------------------------------------------------------------------ update
const STEP = {
  bloom(G, e, dt) {
    if (e.left > 0 && (e.tick -= dt) <= 0) { e.tick = .12; const n = Math.min(4, e.left); e.left -= n; G.spawnFood(e.x + rnd(-20, 20), e.y + rnd(-20, 20), n, e.rad * 1.3, true); }
    if (e.t > e.dur) e.done = true;
  },
  migration(G, e, dt) {
    e.fish = e.fish.filter(f => !f.dead);
    if (!e.fish.length) { e.done = true; return; }
    if (e.t > e.dur) { for (const f of e.fish) { f.dead = true; f.gone = true; } e.done = true; }
  },
  shadow(G, e, dt) {
    if (e.t < e.warn) return;
    const P = G.P, ux = Math.cos(e.dir), uy = Math.sin(e.dir);
    const u = Math.min(e.len, (e.t - e.warn) * e.sp); e.x = e.x0 + ux * u; e.y = e.y0 + uy * u;
    if (u >= e.len) { e.done = true; return; }
    // its wake shoves you and everything else aside; its body hurts
    const wake = e.R * 1.3, push = (o, k) => { const dx = o.x - e.x, dy = o.y - e.y, d = hyp(dx, dy); if (d < wake && d > 1) { const g = 620 * k * (1 - d / wake); o.vx += dx / d * g * dt; o.vy += dy / d * g * dt; } return d; };
    if (push(P, 1) < e.R * .55 + P.r * .4) G.hurt(e.x, e.y);
    for (const en of G.enemies) push(en, 1.4);
    // it sheds as it goes: crumbs fall off its back
    if ((e.shed -= dt) <= 0) { e.shed = .28; G.spawnFood(e.x - ux * e.R * .55 + rnd(-e.R * .3, e.R * .3) * -uy, e.y - uy * e.R * .55 + rnd(-e.R * .3, e.R * .3) * ux, 2, 90); }
  },
};

// how a school fish swims (game.js calls this instead of the usual hunt / flee / wander)
export function fishHeading(f, P, T) {
  let want = f.school.dir + .25 * Math.sin(T * 1.3 + f.seed);
  const dx = f.x - P.x, dy = f.y - P.y, d = hyp(dx, dy);
  if (d < 240 + P.r * 2 && P.r > f.r * 1.08) want += .9 * Math.sign(Math.sin(Math.atan2(dy, dx) - f.school.dir) || 1) * (1 - d / (240 + P.r * 2));   // swerves away from you, but keeps going
  return want;
}

// where to point the off-screen arrow, if anywhere
export function eventMark(S) {
  const e = S.cur; if (!e) return null;
  if (e.k === 'bloom') return e.t < e.dur * .7 ? { x: e.x, y: e.y, r: e.rad } : null;
  if (e.k === 'migration') { if (!e.fish.length) return null; let x = 0, y = 0; for (const f of e.fish) { x += f.x; y += f.y; } return { x: x / e.fish.length, y: y / e.fish.length, r: 60 }; }
  return e.t >= e.warn ? { x: e.x, y: e.y, r: e.R, danger: true } : null;
}

// ------------------------------------------------------------------ draw (world space, under the creatures)
export function drawEvents(G, S) {
  const e = S.cur; if (!e) return;
  const ctx = G.ctx, T = G.T, A = G.A, LW = R.LW, col = TIERS[G.tier].col;
  if (e.k === 'bloom') {
    const a = A * Math.min(1, e.t * 2, (e.dur - e.t) / 2), fc = TIERS[G.tier].food;
    const g = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, e.rad * 1.4); g.addColorStop(0, rgba(fc, .1 * a)); g.addColorStop(1, rgba(fc, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(e.x, e.y, e.rad * 1.4, 0, TAU); ctx.fill();
    for (let i = 0; i < 3; i++) { const k = ((T * .5 + i / 3) % 1); ctx.strokeStyle = rgba(fc, .5 * (1 - k) * a); ctx.lineWidth = 1.5 * LW; ctx.beginPath(); ctx.arc(e.x, e.y, e.rad * (.3 + k), 0, TAU); ctx.stroke(); }
    return;
  }
  if (e.k !== 'shadow') return;
  const ux = Math.cos(e.dir), uy = Math.sin(e.dir), nx = -uy, ny = ux, hw = e.R * .55;
  if (e.t < e.warn + 1) {   // the lane it will take: drawn first, fading as it arrives
    const a = A * Math.min(1, e.t * 2) * (e.t < e.warn ? 1 : 1 - (e.t - e.warn));
    ctx.setLineDash([18 * LW, 12 * LW]); ctx.lineDashOffset = -T * 120 * LW; ctx.strokeStyle = rgba(COL.danger, .55 * a); ctx.lineWidth = 2 * LW; ctx.beginPath();
    for (const s of [-1, 1]) { ctx.moveTo(e.x0 + nx * hw * s, e.y0 + ny * hw * s); ctx.lineTo(e.x0 + ux * e.len + nx * hw * s, e.y0 + uy * e.len + ny * hw * s); }
    ctx.stroke(); ctx.setLineDash([]);
  }
  if (e.t < e.warn) return;
  const u = (e.t - e.warn) * e.sp, a = A * Math.min(1, u / (e.R * 2), (e.len - u) / (e.R * 2));
  // a vast, dim body: it belongs to a bigger world, passing through this one
  const g = ctx.createRadialGradient(e.x, e.y, e.R * .2, e.x, e.y, e.R * 1.3); g.addColorStop(0, rgba(mix(col, [0, 0, 0], .5), .14 * a)); g.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(e.x, e.y, e.R * 1.3, 0, TAU); ctx.fill();
  drawForm(e.form, e.x, e.y, e.R, T * .35, e.dir, e.seed, a * .24, [40, 40, 60], .35);   // dim and cooled: it belongs to a bigger world
  ctx.setLineDash([10 * LW, 10 * LW]); ctx.lineDashOffset = T * 30 * LW; ctx.strokeStyle = rgba(COL.danger, .35 * a); ctx.lineWidth = 1.5 * LW;
  ctx.beginPath(); ctx.arc(e.x, e.y, hw, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  if (G.marks) teeth(ctx, e.x, e.y, hw, LW, T, a, .5, e.seed);   // danger marks: its body hurts
}

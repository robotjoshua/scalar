// Accessibility (2026-12-02, Bob: "make SCALAR playable by more people"). Three settings, all in SETTINGS:
//   ONE THUMB: you only steer. You fire straight ahead, the way you are swimming, whenever a shot that way would hit a
//     hunter or an apex weak point (autoTarget with S.ahead; since 2026-12-05, Bob: "shoot in direction you are
//     going"; it used to turn and aim at targets round you). A quick tap dashes and BOOST is a single button by the
//     stick. Two-stick play is unchanged.
//   DANGER MARKS: threats read without colour. Anything that can eat you wears a ring of teeth (teeth), its
//     bullets are spiked, the apex wears teeth outside its hatched band, a hit hatches the screen edge
//     (hurtEdge). What you can eat keeps its dashed ring. On by default.
//   ASSIST: OFF / LOW / HIGH (ASSIST below). Scoring is unchanged, but the run card says ASSIST.
// game.js calls in; nothing here holds game state except the auto-aim's lock.
import { TAU, PI, clamp, rgba, mix, angDiff } from './util.js';
import { COL } from './data.js';

// ------------------------------------------------------------------ assist
export const ASSIST_NAMES = ['OFF', 'LOW', 'HIGH'];
// loss: mass a hit takes · lunge: a hunter's lunge burst (and the apex chaser's) · bullet: apex bullet speed ·
// inv: how long you can't be hit again afterwards
export const ASSIST = [
  { loss: 1, lunge: 1, bullet: 1, inv: 1 },
  { loss: .7, lunge: .82, bullet: .8, inv: 1.35 },
  { loss: .45, lunge: .66, bullet: .62, inv: 1.75 },
];
export const assistOf = n => ASSIST[clamp(n | 0, 0, 2)];

// ------------------------------------------------------------------ danger marks
// a ring of outward teeth at radius r: k = 0 idle, .5 hunting you, 1 lunging. One path.
// Threat colours (2026-12-11, Bob: "lets have some more coloration on the bad guys indicators"): the teeth go from amber
// (bigger than you, not after you) through hot orange (hunting you) to a red flashing toward white (lunging), and the
// teeth are filled, not only outlined, so the ring reads as a band of colour. All three stay light enough for protanopes
// (pure red reads near black to them), and the shape still carries it without colour.
const T_IDLE = [255, 184, 64], T_HUNT = [255, 104, 40], T_LUNGE = [255, 52, 72];
export function threatCol(k, T = 0) {
  if (k <= .5) return mix(T_IDLE, T_HUNT, k / .5);
  const c = mix(T_HUNT, T_LUNGE, (k - .5) / .5); return mix(c, COL.wht, (k - .5) * (.3 + .3 * Math.sin(T * 22)));
}
export function teeth(ctx, x, y, r, LW, T, a, k = 0, seed = 0) {
  if (a <= .01) return;
  const n = clamp(Math.round(TAU * r / (13 * LW)), 12, 48), h = (4.5 + 3 * k) * LW + r * (.05 + .07 * k), rot = seed + T * (k > 0 ? .5 + k : 0), col = threatCol(k, T);
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const q = rot + i * TAU / n, q2 = q + PI / n, q3 = q + TAU / n;
    ctx.moveTo(x + Math.cos(q) * r, y + Math.sin(q) * r); ctx.lineTo(x + Math.cos(q2) * (r + h), y + Math.sin(q2) * (r + h)); ctx.lineTo(x + Math.cos(q3) * r, y + Math.sin(q3) * r); ctx.closePath();
  }
  // outlined, not filled (Bob: "make the danger triangle shape outlined"; filled .3-.6 since earlier the same day)
  ctx.strokeStyle = rgba(col, a * (.75 + .25 * k)); ctx.lineWidth = (1.3 + .6 * k) * LW; ctx.stroke();
}
// a spiked star round a bullet (GPU path; the canvas-2D sprite bakes the same star in)
export function spikes(ctx, x, y, r, LW, rot, a, n = 6) {
  ctx.strokeStyle = rgba(COL.wht, .8 * a); ctx.lineWidth = 1.3 * LW; ctx.beginPath();
  for (let i = 0; i <= n * 2; i++) { const q = rot + i * PI / n, rr = i % 2 ? r * 1.05 : r * 1.9; i ? ctx.lineTo(x + Math.cos(q) * rr, y + Math.sin(q) * rr) : ctx.moveTo(x + Math.cos(q) * rr, y + Math.sin(q) * rr); }
  ctx.stroke();
}
export function spikeSprite(c, s) {   // draws spikes() into a 2D sprite of size s (bullet radius = s / 4)
  const r = s / 4, m = s / 2; c.strokeStyle = 'rgba(255,255,255,.8)'; c.lineWidth = 1.6; c.beginPath();
  for (let i = 0; i <= 12; i++) { const q = i * PI / 6, rr = i % 2 ? r * 1.05 : r * 1.9; i ? c.lineTo(m + Math.cos(q) * rr, m + Math.sin(q) * rr) : c.moveTo(m + Math.cos(q) * rr, m + Math.sin(q) * rr); }
  c.stroke();
}
// a hit: the screen edge is hatched for a moment (the red tint alone is lost on some eyes)
export function hurtEdge(ctx, W, H, k) {
  if (k <= .02) return;
  const d = 16 * k + 6, s = 14;
  ctx.save(); ctx.strokeStyle = `rgba(255,255,255,${(.55 * k).toFixed(3)})`; ctx.lineWidth = 2; ctx.beginPath();
  for (let x = -d; x < W + d; x += s) { ctx.moveTo(x, 0); ctx.lineTo(x + d, d); ctx.moveTo(x, H); ctx.lineTo(x + d, H - d); }
  for (let y = d; y < H - d; y += s) { ctx.moveTo(0, y); ctx.lineTo(d, y + d); ctx.moveTo(W, y); ctx.lineTo(W - d, y + d); }
  ctx.stroke(); ctx.restore();
}

// ------------------------------------------------------------------ one thumb: auto-aim
// How far this scale's weapon reaches (shots slow down by `drag` each frame).
export function weaponRange(Wp, sc) {
  if (Wp.beam) return Wp.beam * sc ** .5;
  const v = Wp.sp * sc ** .35, N = Wp.life * 60, dr = Wp.drag || 1;
  return dr < 1 ? v / 60 * (1 - dr ** N) / (1 - dr) : v * Wp.life;
}
// Picks what to shoot, in this order: an open weak point of the apex (or its body once one point is left, or a
// devourer that is inhaling); a hunter about to reach you; something you can eat (but not what is close enough to
// just swallow); then hunters closing in. Keeps its target for a moment so the aim doesn't flick about.
// S = { P, boss, enemies, wpPos, wpOpen, lastPoint, range, shotSp, dt, ahead }. Returns { x, y, r, e } or null.
// With S.ahead (an angle: the way you are going) only what a shot fired straight that way would hit counts, and
// prey is left alone (you would rather eat it, and every shot costs a little mass).
let lock = null, lockT = 0;
export function autoTarget(S) {
  const { P, boss, enemies, range } = S, hyp = Math.hypot;
  lockT = Math.max(0, lockT - S.dt);
  const cands = [], ah = S.ahead, ux = Math.cos(ah ?? 0), uy = Math.sin(ah ?? 0);   // [priority, distance, target]
  const inLine = (x, y, r) => { if (ah === undefined) return true; const dx = x - P.x, dy = y - P.y, f = dx * ux + dy * uy; return f > 0 && Math.abs(dx * uy - dy * ux) < r + P.r * .25 + 6; };
  if (boss && !boss.prey && boss.born > .5) {
    const last = S.lastPoint(boss), inhale = boss.kind === 'devourer' && boss.ph === 'inhale';
    for (const p of boss.pts) {
      if (p.hp <= 0 || !S.wpOpen(p, P.x, P.y)) continue;
      const [x, y] = S.wpPos(p), d = hyp(x - P.x, y - P.y);
      if (d < range * 1.05 && inLine(x, y, boss.r * .2)) cands.push([0, d, { x, y, r: boss.r * .2, key: p }]);
    }
    if ((last || inhale) && !cands.length) { const d = hyp(boss.x - P.x, boss.y - P.y) - boss.r * .6; if (d < range && inLine(boss.x, boss.y, boss.r * .6)) cands.push([0, d, { x: boss.x, y: boss.y, r: boss.r * .5, key: boss, vx: boss.vx, vy: boss.vy }]); }
    else if (ah !== undefined && !cands.length) { const d = hyp(boss.x - P.x, boss.y - P.y) - boss.r * .8; if (d < range && inLine(boss.x, boss.y, boss.r * .8)) cands.push([1, d, { x: boss.x, y: boss.y, r: boss.r * .5, key: boss, vx: boss.vx, vy: boss.vy }]); }   // ahead: swimming at the apex fires at it (body shots knock its extra mass off)
  }
  for (const e of enemies) {
    if (e.dead || (e.born ?? 1) < .6) continue;
    const d = hyp(e.x - P.x, e.y - P.y), gap = d - e.r - P.r;
    if (d - e.r * .6 > range || !inLine(e.x, e.y, e.r)) continue;
    const bigger = e.r > P.r * 1.05, edible = P.r > e.r * 1.08;
    if (bigger && e.chase && (gap < P.r * 1.5 + 90 || e.lunge > 0)) cands.push([1, gap, { x: e.x, y: e.y, r: e.r, e, key: e }]);
    else if (edible && !e.school && gap > P.r * 1.6 + 40 && ah === undefined) cands.push([2, d, { x: e.x, y: e.y, r: e.r, e, key: e }]);
    else if (bigger && e.chase) cands.push([3, gap, { x: e.x, y: e.y, r: e.r, e, key: e }]);
  }
  if (!cands.length) { lock = null; return null; }
  cands.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let pick = cands[0];
  if (lock && lockT > 0) { const keep = cands.find(c => c[2].key === lock.key); if (keep && keep[0] <= pick[0]) pick = keep; }   // stay on it unless something more urgent comes up
  if (!lock || pick[2].key !== lock.key) lockT = .45;
  lock = pick[2];
  // lead a moving target a little (half the flight time: shots also carry some of your own speed)
  const t = pick[2], vx = t.e ? t.e.vx : t.vx || 0, vy = t.e ? t.e.vy : t.vy || 0, ft = Math.min(.5, hyp(t.x - P.x, t.y - P.y) / Math.max(200, S.shotSp)) * .5;
  return { x: t.x + vx * ft, y: t.y + vy * ft, r: t.r, e: t.e || null, tx: t.x, ty: t.y };
}
export function resetAuto() { lock = null; lockT = 0; }
// the lock-on mark: four corner brackets round the target that close in when it is fresh
export function drawLock(ctx, t, LW, T, col, a = 1) {
  if (!t) return;
  const q = Math.max(t.r * 1.35, 14 * LW) * (1 + .25 * Math.max(0, lockT - .2) * 4), L = q * .32;
  ctx.strokeStyle = rgba(mix(col, COL.wht, .5), .75 * a); ctx.lineWidth = 1.4 * LW; ctx.beginPath();
  for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const cx = t.tx + sx * q, cy = t.ty + sy * q; ctx.moveTo(cx, cy - sy * L); ctx.lineTo(cx, cy); ctx.lineTo(cx - sx * L, cy); }
  ctx.stroke();
}
// smooth the aim toward a target heading (both fire paths share it)
export const turnAim = (cur, want, dt, rate = 18) => cur === undefined ? want : cur + angDiff(want, cur) * (1 - Math.exp(-dt * rate));

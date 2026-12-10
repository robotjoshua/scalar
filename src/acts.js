// Enemy behaviours by body plan (2026-12-03, Bob: "should we add some other enemies? shooters?", then "do all").
// Every hunter used to chase and lunge. Now a generated species' body says what it does once it is bigger than you,
// so you read the threat from the shape:
//   SPITS   sphere, cage      keeps its distance, swells for a beat, then fires a slow spore; dash through one to eat it
//   INHALES maw               turns slowly to face you, then draws food (and you) into its mouth along a cone
//   STINGS  jelly, shell      drifts after you and leaves a trail of fading tentacles that sting
//   PACK    swimmer, chain    comes in twos and threes that spread out to flank you and lunge together
// Radial, branch, stalk and manta bodies, and each scale's own hand-drawn creature, chase and lunge as before.
// They replace chasers rather than add to them (the field's count is unchanged; a pack's mates fill free places).
// Loop 1 brings them in one per scale (INTRO, used by speciesFor in src/render/species.js), each labelled the first time
// it hunts you; from ORGANISM on, and in loop 2's three species per scale, any mix.
// A spore or a sting is a nip: about half a bite, and it keeps what you carry (game.js nip()).
import { TAU, PI, R0, clamp, rnd, angDiff, rgba } from './util.js';
import { COL } from './data.js';

export const ACT_OF = { sphere: 'spit', cage: 'spit', maw: 'inhale', jelly: 'sting', shell: 'sting', swimmer: 'pack', chain: 'pack' };
export const LABEL = { spit: 'SPITS', inhale: 'INHALES', sting: 'STINGS', pack: 'PACK' }, LABELS = Object.values(LABEL);
const plansOf = a => Object.keys(ACT_OF).filter(p => ACT_OF[p] === a);
const PLAIN = ['radial', 'branch', 'stalk', 'manta'];
// loop 1: QUARK and NUCLEUS only chasers, then one new behaviour a scale, then any
export const INTRO = ti => ti < 2 ? PLAIN : ti === 2 ? plansOf('sting') : ti === 3 ? plansOf('spit') : ti === 4 ? plansOf('inhale') : ti === 5 ? plansOf('pack') : null;
// what this enemy does (school fish, brood and apex bodies keep their own ways; no inhaling where gravity already pulls)
// (?noacts turns them off: every hunter chases, as before; for comparing with test/bot.cjs)
export const OFF = typeof location !== 'undefined' && /[?&]noacts/.test(location.search);
export const actOf = (e, gravity) => { const a = !OFF && e.sp && !e.school && !e.brood && !e.sp.apex ? ACT_OF[e.sp.plan] || null : null; return a === 'inhale' && gravity ? null : a; };

// Sharper (2026-12-10, Bob: "we need to increase the difficulty of the game"; a trace of 15 bot runs' hits had found
// 1 spore and no stings or inhaler bites, so they reshaped a scale without threatening you). Spores fly faster (230 ->
// 300), come sooner (cd 2.4-3.4 -> 1.9-2.8, tell .75 -> .65) and lead you properly (`lead` .85 of the full lead, was .5);
// the inhale reaches further (340 -> 380), pulls harder (170 -> 225, still under your swimming speed), turns to face you
// faster (.42 -> .55) and rests less (2.4 -> 1.9); stingers keep up better (.62 -> .75) and their trail lasts longer
// (3.2 -> 4.2 s, a knot every .16 s); packs close in tighter and faster (ring 150 -> 130, 1.12 -> 1.2) and lunge
// together more often (1.35 -> 1.05 s).
export const K = {
  spit: { hold: 290, cd: [1.9, 2.8], tell: .65, sp: 300, lead: .85, life: 3.4, max: 24 },
  inhale: { reach: 380, cone: .62, pull: 225, tell: .6, on: 2.4, off: 1.9, turn: .55 },
  sting: { every: .16, life: 4.2, sp: .75, max: 240 },
  pack: { gap: 1.2, ring: 130, cd: 1.05, sp: 1.2, mates: [1, 2] },
};
export const S = { spores: [], trail: [] };
export function reset() { S.spores.length = 0; S.trail.length = 0; }
const reach = e => K.inhale.reach + e.r * 1.4;
const holdD = e => K.spit.hold + e.r * 1.6;

// Steer one enemy that has an act (e.act). Sets e.aw (heading wanted, or null for the usual one), e.ak (speed
// factor) and e.at (turn factor). Returns whether the usual lunge may fire.
export function steer(G, e, dx, dy, d, dt, gravity) {
  e.aw = null; e.ak = 1; e.at = 1;
  if (e.flee) { e.tell = 0; e.ph = 0; return true; }
  const a = Math.atan2(dy, dx), P = G.P;
  if (e.act === 'spit') {
    if (!e.chase) { e.tell = 0; return false; }
    const hold = holdD(e), side = e.orbit || (e.seed > 4.5 ? 1 : -1);
    if (e.tell > 0) { e.aw = a; e.ak = .12; e.at = 2; if ((e.tell -= dt) <= 0) fire(G, e, d); return false; }
    e.aw = d < hold * .8 ? a + PI - side * .5 : d > hold * 1.25 ? a + side * .3 : a + side * PI / 2;
    e.ak = d < hold * 1.25 && d > hold * .8 ? .7 : 1;
    if (e.cd <= 0 && d < hold * 1.9 && (!G.boss || e.minion)) e.tell = K.spit.tell;   // (spitters hold fire while the apex fights you, all but the ones it releases: game.js releaseSpitter)
    return false;
  }
  if (e.act === 'inhale') {
    if (!e.chase) { if (e.ph) { e.ph = 0; e.cd = Math.max(e.cd, 1); } return false; }
    e.aw = a; e.at = K.inhale.turn;
    if (!e.ph) { e.ak = .55; if (e.cd <= 0 && d < reach(e) + P.r) { e.ph = 1; e.pt = K.inhale.tell; } }
    else if (e.ph === 1) { e.ak = .2; if ((e.pt -= dt) <= 0) { e.ph = 2; e.pt = K.inhale.on; } }
    else { e.ak = .1; pull(G, e, dt); if ((e.pt -= dt) <= 0) { e.ph = 0; e.cd = K.inhale.off; } }
    return false;
  }
  if (e.act === 'sting') {
    if (!e.chase) return true;
    e.ak = K.sting.sp; e.aw = a + .35 * Math.sin(G.T * .9 + e.seed);
    if ((e.drop = (e.drop || 0) - dt) <= 0) {
      e.drop = K.sting.every;
      S.trail.push({ x: e.x - Math.cos(e.h) * e.r * .75, y: e.y - Math.sin(e.h) * e.r * .75, r: Math.max(5, e.r * .2), t: 0, own: e, seed: e.seed, col: e.sp.col });
      if (S.trail.length > K.sting.max) S.trail.shift();
    }
    return false;
  }
  if (e.act === 'pack') {
    const g = e.pack; if (!g) return !gravity;
    if (g.t !== G.T) {   // once a frame: who in the pack is hunting, where they are, the shared lunge clock
      g.cd -= dt; g.t = G.T;
      g.live = g.m.filter(m => !m.dead); g.on = g.live.filter(m => m.chase);
      g.go = g.cd <= 0 && g.on.length > 1 && g.on.every(m => Math.hypot(m.x - P.x, m.y - P.y) < 330 + m.r);
      if (g.go) g.cd = K.pack.cd * (G.loop > 1 ? .8 : 1);
    }
    if (!e.chase) {   // together: the rest follow the first
      const L = g.live[0];
      if (L && L !== e && !e.flee) { const lx = L.x - e.x, ly = L.y - e.y; if (Math.hypot(lx, ly) > L.r * 3) { e.aw = Math.atan2(ly, lx); e.ak = 1.4; } else e.aw = L.h; }
      return false;
    }
    const n = g.on.length; if (n < 2) return !gravity;
    let cx = 0, cy = 0; for (const m of g.on) { cx += m.x; cy += m.y; } cx /= n; cy /= n;
    const i = g.on.indexOf(e), b = Math.atan2(cy - P.y, cx - P.x) + (i - (n - 1) / 2) * K.pack.gap, rr = P.r + e.r + K.pack.ring;
    const tx = P.x + Math.cos(b) * rr - e.x, ty = P.y + Math.sin(b) * rr - e.y;
    e.aw = Math.hypot(tx, ty) > 90 ? Math.atan2(ty, tx) : a; e.ak = K.pack.sp;
    if (g.go && !gravity && e.lunge <= 0) { e.lunge = .6; e.aw = a; }
    return false;
  }
  return true;
}

function fire(G, e, d) {
  const P = G.P, sp = K.spit.sp * (P.r / R0) ** .3 * (G.assist ? G.assist.bullet : 1), lead = d / sp * K.spit.lead;
  const ax = P.x + P.vx * lead - e.x, ay = P.y + P.vy * lead - e.y, a = Math.atan2(ay, ax);
  e.h = a; e.cd = rnd(...K.spit.cd) * (G.loop > 1 ? .8 : 1); e.kick = .25;
  const x = e.x + Math.cos(a) * e.r * .9, y = e.y + Math.sin(a) * e.r * .9;
  S.spores.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: clamp(e.r * .26, 7, P.r * .6), life: K.spit.life, spore: true, seed: e.seed });
  if (S.spores.length > K.spit.max) S.spores.shift();
  G.ring({ x, y, r: e.r * .35, t: 0, dur: .35, col: COL.danger }); G.sfx('zap');
}

function pull(G, e, dt) {
  const P = G.P, R = reach(e), mx = e.x + Math.cos(e.h) * e.r * .7, my = e.y + Math.sin(e.h) * e.r * .7;
  const inCone = (x, y, w) => { const qx = x - mx, qy = y - my, q = Math.hypot(qx, qy); return q < R + w && Math.abs(angDiff(Math.atan2(y - e.y, x - e.x), e.h)) < K.inhale.cone ? q : -1; };
  const q = inCone(P.x, P.y, P.r);
  if (q >= 0 && !G.busy) { const v = K.inhale.pull * (P.r / R0) ** .08 * (1 - q / (R + P.r)) ** .6; P.x -= (P.x - mx) / (q || 1) * v * dt; P.y -= (P.y - my) / (q || 1) * v * dt; e.pulling = 1; }
  for (const f of G.foods) { if (f.dead) continue; const qf = inCone(f.x, f.y, 0); if (qf > 0) { f.x -= (f.x - mx) / qf * 300 * dt; f.y -= (f.y - my) / qf * 300 * dt; } }
}

// spores and stings against you; the trail ages
export function update(G, dt) {
  const P = G.P;
  for (const q of S.spores) {
    q.x += q.vx * dt; q.y += q.vy * dt; q.life -= dt;
    if (Math.hypot(q.x - P.x, q.y - P.y) > P.r * .75 + q.r) continue;
    if (G.dashing) { q.life = 0; G.feed(.05); G.burst(q.x, q.y, COL.wht, 10, 180, .35); G.ring({ x: q.x, y: q.y, r: q.r * 2, t: 0, dur: .4, col: COL.wht }); G.sfx('pickup'); }   // dash through it: you eat it
    else if (P.inv <= 0) { q.life = 0; G.nip(q); }
  }
  if (S.spores.length) S.spores = S.spores.filter(q => q.life > 0);
  const life = K.sting.life;
  for (const n of S.trail) {
    n.t += dt;
    if (P.inv <= 0 && n.t > .25 && n.t < life * .85 && Math.abs(n.x - P.x) < n.r + P.r && Math.hypot(n.x - P.x, n.y - P.y) < n.r * (1 - n.t / life * .5) + P.r * .6 && n.own.r > P.r * 1.05) G.nip(n);
  }
  if (S.trail.length && S.trail[0].t > life) S.trail = S.trail.filter(n => n.t < life);
}

// tells and trails, under the enemies (world space; vx, vy: half the view, for culling)
export function drawUnder(G, ctx, LW, A, cam, vx, vy) {
  const life = K.sting.life, T = G.T;
  if (S.trail.length) {   // two thin strands that wave, with a dot of sting at each knot; fading with age
    for (let b = 0; b < 3; b++) {
      ctx.beginPath(); let last = new Map();
      for (const n of S.trail) {
        const k = n.t / life; if ((k * 3 | 0) !== b) continue;
        const p = last.get(n.own); last.set(n.own, n);
        if (!p || Math.abs(n.x - cam.x) > vx + 200 || Math.abs(n.y - cam.y) > vy + 200) continue;
        const h = Math.atan2(n.y - p.y, n.x - p.x), w = n.r * .9;
        for (const s of [-1, 1]) { const o = s * w * (.6 + .4 * Math.sin(T * 3 + n.seed + n.t * 4)), ox = -Math.sin(h) * o, oy = Math.cos(h) * o; ctx.moveTo(p.x + ox, p.y + oy); ctx.lineTo(n.x + ox, n.y + oy); }
      }
      ctx.strokeStyle = rgba(COL.danger, (.78 - b * .24) * A); ctx.lineWidth = 1.7 * LW; ctx.stroke();
    }
    ctx.fillStyle = rgba(COL.danger, .65 * A); ctx.beginPath();
    for (const n of S.trail) { if (Math.abs(n.x - cam.x) > vx + 50 || Math.abs(n.y - cam.y) > vy + 50) continue; const r = n.r * .28 * (1 - n.t / life); if (r > LW * .4) { ctx.moveTo(n.x + r, n.y); ctx.arc(n.x, n.y, r, 0, TAU); } }
    ctx.fill();
  }
  for (const e of G.enemies) {
    if (!e.act || e.dead || !e.chase || Math.abs(e.x - cam.x) > vx + 600 || Math.abs(e.y - cam.y) > vy + 600) continue;
    if (e.act === 'spit' && e.tell > 0) {   // it swells: a ring closes in on it and its mouth lights up
      const k = 1 - e.tell / K.spit.tell, mx = e.x + Math.cos(e.h) * e.r * .9, my = e.y + Math.sin(e.h) * e.r * .9;
      ctx.strokeStyle = rgba(COL.danger, (.3 + .6 * k) * A); ctx.lineWidth = (1.2 + 1.4 * k) * LW;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (2.1 - .9 * k), 0, TAU); ctx.stroke();
      ctx.fillStyle = rgba([255, 255, 230], (.4 + .6 * k) * A); ctx.beginPath(); ctx.arc(mx, my, Math.max(2 * LW, e.r * .14 * (.5 + k)), 0, TAU); ctx.fill();
    }
    if (e.act === 'inhale' && e.ph) {   // the cone it draws along: its two edges and streaks rushing into the mouth
      const R = reach(e), c = K.inhale.cone, mx = e.x + Math.cos(e.h) * e.r * .7, my = e.y + Math.sin(e.h) * e.r * .7, on = e.ph === 2;
      ctx.setLineDash([6 * LW, 9 * LW]); ctx.lineDashOffset = on ? T * 60 * LW : 0;
      ctx.strokeStyle = rgba(COL.danger, (on ? .5 : .25 + .25 * Math.sin(T * 14)) * A); ctx.lineWidth = 1.2 * LW; ctx.beginPath();
      for (const s of [-1, 1]) { ctx.moveTo(mx, my); ctx.lineTo(e.x + Math.cos(e.h + s * c) * (R + e.r), e.y + Math.sin(e.h + s * c) * (R + e.r)); }
      ctx.stroke(); ctx.setLineDash([]);
      if (on) {
        ctx.strokeStyle = rgba(COL.danger, .55 * A); ctx.lineWidth = 1.1 * LW; ctx.beginPath();
        for (let j = 0; j < 9; j++) {
          const u = (T * 1.3 + j * .618) % 1, ang = e.h + ((j * .382) % 1 - .5) * 1.7 * c, r1 = e.r * .8 + (R + e.r * .2) * (1 - u), r2 = r1 - 26 * (1 - u) - 6;
          ctx.moveTo(e.x + Math.cos(ang) * r1, e.y + Math.sin(ang) * r1); ctx.lineTo(e.x + Math.cos(ang) * Math.max(e.r * .7, r2), e.y + Math.sin(ang) * Math.max(e.r * .7, r2));
        }
        ctx.stroke();
      }
    }
    if (e.act === 'pack' && e.pack && e.pack.on && e.pack.on.length > 1 && e.pack.on[0] === e) {   // the net between a hunting pack
      const on = e.pack.on; ctx.setLineDash([3 * LW, 7 * LW]); ctx.lineDashOffset = -T * 30 * LW;
      ctx.strokeStyle = rgba(COL.danger, (on.some(m => m.lunge > 0) ? .8 : .45) * A); ctx.lineWidth = 1.3 * LW; ctx.beginPath();
      for (let i = 0; i < on.length; i++) { const p = on[i], q = on[(i + 1) % on.length]; if (on.length === 2 && i) break; ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); }
      ctx.stroke(); ctx.setLineDash([]);
    }
  }
}

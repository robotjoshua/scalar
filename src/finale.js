// SCALAR finale: the first time a run eats GALAXY's apex (tier 13, loop 1) the climb gets an ending.
// The game freezes and the camera keeps pulling back (game.js draws the real world with a shrinking zoom)
// until the arena is a point of light; other galaxies fade in round it, joined by faint filaments, a cosmic
// web, still receding; the web contracts into three coloured strings and becomes the quark, the first
// creature you played; then text, the wordmark, your run and GO BEYOND / BEGIN AGAIN / MENU (game.js).
// Everything here is a pure function of the finale's clock t (seconds), so a tap can jump ahead.
import { TAU, PI, clamp, lerp, ease, rgba, mix } from './util.js';
import { COL, FORMS, TIERS, NT } from './data.js';
import { R, drawForm } from './render/forms.js';

// the timeline (seconds from the swallow's end)
export const FIN = {
  HOLD: .5,     // the frozen world, before the camera moves
  WEB: 3.0,     // galaxies start to fade in round the arena
  FOLD: 10.0,   // the web stops receding and contracts, twisting (slow, 2026-12-03, Bob: "so the web contracting reads better")
  QUARK: 15.0,  // ...its filaments have become three strings, and they are the quark (flash, Mus.rise)
  TEXT: 15.8,   // the wordmark
  READY: 17.4,  // the buttons take input
  LOCK: 1.2,    // taps before this are ignored (a thumb still tapping from play)
};
const FOLD_D = FIN.QUARK - FIN.FOLD;
export const textAt = i => FIN.TEXT + [0, .6, 1.1][i];   // wordmark / run / buttons

// the zoom: 1 at the swallow, then an exponential pull-back that eases in, and eases out once the web folds
function zt(t) { return t < FIN.FOLD ? t : FIN.FOLD + .9 * (1 - Math.exp(-(t - FIN.FOLD) / .9)); }
export function zoomAt(t) { const k = 1.2, u = Math.max(0, zt(t) - FIN.HOLD); return Math.exp(-k * (Math.sqrt(1 + (u / k) ** 2) - 1)); }

// ---- the cosmic web, in arena radii round our galaxy (node 0). Distances are log-spread, so it looks
// the same at every zoom: as it recedes, inner galaxies sink into the centre and new ones come in at the edges.
function rng(s) { s = s % 2147483647 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
export function makeWeb(seed = 20261202) {
  const r = rng(seed), N = 230;
  const PAL = [COL.wht, COL.pale, COL.ice, COL.nebula, COL.sun, COL.cream, COL.vio, COL.hole, COL.ocean];
  const nodes = [{ x: 0, y: 0, d: 1, s: 1, c: COL.nebula, tilt: 0, arm: false, sat: [] }];
  for (let i = 0; i < N; i++) {
    const d = Math.exp(lerp(Math.log(2.4), Math.log(16000), (i + r()) / N)), a = r() * TAU;
    const sat = []; for (let k = r() * 3.4 | 0; k > 0; k--) sat.push([(r() - .5) * .16, (r() - .5) * .16]);   // a small group round it
    nodes.push({ x: Math.cos(a) * d, y: Math.sin(a) * d, d, s: .5 + r() * (r() < .12 ? 2.2 : 1), c: PAL[r() * PAL.length | 0], tilt: r() * PI, arm: r() < .5, sat });
  }
  // filaments: each node to its nearest few, never much longer than its own distance out (so the web stays local)
  const edges = [], has = new Set();
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i], near = [];
    for (let j = 0; j < nodes.length; j++) if (j !== i) near.push([Math.hypot(a.x - nodes[j].x, a.y - nodes[j].y), j]);
    near.sort((p, q) => p[0] - q[0]);
    for (let k = 0; k < 3; k++) {
      const [L, j] = near[k]; if (L > a.d * 1.2) break;
      const key = Math.min(i, j) + ':' + Math.max(i, j); if (has.has(key)) continue; has.add(key);
      const dots = []; for (let n = 0; n < 6; n++) dots.push([(n + .3 + r() * .4) / 6, (r() - .5) * .08]);   // faint galaxies strung along it
      edges.push({ a: i, b: j, L, dots });
    }
  }
  return { nodes, edges, sel: null };
}

// where things go once the run is told (game.js draws the text column beside or under it)
export function finLayout(W, H, LAND) {
  if (LAND) { const ring = Math.min(H * .39, W * .23); return { hx: W * .3, hy: H * .5, ring, hr: ring * .4, fr: clamp(ring * .085, 8, 18), tx: W * .68 }; }
  const ring = Math.min(W * .36, H * .19); return { hx: W / 2, hy: H * .25, ring, hr: ring * .4, fr: clamp(ring * .09, 8, 16), tx: W / 2, ty: H * .25 + ring + 40 };
}
const ringAng = i => -PI / 2 + i * TAU / NT;

// one of the quark's three strings, roughly as the hero paints it: an ellipse 1 : .58, the three turned apart
function strandPt(c, th, cx, cy, qr, t) {
  const rot = c * TAU / 3 + .35 + t * .22, x = Math.cos(th) * qr, y = Math.sin(th) * qr * .58;
  return [cx + x * Math.cos(rot) - y * Math.sin(rot), cy + x * Math.sin(rot) + y * Math.cos(rot)];
}
const STRAND = [COL.red, COL.grn, COL.blu];
const FIL = [165, 170, 255];

// the filaments that fold: the ones on screen when the fold starts, grouped by angle into three strands
function pickFold(web, a0, W, H) {
  const sc = a0 * zoomAt(FIN.FOLD), cx = W / 2, cy = H / 2, out = [];
  for (const e of web.edges) {
    const A = web.nodes[e.a], B = web.nodes[e.b], ax = cx + A.x * sc, ay = cy + A.y * sc, bx = cx + B.x * sc, by = cy + B.y * sc;
    if (Math.min(ax, bx) < -20 || Math.max(ax, bx) > W + 20 || Math.min(ay, by) < -20 || Math.max(ay, by) > H + 20) continue;
    if (Math.hypot(ax - bx, ay - by) < 4) continue;
    out.push({ e, ang: Math.atan2((ay + by) / 2 - cy, (ax + bx) / 2 - cx), d: Math.hypot((ax + bx) / 2 - cx, (ay + by) / 2 - cy) });
  }
  out.sort((p, q) => p.ang - q.ang);
  const per = Math.ceil(out.length / 3), dMax = Math.max(1, ...out.map(o => o.d));
  out.forEach((o, i) => { const c = Math.min(2, i / per | 0), j = i - c * per, n = Math.min(per, out.length - c * per); o.c = c; o.th0 = j / n * TAU; o.th1 = (j + 1) / n * TAU; o.dl = o.d / dMax * .12; });
  web.sel = out; web.selFor = a0 + ':' + W + ':' + H;
}

// The cosmos layer, in screen space on the world surface (lighter blending). st: { t, T, a0, ox, oy, W, H, lay }
// a0 is the arena's radius in px at the swallow; (ox, oy) the arena centre on screen.
export function drawCosmos(ctx, web, st) {
  const { t, T, a0, ox, oy, W, H } = st, sc = a0 * zoomAt(t), apx = sc;
  R.LW = R.PXK || 1; ctx.lineCap = 'round';
  const fold = clamp((t - FIN.FOLD) / FOLD_D, 0, 1), q = ease(clamp((t - (FIN.QUARK - .35)) / .55, 0, 1));
  const wa = ease(clamp((t - FIN.WEB) / 2.4, 0, 1)) * (1 - ease(clamp((fold - .45) / .5, 0, 1)));   // the web goes once the strings have formed
  const fk = ease(clamp(fold / .8, 0, 1)), pull = 1 - .9 * fk, sw = fk * 1.3, cs = Math.cos(sw), sn = Math.sin(sw);   // the fold pulls the whole web in, twisting
  const Rm = Math.hypot(W, H) / 2 + 40, mx = W / 2, my = H / 2;
  // what is visible of a point d arena radii out: nothing inside the centre glow, fading at the screen's edge
  const vis = (sx, sy, ds) => clamp((ds - 5) / 26, 0, 1) * clamp((Rm - Math.hypot(sx - mx, sy - my)) / 90, 0, 1);
  if (wa > .003) {
    const N = web.nodes;
    for (const n of N) {
      const x = n.x * sc, y = n.y * sc; n.va = n.d === 1 ? 0 : vis(ox + x, oy + y, n.d * sc);
      n.sx = ox + (x * cs - y * sn) * pull; n.sy = oy + (x * sn + y * cs) * pull;
    }
    // filaments in four alpha buckets (one stroke each), then the galaxies strung along them
    const B = [[], [], [], []];
    for (const e of web.edges) { const A = N[e.a], Bn = N[e.b], v = Math.min(e.a ? A.va : 1, Bn.va); if (v > .02) B[Math.min(3, v * 4 | 0)].push(e); }
    for (let k = 0; k < 4; k++) {
      if (!B[k].length) continue;
      ctx.strokeStyle = rgba(FIL, (k + .6) / 4 * .2 * wa); ctx.lineWidth = 1; ctx.beginPath();
      for (const e of B[k]) { const A = N[e.a], Bn = N[e.b]; ctx.moveTo(A.sx, A.sy); ctx.lineTo(Bn.sx, Bn.sy); }
      ctx.stroke();
      ctx.fillStyle = rgba(mix(FIL, COL.wht, .5), (k + .6) / 4 * .5 * wa);
      for (const e of B[k]) {
        const A = N[e.a], Bn = N[e.b], dx = Bn.sx - A.sx, dy = Bn.sy - A.sy;
        if (dx * dx + dy * dy < 140) continue;
        for (const [u, o] of e.dots) { const x = A.sx + dx * u - dy * o, y = A.sy + dy * u + dx * o; ctx.fillRect(x - .7, y - .7, 1.4, 1.4); }
      }
    }
    // the galaxies: a dot when tiny, a halo and a core when near, a tilted disc (and an arm) when nearer
    for (let i = 1; i < N.length; i++) {
      const n = N[i], a = n.va * wa; if (a < .02 || n.sx < -10 || n.sx > W + 10 || n.sy < -10 || n.sy > H + 10) continue;
      const px = clamp(n.d * sc * .045 * n.s, .9, 7);
      const c = mix(n.c, COL.wht, .35);
      if (px < 1.7) { ctx.fillStyle = rgba(c, .8 * a); ctx.fillRect(n.sx - px / 2, n.sy - px / 2, px, px); continue; }
      ctx.fillStyle = rgba(n.c, .09 * a); ctx.beginPath(); ctx.arc(n.sx, n.sy, px * 1.5, 0, TAU); ctx.fill();
      ctx.fillStyle = rgba(c, .95 * a); ctx.beginPath(); ctx.arc(n.sx, n.sy, Math.max(.8, px * .3), 0, TAU); ctx.fill();
      if (px > 3) {
        const rot = n.tilt + T * .05;
        ctx.strokeStyle = rgba(c, .6 * a); ctx.lineWidth = 1; ctx.beginPath();
        if (n.arm) { for (const o of [0, PI]) { ctx.moveTo(n.sx + Math.cos(rot + o) * px * .35, n.sy + Math.sin(rot + o) * px * .35); for (let k = 1; k <= 6; k++) { const u = k / 6, an = rot + o + u * 2.4, rr = px * (.35 + .75 * u); ctx.lineTo(n.sx + Math.cos(an) * rr, n.sy + Math.sin(an) * rr * .7); } } }   // two arms
        else ctx.ellipse(n.sx, n.sy, px, px * .3, rot, 0, TAU);   // a disc seen edge-on
        ctx.stroke();
      }
      if (n.sat.length && px > 2.2) { ctx.fillStyle = rgba(c, .55 * a); const ss = n.d * sc; for (const [dx, dy] of n.sat) ctx.fillRect(n.sx + dx * ss - .7, n.sy + dy * ss - .7, 1.4, 1.4); }
    }
  }
  // our galaxy (the arena) as a point of light, brightening as the web folds into it
  const ca = clamp(1 - apx / 70, 0, 1) * (1 - q * .7) * (1 - ease(clamp((t - FIN.QUARK) / .8, 0, 1))), gr = Math.max(apx * 1.3, 9) * (1 + fold * 2.2);
  if (ca > .01) {
    const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, gr);
    g.addColorStop(0, rgba(COL.wht, Math.min(1, .9 * ca * (1 + fold)))); g.addColorStop(.25, rgba(mix(COL.nebula, COL.wht, .4), .45 * ca)); g.addColorStop(1, rgba(COL.nebula, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ox, oy, gr, 0, TAU); ctx.fill();
  }
  // the fold: the filaments on screen twist inward and lay themselves along three closed strings
  if (t >= FIN.FOLD && q < 1) {
    if (!web.sel || web.selFor !== a0 + ':' + W + ':' + H) pickFold(web, a0, W, H);
    const qr = Math.min(W, H) * .2, cx = W / 2, cy = H / 2, N = web.nodes, P = [];
    for (let c = 0; c < 3; c++) {
      const bk = [[], [], [], []];
      for (const o of web.sel) if (o.c === c) { const m = ease(clamp(((t - FIN.FOLD) / FOLD_D - .3 - o.dl) / .55, 0, 1)); bk[Math.min(3, m * 4 | 0)].push([o, m]); }   // (the strings start to form 30% in, while the web is still closing)
      for (let k = 0; k < 4; k++) {
        if (!bk[k].length) continue;
        const mk = (k + .5) / 4;
        ctx.strokeStyle = rgba(mix(FIL, STRAND[c], Math.min(1, mk * 1.4)), lerp(.2, .95, mk) * (1 - q)); ctx.lineWidth = lerp(1, 1.9, mk); ctx.beginPath();
        for (const [o, m] of bk[k]) {
          const A = N[o.e.a], Bn = N[o.e.b];
          for (let s = 0; s <= 5; s++) {
            const u = s / 5;
            let wx = (A.x + (Bn.x - A.x) * u) * sc, wy = (A.y + (Bn.y - A.y) * u) * sc;
            [wx, wy] = [(wx * cs - wy * sn) * pull, (wx * sn + wy * cs) * pull];   // with the web, pulled in and twisting
            const [tx, ty] = strandPt(c, lerp(o.th0, o.th1, u), cx, cy, qr, T);
            const x = lerp(ox + wx, tx, m), y = lerp(oy + wy, ty, m);
            s ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
          }
        }
        ctx.stroke();
      }
    }
  }
}

// the quark (it was the universe all along), then the run round it: the 14 forms in a ring, the track
// lighting from QUARK round to GALAXY and, last, back to the quark (the loop closes)
export function drawQuark(ctx, st) {
  const { t, T, W, H, lay } = st;
  if (t < FIN.QUARK - .35) return;
  R.LW = R.PXK || 1; ctx.lineCap = 'round';
  const q = ease(clamp((t - (FIN.QUARK - .35)) / .55, 0, 1)), qr = Math.min(W, H) * .2;
  const mv = ease(clamp((t - (FIN.QUARK + .6)) / 1.5, 0, 1)), hx = lerp(W / 2, lay.hx, mv), hy = lerp(H / 2, lay.hy, mv), hr = lerp(qr, lay.hr, mv);
  // the flash where it forms
  for (let k = 0; k < 3; k++) {
    const u = (t - FIN.QUARK - k * .16) / 1.3; if (u <= 0 || u >= 1) continue;
    ctx.strokeStyle = rgba(k === 1 ? COL.red : COL.wht, .7 * (1 - u)); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(W / 2, H / 2, qr * (1 + ease(u) * 2.6), 0, TAU); ctx.stroke();
  }
  { const u = clamp((t - FIN.QUARK + .1) / .9, 0, 1); if (u > 0 && u < 1) { const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, qr * 2.2); g.addColorStop(0, rgba(COL.wht, .5 * (1 - u))); g.addColorStop(1, rgba(COL.wht, 0)); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(W / 2, H / 2, qr * 2.2, 0, TAU); ctx.fill(); } }
  drawForm(FORMS[0], hx, hy, hr, T * .6, -PI / 2 + T * .15, 0, q);
  // the run as a ring of forms round it
  const t0 = textAt(1) - .4;
  if (t < t0) return;
  const { ring, fr } = lay, step = .085, pos = i => [hx + Math.cos(ringAng(i)) * ring, hy + Math.sin(ringAng(i)) * ring];
  ctx.strokeStyle = rgba(COL.wht, .08 * clamp((t - t0) / .4, 0, 1)); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(hx, hy, ring, 0, TAU); ctx.stroke();
  const lit = clamp((t - t0) / (step * NT), 0, 1) * (NT - 1);   // the track from QUARK to GALAXY
  if (lit > 0) { ctx.strokeStyle = rgba(COL.wht, .4); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(hx, hy, ring, ringAng(0), ringAng(0) + lit * TAU / NT); ctx.stroke(); }
  const close = ease(clamp((t - t0 - step * NT - .15) / .45, 0, 1));   // ...and back to the start
  if (close > 0) {
    ctx.strokeStyle = rgba(COL.wht, .75); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(hx, hy, ring, ringAng(NT - 1), ringAng(NT - 1) + close * TAU / NT); ctx.stroke();
    const u = clamp((t - t0 - step * NT - .6) / 1.1, 0, 1), [qx, qy] = pos(0);
    if (u > 0 && u < 1) { ctx.strokeStyle = rgba(COL.wht, .8 * (1 - u)); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(qx, qy, fr * (1.4 + u * 2.4), 0, TAU); ctx.stroke(); }
  }
  for (let i = 0; i < NT; i++) {
    const on = clamp((t - t0 - i * step) / .3, 0, 1); if (on <= 0) continue;
    const [x, y] = pos(i), c = TIERS[i].col;
    const g = ctx.createRadialGradient(x, y, 0, x, y, fr * 2.3); g.addColorStop(0, rgba(c, .22 * on)); g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, fr * 2.3, 0, TAU); ctx.fill();
    drawForm(FORMS[i], x, y, fr * lerp(.6, 1, ease(on)), T * .6, -PI / 2, i, on);
  }
}

// seen (for a later mark on the title): { n: times seen, real: seen in a real run, at: first date }
export function markSeen(real) {
  try {
    const s = seen() || { n: 0, real: false, at: new Date().toISOString().slice(0, 10) };
    s.n++; s.real = s.real || !!real; localStorage.setItem('scalar_finale', JSON.stringify(s));
  } catch (e) {}
}
export function seen() { try { return JSON.parse(localStorage.getItem('scalar_finale') || 'null'); } catch (e) { return null; } }

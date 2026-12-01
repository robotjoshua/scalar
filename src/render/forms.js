// Drawing the forms: depth-banded wireframes with a soft volume fill, plus the hand-animated
// creatures (strings, amoeba, polyp, serpent, star corona). Works on either drawing surface:
// the GPU context (VCtx) or a plain 2D canvas, whichever R.ctx points at.
import { TAU, PI, clamp, lerp, angDiff, rgba, mix } from '../util.js';
import { COL, PIECE } from '../data.js';
import { MESH, mat } from '../geom/meshes.js';

// shared draw state: the active context and the line-width compensation for the camera zoom
export const R = { ctx: null, LW: 1 };
const newPath = () => (R.ctx.newPath ? R.ctx.newPath() : new Path2D());

const TMP = new Float32Array(3 * 8192);
export function drawMesh(mesh, x, y, r, m, col, a = 1, w = 1.2, fill = .16, glow = true) {
  if (a <= .01 || r < .2) return;
  const v = mesh.v, n = mesh.n;
  for (let i = 0; i < n; i++) {
    const X = v[i * 3], Y = v[i * 3 + 1], Z = v[i * 3 + 2];
    const tx = m[0] * X + m[1] * Y + m[2] * Z, ty = m[3] * X + m[4] * Y + m[5] * Z, tz = m[6] * X + m[7] * Y + m[8] * Z;
    const p = 1 / (1 - clamp(tz, -2, 2) * .16);
    TMP[i * 3] = x + tx * r * p; TMP[i * 3 + 1] = y + ty * r * p; TMP[i * 3 + 2] = tz;
  }
  if (fill > 0) {
    const g = R.ctx.createRadialGradient(x - r * .3, y - r * .35, r * .05, x, y, r * 1.1);
    g.addColorStop(0, rgba(col, fill * a)); g.addColorStop(.65, rgba(col, fill * .35 * a)); g.addColorStop(1, rgba(col, 0));
    R.ctx.fillStyle = g; R.ctx.beginPath(); R.ctx.arc(x, y, r * 1.1, 0, TAU); R.ctx.fill();
  }
  const P = [newPath(), newPath(), newPath()], e = mesh.e;
  for (let i = 0; i < e.length; i += 2) {
    const ia = e[i] * 3, ib = e[i + 1] * 3, zz = (TMP[ia + 2] + TMP[ib + 2]) * .5;
    const b = zz < -.3 ? 0 : zz < .3 ? 1 : 2;
    P[b].moveTo(TMP[ia], TMP[ia + 1]); P[b].lineTo(TMP[ib], TMP[ib + 1]);
  }
  const ks = [.26, .58, 1], ws = [.65, 1, 1.35];
  for (let b = 0; b < 3; b++) { R.ctx.strokeStyle = rgba(col, ks[b] * a); R.ctx.lineWidth = w * ws[b] * R.LW; R.ctx.stroke(P[b]); }
  if (glow) { R.ctx.strokeStyle = rgba(col, .16 * a); R.ctx.lineWidth = w * 4 * R.LW; R.ctx.stroke(P[2]); }
}

export const CUSTOM = {
  // mRNA threading between the subunits, tRNAs docking, and the new chain leaving the exit tunnel
  ribo(x, y, r, t, h, a, tk) {
    if (a <= .01) return;
    const lw = R.LW, yy = y - r * .3, sc = (t * .35) % .14, small = r / R.LW < 46;
    if (small) {   // at gameplay size: just the strand and a short chain, so it stays readable
      R.ctx.lineWidth = 1.6 * lw; R.ctx.strokeStyle = rgba([120, 230, 255], .8 * a); R.ctx.beginPath(); R.ctx.moveTo(x - 1.35 * r, yy); R.ctx.lineTo(x + 1.35 * r, yy); R.ctx.stroke();
      R.ctx.strokeStyle = rgba([255, 120, 160], .9 * a); R.ctx.lineWidth = 2 * lw; R.ctx.beginPath(); R.ctx.moveTo(x + r * .3, y + r * .85);
      for (let i = 1; i <= 6; i++) R.ctx.lineTo(x + r * (.3 + i * .14), y + r * (.85 + i * .08) + Math.sin(t * 3 + i) * r * .06); R.ctx.stroke();
      return;
    }
    R.ctx.lineWidth = 2 * lw; R.ctx.strokeStyle = rgba([120, 230, 255], .85 * a); R.ctx.beginPath();
    for (let i = 0; i <= 60; i++) { const u = i / 60, xx = x + (u * 3.4 - 1.7) * r, w = Math.sin(u * 7 + t) * r * .05; i ? R.ctx.lineTo(xx, yy + w) : R.ctx.moveTo(xx, yy + w); } R.ctx.stroke();
    R.ctx.lineWidth = 1.2 * lw; R.ctx.beginPath();
    for (let u = -1.7 + sc; u < 1.7; u += .14) { const xx = x + u * r, w = Math.sin(((u + 1.7) / 3.4) * 7 + t) * r * .05; R.ctx.moveTo(xx, yy + w); R.ctx.lineTo(xx, yy + w - r * .09); } R.ctx.stroke();
    for (const [dx, ph] of [[-.17, 0], [.17, 1.7]]) {
      const bob = Math.sin(t * 3 + ph) * r * .03, bx = x + dx * r, by = yy + r * .08 + bob;
      R.ctx.strokeStyle = rgba([255, 120, 120], .9 * a); R.ctx.lineWidth = 2.2 * lw; R.ctx.beginPath();
      R.ctx.moveTo(bx - r * .07, by - r * .02); R.ctx.lineTo(bx + r * .07, by - r * .02);
      R.ctx.moveTo(bx, by - r * .02); R.ctx.lineTo(bx, by + r * .32); R.ctx.lineTo(bx + r * .2 * (dx < 0 ? -1 : 1), by + r * .42); R.ctx.stroke();
    }
    let px = x + r * .35, py = y + r * .9;
    for (let i = 0; i < 16; i++) {
      const u = i / 15, nx = x + r * (.35 + u * 1.05), ny = y + r * (.9 + u * .55) + Math.sin(t * 2 + i * .8) * r * .07;
      const c = [lerp(80, 255, u), lerp(140, 80, Math.abs(u - .5) * 2), lerp(255, 80, u)];
      R.ctx.strokeStyle = rgba(c, .9 * a); R.ctx.lineWidth = 2 * lw; R.ctx.beginPath(); R.ctx.moveTo(px, py); R.ctx.lineTo(nx, ny); R.ctx.stroke();
      R.ctx.fillStyle = rgba(c, .95 * a); R.ctx.beginPath(); R.ctx.arc(nx, ny, r * .045, 0, TAU); R.ctx.fill();
      px = nx; py = ny;
    }
  },
  // protein level: a living amoeba. Pseudopods push out and pull back; layered contours give it volume
  amoeba(x, y, r, t, h, a, tk) {
    if (a <= .01) return;
    const vio = tk ? mix(COL.vio, COL.danger, tk) : COL.vio, gold = tk ? mix(COL.gold, COL.danger, tk) : COL.gold, pink = [255, 140, 210];
    const pods = [0, 1, 2, 3].map(k => [k * 1.62 + Math.sin(t * .31 + k * 2.1) * .6 + h * .3, Math.max(0, Math.sin(t * .72 + k * 1.9)) ** 1.5]);
    const rad = (th, lag = 0) => {
      let v = 1 + .1 * Math.sin(3 * th + (t - lag) * .9) + .07 * Math.sin(5 * th - (t - lag) * 1.3 + 1) + .04 * Math.sin(8 * th + (t - lag) * 2.1);
      for (const [ph, ext] of pods) { const d = angDiff(th, ph); v += .42 * ext * Math.exp(-d * d / .07); }
      return v;
    };
    const path = (k, lag, oy) => { const p = newPath(); for (let i = 0; i <= 72; i++) { const th = i / 72 * TAU, rr = r * k * rad(th, lag); const px = x + Math.cos(th) * rr, py = y + oy + Math.sin(th) * rr * .86; i ? p.lineTo(px, py) : p.moveTo(px, py); } p.closePath(); return p; };
    const outer = path(1, 0, 0), small = r / R.LW < 46;
    const g = R.ctx.createRadialGradient(x - r * .3, y - r * .35, r * .1, x, y, r * 1.3);
    g.addColorStop(0, rgba(gold, .18 * a)); g.addColorStop(.55, rgba(vio, .12 * a)); g.addColorStop(1, rgba(vio, .02 * a));
    R.ctx.fillStyle = g; R.ctx.fill(outer);
    R.ctx.strokeStyle = rgba(vio, .18 * a); R.ctx.lineWidth = 7 * R.LW; R.ctx.stroke(outer);
    R.ctx.strokeStyle = rgba(vio, .95 * a); R.ctx.lineWidth = 2 * R.LW; R.ctx.stroke(outer);
    // inner contours (ectoplasm -> endoplasm), lagging behind the membrane
    R.ctx.strokeStyle = rgba(mix(vio, gold, .4), .55 * a); R.ctx.lineWidth = 1.2 * R.LW; R.ctx.stroke(path(.86, .35, r * .02));
    R.ctx.strokeStyle = rgba(gold, .45 * a); R.ctx.lineWidth = 1.1 * R.LW; R.ctx.stroke(path(.66, .7, r * .04));
    if (!small) R.ctx.strokeStyle = rgba(gold, .3 * a), R.ctx.lineWidth = R.LW, R.ctx.stroke(path(.45, 1.1, r * .06));
    // granules streaming in the cytoplasm
    R.ctx.fillStyle = rgba([255, 235, 200], .7 * a);
    for (let i = 0; i < (small ? 10 : 34); i++) { const th = i * 2.399 + t * (.12 + (i % 3) * .05), q = .15 + ((i * .37) % .6); const rr = r * q * rad(th, .5); R.ctx.beginPath(); R.ctx.arc(x + Math.cos(th) * rr, y + Math.sin(th) * rr * .86, r * (.018 + (i % 4) * .006), 0, TAU); R.ctx.fill(); }
    // nucleus
    const nx = x + Math.cos(t * .2) * r * .12, ny = y + Math.sin(t * .17) * r * .1;
    R.ctx.strokeStyle = rgba(gold, .9 * a); R.ctx.lineWidth = 1.6 * R.LW; R.ctx.beginPath(); R.ctx.ellipse(nx, ny, r * .22, r * .18, t * .1, 0, TAU); R.ctx.stroke();
    R.ctx.fillStyle = rgba(gold, .25 * a); R.ctx.fill();
    if (small) return;
    // RNA coils drifting inside
    R.ctx.strokeStyle = rgba(pink, .75 * a); R.ctx.lineWidth = 1.3 * R.LW;
    for (let j = 0; j < 4; j++) { const th0 = j * 1.7 + t * .15, rr0 = r * .45; R.ctx.beginPath(); for (let i = 0; i <= 26; i++) { const u = i / 26, cx2 = x + Math.cos(th0) * rr0 + Math.cos(th0 + 1.3) * r * .3 * u, cy2 = y + (Math.sin(th0) * rr0 + Math.sin(th0 + 1.3) * r * .3 * u) * .86, w = Math.sin(u * 22 + t * 3) * r * .04; const px = cx2 - Math.sin(th0 + 1.3) * w, py = cy2 + Math.cos(th0 + 1.3) * w; i ? R.ctx.lineTo(px, py) : R.ctx.moveTo(px, py); } R.ctx.stroke(); }
    // new protein chain leaving from the trailing edge
    const back = h + PI, br = r * rad(back); let px = x + Math.cos(back) * br * .95, py = y + Math.sin(back) * br * .86;
    for (let i = 1; i <= 12; i++) { const u = i / 12, ang = back + Math.sin(t * 2 + i * .7) * .25, nx2 = px + Math.cos(ang) * r * .1, ny2 = py + Math.sin(ang) * r * .1, c = [lerp(80, 255, u), lerp(140, 80, Math.abs(u - .5) * 2), lerp(255, 80, u)];
      R.ctx.strokeStyle = rgba(c, .9 * a); R.ctx.lineWidth = 2 * R.LW; R.ctx.beginPath(); R.ctx.moveTo(px, py); R.ctx.lineTo(nx2, ny2); R.ctx.stroke();
      R.ctx.fillStyle = rgba(c, .95 * a); R.ctx.beginPath(); R.ctx.arc(nx2, ny2, r * .04, 0, TAU); R.ctx.fill(); px = nx2; py = ny2; }
  },
  serpent(x, y, r, t, h, a, tk) {
    if (a <= .01) return;
    const col = tk ? mix(COL.serpent, COL.danger, tk) : COL.serpent, cx = Math.cos(h), sx = Math.sin(h), n = 9;
    let prev = null;
    for (let i = n - 1; i >= 0; i--) {
      const u = i / (n - 1), along = .55 - u * 2.3, side = Math.sin(t * 4 - u * 5) * .38 * u;
      const px = x + (along * cx - side * sx) * r, py = y + (along * sx + side * cx) * r, sz = r * (i === 0 ? .42 : .3 * (1 - u * .45));
      if (prev) { R.ctx.strokeStyle = rgba(col, .5 * a); R.ctx.lineWidth = 1.4 * R.LW; R.ctx.beginPath(); R.ctx.moveTo(prev[0], prev[1]); R.ctx.lineTo(px, py); R.ctx.stroke(); }
      drawMesh(i === 0 ? MESH.serpHead : MESH.serpSeg, px, py, sz, mat(.5, t * .8 + i * .5, h), i === 0 ? mix(col, [255, 255, 255], .3) : col, a, 1.25, .2);
      prev = [px, py];
    }
  },
  // organism level: an abstract polyp. Six petal loops around a crystal core open and close
  // like a heartbeat; it swims by pulsing, and turns to face where it is going.
  polyp(x, y, r, t, h, a, tk) {
    if (a <= .01) return;
    const ctx = R.ctx, LW = R.LW, col = tk ? mix(COL.olive, COL.danger, tk) : COL.olive;
    const tip = tk ? mix(COL.gold, COL.danger, tk) : COL.gold, pale = mix(col, [255, 255, 255], .45);
    const beat = .5 + .5 * Math.sin(t * 2.1), open = .35 + .65 * beat * beat;
    const m = mat(.95 + .12 * Math.sin(t * .6), .25 * Math.sin(t * .45), h + PI / 2 + t * .15);
    const pr = (X, Y, Z, out) => {
      const tx = m[0] * X + m[1] * Y + m[2] * Z, ty = m[3] * X + m[4] * Y + m[5] * Z, tz = m[6] * X + m[7] * Y + m[8] * Z;
      const q = 1 / (1 - clamp(tz, -2, 2) * .16); out[0] = x + tx * r * q; out[1] = y + ty * r * q; out[2] = tz; return out;
    };
    // soft body glow
    const g = ctx.createRadialGradient(x, y, r * .1, x, y, r * 1.25);
    g.addColorStop(0, rgba(pale, .2 * a)); g.addColorStop(.5, rgba(col, .07 * a)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.25, 0, TAU); ctx.fill();
    const N = 6, S = 14, P = [0, 0, 0], petals = [];
    for (let k = 0; k < N; k++) {
      const ph = k * TAU / N + Math.sin(t * .7 + k) * .06, c = Math.cos(ph), sn = Math.sin(ph), side = [[], []], rib = [];
      let zs = 0;
      for (let i = 0; i <= S; i++) {
        const u = i / S, rho = .22 + 1.0 * u * (.75 + .25 * open), w = .3 * Math.sin(PI * u) * (1 - .35 * u) * (.7 + .3 * open);
        const lift = (1.15 - 1.5 * open) * u * u + .08 * Math.sin(t * 3 + k + u * 4) * u;   // curls up as it closes
        for (let sd = 0; sd < 2; sd++) { const ww = sd ? -w : w; pr(rho * c - ww * sn, rho * sn + ww * c, lift, P); side[sd].push([P[0], P[1]]); zs += P[2]; }
        pr(rho * c, rho * sn, lift - .03, P); rib.push([P[0], P[1]]);
      }
      petals.push({ side, rib, z: zs / (2 * (S + 1)) });
    }
    petals.sort((p, q) => p.z - q.z);   // back petals first
    const core = () => {
      drawMesh(MESH.ico1, x, y, r * (.26 + .03 * beat), m, pale, a, 1.3, .35);
      ctx.strokeStyle = rgba(col, .6 * a); ctx.lineWidth = 1.2 * LW; ctx.beginPath();
      for (let i = 0; i <= 36; i++) { pr(Math.cos(i / 36 * TAU) * .24, Math.sin(i / 36 * TAU) * .24, 0, P); i ? ctx.lineTo(P[0], P[1]) : ctx.moveTo(P[0], P[1]); } ctx.stroke();
    };
    let coreDone = false;
    for (const pt of petals) {
      if (!coreDone && pt.z > 0) { core(); coreDone = true; }
      const k = clamp(.55 + pt.z * .6, .3, 1);
      const path = newPath(); pt.side[0].forEach((q, i) => i ? path.lineTo(q[0], q[1]) : path.moveTo(q[0], q[1]));
      for (let i = pt.side[1].length - 1; i >= 0; i--) path.lineTo(pt.side[1][i][0], pt.side[1][i][1]); path.closePath();
      ctx.fillStyle = rgba(col, .07 * k * a); ctx.fill(path);
      ctx.strokeStyle = rgba(col, .16 * k * a); ctx.lineWidth = 5 * LW; ctx.stroke(path);
      ctx.strokeStyle = rgba(col, .95 * k * a); ctx.lineWidth = 1.5 * LW; ctx.stroke(path);
      ctx.strokeStyle = rgba(pale, .5 * k * a); ctx.lineWidth = LW; ctx.beginPath();
      pt.rib.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.stroke();
      // cross veins
      ctx.strokeStyle = rgba(col, .4 * k * a); ctx.beginPath();
      for (let i = 3; i < S - 1; i += 3) { ctx.moveTo(pt.side[0][i][0], pt.side[0][i][1]); ctx.lineTo(pt.rib[i + 1][0], pt.rib[i + 1][1]); ctx.lineTo(pt.side[1][i][0], pt.side[1][i][1]); }
      ctx.stroke();
      const e = pt.rib[S]; ctx.fillStyle = rgba(tip, (.6 + .4 * beat) * k * a); ctx.beginPath(); ctx.arc(e[0], e[1], r * .05, 0, TAU); ctx.fill();
    }
    if (!coreDone) core();
    // spores shed on each beat, drifting out behind
    ctx.fillStyle = rgba(tip, .7 * a);
    for (let i = 0; i < 5; i++) {
      const u = (t * .5 + i / 5) % 1, ang = h + PI + (i - 2) * .35;
      ctx.beginPath(); ctx.arc(x + Math.cos(ang) * r * (.5 + u * 1.1), y + Math.sin(ang) * r * (.5 + u * 1.1), r * .03 * (1 - u), 0, TAU); ctx.fill();
    }
  },
  // quark level: three vibrating closed strings, one per colour charge, locked together as
  // Borromean rings (no two are linked, all three are). Each rings in its own harmonic, and
  // the loop leaves a faint worldsheet echo behind it as it moves.
  strings(x, y, r, t, h, a, tk) {
    if (a <= .01) return;
    const ctx = R.ctx, LW = R.LW, small = r / LW < 30;
    const cols = [COL.red, COL.grn, COL.blu].map(c => tk ? mix(c, COL.danger, tk) : c);
    const m = mat(.55 + .25 * Math.sin(t * .5), t * .6, h + t * .25);
    const N = small ? 48 : 72, P = [0, 0, 0];
    const ring = (i, th, ph) => {   // ring i: an ellipse in one of three perpendicular planes, rippling
      const n = 5 + i, amp = .045 + .02 * Math.sin(t * 1.3 + i * 2), w = amp * Math.sin(n * th + i) * Math.cos(t * (6 + i * 1.7) + ph);
      const wo = .035 * Math.sin((n + 2) * th - t * 4 - i);
      const u = Math.cos(th) * (1 + w), v = Math.sin(th) * (.58 + w * .6);
      return i === 0 ? [u, v, wo] : i === 1 ? [wo, u, v] : [v, wo, u];
    };
    const proj = (X, Y, Z, cx, cy, sc) => {
      const tx = m[0] * X + m[1] * Y + m[2] * Z, ty = m[3] * X + m[4] * Y + m[5] * Z, tz = m[6] * X + m[7] * Y + m[8] * Z;
      const q = 1 / (1 - clamp(tz, -2, 2) * .16); P[0] = cx + tx * sc * q; P[1] = cy + ty * sc * q; P[2] = tz; return P;
    };
    // colour-neutral glow where the three charges overlap
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.3);
    g.addColorStop(0, rgba([255, 245, 240], .22 * a)); g.addColorStop(.45, rgba(cols[0], .07 * a)); g.addColorStop(1, rgba(cols[0], 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.3, 0, TAU); ctx.fill();
    // worldsheet: two fading echoes trailing behind
    if (!small) for (let e = 1; e >= 1; e--) {
      const ex = x - Math.cos(h) * r * .42 * e, ey = y - Math.sin(h) * r * .42 * e, sc = r * (1 - .08 * e), te = t - e * .09;
      for (let i = 0; i < 3; i++) {
        ctx.strokeStyle = rgba(cols[i], .09 * a); ctx.lineWidth = LW; ctx.beginPath();
        for (let k = 0; k <= N; k += 2) { const th = k / N * TAU, q = ring(i, th, -e * .5); proj(q[0], q[1], q[2], ex, ey, sc); k ? ctx.lineTo(P[0], P[1]) : ctx.moveTo(P[0], P[1]); }
        ctx.stroke();
      }
    }
    // the strings, depth-banded like the meshes: far is dim and thin, near is bright and thick
    const ks = [.3, .62, 1], ws = [.8, 1.25, 1.8];
    const nodes = [];
    for (let i = 0; i < 3; i++) {
      const bands = [newPath(), newPath(), newPath()];
      let px = 0, py = 0, pz = 0;
      for (let k = 0; k <= N; k++) {
        const q = ring(i, k / N * TAU, 0); proj(q[0], q[1], q[2], x, y, r);
        if (k) { const z = (pz + P[2]) / 2, b = z < -.3 ? 0 : z < .3 ? 1 : 2; bands[b].moveTo(px, py); bands[b].lineTo(P[0], P[1]); }
        px = P[0]; py = P[1]; pz = P[2];
        if (!small && k % (N / (3 + i)) === 0 && k < N) nodes.push([P[0], P[1], P[2], i]);
      }
      ctx.strokeStyle = rgba(cols[i], .18 * a); ctx.lineWidth = 6 * LW; ctx.stroke(bands[2]);
      for (let b = 0; b < 3; b++) { ctx.strokeStyle = rgba(cols[i], ks[b] * a); ctx.lineWidth = ws[b] * LW; ctx.stroke(bands[b]); }
    }
    // the bound state at the centre: a small white-hot point
    const cg = ctx.createRadialGradient(x, y, 0, x, y, r * .3);
    cg.addColorStop(0, rgba([255, 255, 255], .95 * a)); cg.addColorStop(.3, rgba([255, 235, 225], .5 * a)); cg.addColorStop(1, rgba([255, 200, 190], 0));
    ctx.fillStyle = cg; ctx.beginPath(); ctx.arc(x, y, r * .3, 0, TAU); ctx.fill();
    for (const [nx, ny, nz, i] of nodes) if (nz > 0) {
      ctx.fillStyle = rgba(mix(cols[i], [255, 255, 255], .6), (.5 + .5 * nz) * a);
      ctx.beginPath(); ctx.arc(nx, ny, r * .045, 0, TAU); ctx.fill();
    }
  },
  corona(x, y, r, t, h, a) {
    const pul = 1 + .06 * Math.sin(t * 2.3), g = R.ctx.createRadialGradient(x, y, r * .55, x, y, r * 1.9 * pul);
    g.addColorStop(0, rgba(COL.sun, .35 * a)); g.addColorStop(.4, rgba([255, 140, 40], .12 * a)); g.addColorStop(1, rgba([255, 90, 20], 0));
    R.ctx.fillStyle = g; R.ctx.beginPath(); R.ctx.arc(x, y, r * 1.9 * pul, 0, TAU); R.ctx.fill();
    R.ctx.strokeStyle = rgba([255, 200, 120], .5 * a); R.ctx.lineWidth = 1.4 * R.LW;
    for (let i = 0; i < 3; i++) { const a0 = t * .4 + i * 2.1; R.ctx.beginPath(); R.ctx.arc(x + Math.cos(a0) * r * .72, y + Math.sin(a0) * r * .72, r * (.25 + .08 * Math.sin(t * 3 + i)), a0 + .6, a0 + PI - .6); R.ctx.stroke(); }
  },
};
export function drawForm(layers, x, y, r, t, h, seed, a = 1, tint = null, tk = 0) {
  for (const L of layers) {
    const rr = r * (L.k || 1);
    let m;
    if (L.custom) { CUSTOM[L.custom](x, y, r, t, h, a, tint ? tk : 0); continue; }
    if (L.mode === 'upright') m = mat(.15, t * .5, 0);
    else if (L.mode === 'rock') m = mat(.22 * Math.sin(t * .5 + seed), .6 * Math.sin(t * .27 + seed), .08 * Math.sin(t * .4));
    else if (L.mode === 'head') m = mat(.45 + .12 * Math.sin(t * 1.3 + seed), .2 * Math.sin(t * .9 + seed), h);
    else if (L.mode === 'tilt') m = mat(1.15, t * .35 + seed, .35);
    else if (L.mode === 'spin') m = mat(.85 + .1 * Math.sin(t * .4 + seed), .25, t * .35 + seed);
    else m = mat(t * .45 + seed, t * .33 + seed * 2, t * .15);
    const col = tint ? mix(L.col, tint, tk) : L.col;
    const cx = Math.cos(h), sx = Math.sin(h), ox = (L.ox || 0) * r, oy = (L.oy || 0) * r;
    const px = L.mode === 'head' ? ox * cx - oy * sx : ox, py = L.mode === 'head' ? ox * sx + oy * cx : oy;
    drawMesh(MESH[L.mesh], x + px, y + py, rr, m, col, a * (L.a ?? 1), 1.25, L.fill === undefined ? .17 : L.fill);
  }
}
export function drawPiece(type, x, y, r, t, seed, a = 1) {
  const P = PIECE[type];
  const m = P.head ? mat(.5, .2 * Math.sin(t), t * .6 + seed) : mat(t * .7 + seed, t * .5 + seed * 3, t * .2);
  drawMesh(MESH[P.mesh], x, y, r * (P.k || 1), m, P.col, a, 1.15, .2);
}

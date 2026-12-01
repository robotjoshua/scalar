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
// Recipe pieces: hand-drawn in the food's leaf language (see PIECE_PAINT below), a little
// bolder and with a soft halo, since they are the valuable things. Anything without a
// painter falls back to its wireframe mesh.
export function drawPiece(type, x, y, r, t, seed, a = 1) {
  const P = PIECE[type], paint = PIECE_PAINT[type];
  if (!paint) {
    const m = P.head ? mat(.5, .2 * Math.sin(t), t * .6 + seed) : mat(t * .7 + seed, t * .5 + seed * 3, t * .2);
    drawMesh(MESH[P.mesh], x, y, r * (P.k || 1), m, P.col, a, 1.15, .2); return;
  }
  if (a <= .01) return;
  const ctx = R.ctx, LW = R.LW, px = r / LW, O = newPath(), D = newPath(), col = P.col, pale = mix(col, [255, 255, 255], .5);
  fdots.length = 0;
  paint(O, D, fdots, x, y, r, t, seed);
  if (px > 6) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 1.35);
    g.addColorStop(0, rgba(col, .18 * a)); g.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 1.35, 0, TAU); ctx.fill();
  }
  ctx.fillStyle = rgba(col, .16 * a); ctx.fill(O);
  ctx.strokeStyle = rgba(col, a); ctx.lineWidth = 1.5 * LW; ctx.stroke(O);
  if (px > 3) { ctx.strokeStyle = rgba(pale, .7 * a); ctx.lineWidth = 1.1 * LW; ctx.stroke(D); }
  ctx.fillStyle = rgba(pale, a);
  for (let i = 0; i < fdots.length; i += 3) if (fdots[i + 2] / LW > .6) { ctx.beginPath(); ctx.arc(fdots[i], fdots[i + 1], fdots[i + 2], 0, TAU); ctx.fill(); }
}

// ------------------------------------------------------------------ food
// One small "bud" per scale, drawn in the same language as the polyp's petals: a soft leaf
// outline with a bright edge, a paler midrib or detail line, and a glowing tip. They breathe,
// sway or beat on their own phase (seed) so a field of them never moves in lockstep.
// Each painter adds to O (outline: filled + edged), D (detail lines) and dots (bright beads).

// a leaf: base at (x,y), pointing along ang, length L, half-width W; bend curves it sideways
function leaf(p, x, y, L, W, ang, bend = 0, seg = 6) {
  const c = Math.cos(ang), s = Math.sin(ang);
  for (let side = 1; side >= -1; side -= 2) for (let j = 0; j <= seg; j++) {
    const i = side > 0 ? j : seg - j, u = i / seg, v = side * W * Math.sin(PI * u) * (1 - .35 * u) + bend * u * u;
    const px = x + c * u * L - s * v, py = y + s * u * L + c * v;
    if (side > 0 && j === 0) p.moveTo(px, py); else p.lineTo(px, py);
  }
  p.closePath();
}
// a point on that leaf: u along it (0 base, 1 tip), w across it (-1..1)
function onLeaf(x, y, L, W, ang, bend, u, w) {
  const c = Math.cos(ang), s = Math.sin(ang), v = w * W * Math.sin(PI * u) * (1 - .35 * u) + bend * u * u;
  return [x + c * u * L - s * v, y + s * u * L + c * v];
}
// the leaf's curved midline from u0 to u1
function rib(p, x, y, L, ang, bend, u0 = 0, u1 = .92, seg = 4) {
  for (let i = 0; i <= seg; i++) { const q = onLeaf(x, y, L, 0, ang, bend, u0 + (u1 - u0) * i / seg, 0); i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]); }
}
const circ = (p, x, y, rad) => { p.moveTo(x + rad, y); p.arc(x, y, rad, 0, TAU); };
const dir = (a, d) => [Math.cos(a) * d, Math.sin(a) * d];

const FOOD = [
  // QUARK · gluon bud: three petals; the bright bead hops round them like colour charge
  (O, D, dots, x, y, r, t, s) => {
    const a0 = s * 2 + t * .7;
    for (let k = 0; k < 3; k++) { const a = a0 + k * TAU / 3, b = r * .18 * Math.sin(t * 2.4 + k * 2.1); leaf(O, x, y, r * 1.15, r * .42, a, b); rib(D, x, y, r * 1.15, a, b, .15, .75, 3); }
    const a = a0 + (Math.floor(t * 1.6 + s) % 3) * TAU / 3; dots.push(x + Math.cos(a) * r * .98, y + Math.sin(a) * r * .98, r * .15);
  },
  // NUCLEUS · neutrino seed: a round head trailing a double tail that ripples
  (O, D, dots, x, y, r, t, s) => {
    const a = s * 2 + t * .5, c = Math.cos(a), sn = Math.sin(a), hx = x + c * r * .5, hy = y + sn * r * .5;
    circ(O, hx, hy, r * .4);
    for (const sd of [-1, 1]) for (let i = 0; i <= 6; i++) {
      const u = i / 6, back = r * (.2 - u * 1.5), v = sd * r * .28 * u + Math.sin(t * 5 + u * 5 + s) * r * .2 * u;
      const px = x + c * back - sn * v, py = y + sn * back + c * v; i ? D.lineTo(px, py) : D.moveTo(px, py);
    }
    dots.push(hx, hy, r * .14);
  },
  // ATOM · photon pod: a lens with a light wave running through it
  (O, D, dots, x, y, r, t, s) => {
    const a = s * 2 + t * .35, L = r * 2.1, bx = x - Math.cos(a) * L / 2, by = y - Math.sin(a) * L / 2;
    leaf(O, bx, by, L, r * .55, a, 0, 7);
    const c = Math.cos(a), sn = Math.sin(a);
    for (let i = 0; i <= 14; i++) { const u = i / 14, v = r * .32 * Math.sin(u * TAU * 2 - t * 7) * Math.sin(PI * u), px = bx + c * u * L - sn * v, py = by + sn * u * L + c * v; i ? D.lineTo(px, py) : D.moveTo(px, py); }
    const tp = onLeaf(bx, by, L, 0, a, 0, 1, 0); dots.push(tp[0], tp[1], r * .11);
  },
  // PROTEIN · sprout: two seed leaves on a swaying stem
  (O, D, dots, x, y, r, t, s) => {
    const up = -PI / 2 + Math.sin(t * .9 + s) * .35, sb = r * .2 * Math.sin(t * 1.3 + s);
    const bx = x - Math.cos(up) * r * .95, by = y - Math.sin(up) * r * .95;
    rib(D, bx, by, r * 1.1, up, sb, 0, 1, 4);
    const [tx, ty] = onLeaf(bx, by, r * 1.1, 0, up, sb, 1, 0), open = .75 + .3 * Math.sin(t * 1.8 + s);
    for (const sd of [-1, 1]) { const a = up + sd * open; leaf(O, tx, ty, r * .95, r * .4, a, -sd * r * .12); rib(D, tx, ty, r * .95, a, -sd * r * .12, .1, .8, 3); }
    dots.push(bx, by, r * .12);
  },
  // CELL · vesicle: a soft double-walled bubble carrying a bead of cargo
  (O, D, dots, x, y, r, t, s) => {
    const w = 1 + .1 * Math.sin(t * 2.2 + s), rx = r * .95 * w, ry = r * .95 / w, rot = s + t * .3, c = Math.cos(rot), sn = Math.sin(rot);
    O.moveTo(x + c * rx, y + sn * rx); O.ellipse(x, y, rx, ry, rot, 0, TAU);
    D.moveTo(x + c * rx * .72, y + sn * rx * .72); D.ellipse(x, y, rx * .72, ry * .72, rot, 0, TAU);
    dots.push(x + Math.cos(t * 1.1 + s) * r * .3, y + Math.sin(t * 1.1 + s) * r * .3, r * .17);
  },
  // XENOBOT · cilia tuft: a bead with a fan of hairs beating in a travelling wave
  (O, D, dots, x, y, r, t, s) => {
    const a = s * 2 + t * .3; circ(O, x, y, r * .45);
    for (let k = 0; k < 5; k++) {
      const b = a + (k - 2) * .42; let px = x + Math.cos(b) * r * .45, py = y + Math.sin(b) * r * .45, ang = b; D.moveTo(px, py);
      for (let i = 1; i <= 4; i++) { ang = b + Math.sin(t * 7 - k * .9 + s) * .45 * i / 4; px += Math.cos(ang) * r * .25; py += Math.sin(ang) * r * .25; D.lineTo(px, py); }
    }
    dots.push(x, y, r * .15);
  },
  // SWARM · blossom: five round petals that breathe open and shut
  (O, D, dots, x, y, r, t, s) => {
    const a0 = s + t * .25, open = .5 + .5 * Math.sin(t * 1.7 + s);
    for (let k = 0; k < 5; k++) { const [dx, dy] = dir(a0 + k * TAU / 5, r * (.5 + .12 * open)); circ(O, x + dx, y + dy, r * (.34 + .06 * open)); }
    for (let k = 0; k < 5; k++) { const [dx, dy] = dir(a0 + (k + .5) * TAU / 5, r * .55); D.moveTo(x, y); D.lineTo(x + dx, y + dy); }
    dots.push(x, y, r * .18);
  },
  // ORGANISM · maple key: a seed with one veined wing, spinning down like a helicopter
  // (not a plain leaf: the leaf is this level's recipe piece and must not look like food)
  (O, D, dots, x, y, r, t, s) => {
    const a = s * 2 + t * 2.2, L = r * 1.9, W = r * .5, b = r * .45;
    const bx = x - Math.cos(a) * L * .4, by = y - Math.sin(a) * L * .4;
    leaf(O, bx, by, L, W, a, b, 7); circ(O, bx, by, r * .3);
    for (let k = 0; k < 4; k++) { const w = -.7 + k * .45; D.moveTo(bx, by); for (let i = 1; i <= 3; i++) { const q = onLeaf(bx, by, L, W, a, b, i * .28, w * i / 3); D.lineTo(q[0], q[1]); } }
    dots.push(bx, by, r * .13);
  },
  // LATTICE · frost fern: a frond of leaflets ending in a curled tip (frost grows like this)
  (O, D, dots, x, y, r, t, s) => {
    const a = s * 2 + Math.sin(t * .6 + s) * .3, L = r * 2.2, b = r * .35, bx = x - Math.cos(a) * L * .5, by = y - Math.sin(a) * L * .5;
    rib(D, bx, by, L, a, b, 0, .8, 5);
    for (let i = 1; i <= 4; i++) {
      const u = i * .16, [mx, my] = onLeaf(bx, by, L, 0, a, b, u, 0), ta = a + Math.atan2(2 * b * u, L), sway = .12 * Math.sin(t * 2 + i + s);
      for (const sd of [-1, 1]) leaf(O, mx, my, r * (.66 - i * .1), r * .17, ta + sd * (1.05 + sway), 0, 3);
    }
    const [cx, cy] = onLeaf(bx, by, L, 0, a, b, .8, 0), ta = a + Math.atan2(2 * b * .8, L);   // fiddlehead curl
    const ox = cx + Math.cos(ta + PI / 2) * r * .3, oy = cy + Math.sin(ta + PI / 2) * r * .3;
    D.moveTo(cx, cy);
    for (let i = 1; i <= 8; i++) { const u = i / 8, ang = ta - PI / 2 + u * 4.2, rad = r * .3 * (1 - u * .8); D.lineTo(ox + Math.cos(ang) * rad, oy + Math.sin(ang) * rad); }
    dots.push(bx, by, r * .1);
  },
  // SERPENT · feather: a plume with an eye near the tip, for a feathered serpent
  (O, D, dots, x, y, r, t, s) => {
    const a = s * 2 + t * .2, L = r * 2.3, W = r * .5, b = r * .4 * Math.sin(t * .9 + s), bx = x - Math.cos(a) * L * .5, by = y - Math.sin(a) * L * .5;
    leaf(O, bx, by, L, W, a, b, 7); rib(D, bx, by, L, a, b, -.15, .95, 5);
    for (let i = 1; i <= 4; i++) { const u = i * .13, m = onLeaf(bx, by, L, W, a, b, u, 0); for (const w of [-.9, .9]) { const e = onLeaf(bx, by, L, W, a, b, u + .1, w); D.moveTo(m[0], m[1]); D.lineTo(e[0], e[1]); } }
    const [ex, ey] = onLeaf(bx, by, L, W, a, b, .72, 0); circ(D, ex, ey, r * .2); dots.push(ex, ey, r * .1);
  },
  // VORTEX · dandelion seed: a parachute of filaments riding the wind
  (O, D, dots, x, y, r, t, s) => {
    const up = -PI / 2 + Math.sin(t * .7 + s) * .4, c = Math.cos(up), sn = Math.sin(up), fan = 1 + .12 * Math.sin(t * 2 + s);
    const sx = x - c * r * .9, sy = y - sn * r * .9, tx = x + c * r * .3, ty = y + sn * r * .3;
    leaf(O, sx - c * r * .45, sy - sn * r * .45, r * .55, r * .14, up, 0, 3);
    D.moveTo(sx, sy); D.lineTo(tx, ty);
    for (let k = 0; k < 9; k++) { const [dx, dy] = dir(up + (k - 4) * .3 * fan, r * .85); D.moveTo(tx, ty); D.lineTo(tx + dx, ty + dy); if (k % 2 === 0) dots.push(tx + dx, ty + dy, r * .07); }
  },
  // PLANET · droplet, with a glint
  (O, D, dots, x, y, r, t, s) => {
    const tilt = Math.sin(t * .9 + s) * .25, c = Math.cos(tilt), sn = Math.sin(tilt), P = (px, py) => [x + c * px - sn * py, y + sn * px + c * py];
    for (let i = 0; i <= 16; i++) { const th = i / 16 * TAU, [px, py] = P(r * .8 * Math.sin(th) * Math.sin(th / 2), r * (.25 - 1.05 * Math.cos(th))); i ? O.lineTo(px, py) : O.moveTo(px, py); }
    O.closePath();
    for (let i = 0; i <= 4; i++) { const th = 3.7 + i * .2, [px, py] = P(r * .55 * Math.sin(th) * Math.sin(th / 2), r * (.35 - .7 * Math.cos(th))); i ? D.lineTo(px, py) : D.moveTo(px, py); }
    const [gx, gy] = P(-r * .22, r * .45); dots.push(gx, gy, r * .1);
  },
  // STAR · flare petal: a flame-shaped petal with a hotter flame inside it, flickering
  (O, D, dots, x, y, r, t, s) => {
    const a = s * 2 + t * .25, b = r * .3 * Math.sin(t * 6.5 + s) + r * .1 * Math.sin(t * 11 + s * 3), c = Math.cos(a), sn = Math.sin(a);
    const bx = x - c * r * 1.0, by = y - sn * r * 1.0;
    leaf(O, bx, by, r * 2.1, r * .6, a, b, 7); leaf(D, bx + c * r * .25, by + sn * r * .25, r * 1.25, r * .28, a, b * .6, 5);
    dots.push(bx + c * r * .3, by + sn * r * .3, r * .14);
  },
  // GALAXY · spiral bud: a two-armed fiddlehead turning around a bright core
  (O, D, dots, x, y, r, t, s) => {
    const a0 = s * 2 - t * .8;
    circ(O, x, y, r * .26);
    for (let arm = 0; arm < 2; arm++) {
      for (let i = 0; i <= 10; i++) { const u = i / 10, [dx, dy] = dir(a0 + arm * PI + u * 3.2, r * (.26 + .9 * u)); i ? D.lineTo(x + dx, y + dy) : D.moveTo(x + dx, y + dy); }
      const [dx, dy] = dir(a0 + arm * PI + 2.2, r * .9); dots.push(x + dx, y + dy, r * .08);
    }
  },
];
export const FOOD_NAMES = ['gluon bud', 'neutrino seed', 'photon pod', 'sprout', 'vesicle', 'cilia tuft', 'blossom', 'maple key', 'frost fern', 'feather', 'dandelion seed', 'droplet', 'flare petal', 'spiral bud'];
const fdots = [];
// ti: which scale's food. The outline takes the food colour, details a paler tint of it.
// Below a few pixels on screen the detail lines are skipped: they would only blur.
export function drawFood(ti, x, y, r, t, seed, col, a = 1) {
  if (a <= .01) return;
  const ctx = R.ctx, LW = R.LW, px = r / LW, O = newPath(), D = newPath();
  fdots.length = 0;
  FOOD[ti % FOOD.length](O, D, fdots, x, y, r, t, seed);
  const pale = mix(col, [255, 255, 255], .5);
  ctx.fillStyle = rgba(col, .13 * a); ctx.fill(O);   // no glow stroke: there can be ~90 of these, and the bloom pass glows them anyway
  ctx.strokeStyle = rgba(col, .95 * a); ctx.lineWidth = 1.2 * LW; ctx.stroke(O);
  if (px > 3.5) { ctx.strokeStyle = rgba(pale, .6 * a); ctx.lineWidth = .9 * LW; ctx.stroke(D); }
  ctx.fillStyle = rgba(pale, a);
  for (let i = 0; i < fdots.length; i += 3) if (fdots[i + 2] / LW > .6) { ctx.beginPath(); ctx.arc(fdots[i], fdots[i + 1], fdots[i + 2], 0, TAU); ctx.fill(); }
}

// ------------------------------------------------------------------ recipe pieces
// Same vocabulary as the food, one silhouette per piece. Rules: a piece never looks like its
// scale's food, and pieces in one recipe differ in shape as well as colour. Shapes fit in ~r.
function veins(p, x, y, L, W, ang, bend, n) {
  for (let k = 1; k <= n; k++) {
    const u = k / (n + 1) * .85, m = onLeaf(x, y, L, W, ang, bend, u, 0);
    for (const w of [-.85, .85]) { const e = onLeaf(x, y, L, W, ang, bend, u + .14, w); p.moveTo(m[0], m[1]); p.lineTo(e[0], e[1]); }
  }
}
function ring(p, x, y, rad, n, f) {   // a closed loop whose radius f(theta) can wobble
  for (let i = 0; i <= n; i++) { const th = i / n * TAU, rr = f ? f(th) : rad; i ? p.lineTo(x + Math.cos(th) * rr, y + Math.sin(th) * rr) : p.moveTo(x + Math.cos(th) * rr, y + Math.sin(th) * rr); }
  p.closePath();
}
// quark: an almond seed inside a vibrating closed string (the hero's strings)
const quark = (O, D, dots, x, y, r, t, s) => {
  const a = s * 2 + t * .5; leaf(O, x - Math.cos(a) * r * .7, y - Math.sin(a) * r * .7, r * 1.4, r * .48, a, 0, 6);
  ring(D, x, y, 0, 28, th => r * (.95 + .09 * Math.sin(th * 3 + t * 9 + s)));
  dots.push(x, y, r * .13);
};
// atom: a core with one leaf per bond (C 4, N 3, O 2, H 1) inside its electron shell
const atom = n => (O, D, dots, x, y, r, t, s) => {
  const a0 = s + t * .4; circ(O, x, y, r * .3);
  for (let k = 0; k < n; k++) { const a = a0 + k * TAU / n, [dx, dy] = dir(a, r * .3); leaf(O, x + dx, y + dy, r * .7, r * .26, a, r * .08 * Math.sin(t * 2 + k + s), 5); }
  circ(D, x, y, r * .86); dots.push(x, y, r * .12);
};
const lobes = (O, x, y, r, a) => { for (let k = 0; k < 3; k++) { const [dx, dy] = dir(a + k * TAU / 3, r * .36); circ(O, x + dx, y + dy, r * .46); } };

const PIECE_PAINT = {
  qr: quark, qg: quark, qb: quark,
  // NUCLEUS: proton and neutron are both three-lobed (three quarks); the proton carries a +
  p: (O, D, dots, x, y, r, t, s) => { lobes(O, x, y, r, s + t * .6); D.moveTo(x - r * .3, y); D.lineTo(x + r * .3, y); D.moveTo(x, y - r * .3); D.lineTo(x, y + r * .3); },
  n: (O, D, dots, x, y, r, t, s) => { lobes(O, x, y, r, s - t * .6); circ(D, x, y, r * .2); },
  // electron: a bead riding a tilted orbit
  e: (O, D, dots, x, y, r, t, s) => {
    const rot = s + t * 1.2, c = Math.cos(rot), sn = Math.sin(rot), u = t * 3 + s, ex = Math.cos(u) * r * .95, ey = Math.sin(u) * r * .35;
    circ(O, x, y, r * .24); D.moveTo(x + c * r * .95, y + sn * r * .95); D.ellipse(x, y, r * .95, r * .35, rot, 0, TAU);
    dots.push(x + c * ex - sn * ey, y + sn * ex + c * ey, r * .14);
  },
  C: atom(4), N: atom(3), O: atom(2), H: atom(1),
  // PROTEIN (ordered recipe, so four clearly different shapes)
  a0: (O, D, dots, x, y, r, t, s) => { const a = s + t * .5; for (let k = 0; k < 4; k++) leaf(O, x, y, r * .95, r * .34, a + k * PI / 2, 0, 5); dots.push(x, y, r * .14); },   // cross bud
  a1: (O, D, dots, x, y, r, t, s) => {   // tendril curling out to a leaf
    const a0 = s + t * .4; circ(O, x, y, r * .22); let px = x, py = y, ang = a0;
    for (let i = 0; i <= 12; i++) { const u = i / 12; ang = a0 + u * 4.6; px = x + Math.cos(ang) * r * (.22 + .62 * u); py = y + Math.sin(ang) * r * (.22 + .62 * u); i ? D.lineTo(px, py) : D.moveTo(px, py); }
    leaf(O, px, py, r * .55, r * .2, ang + PI / 2, 0, 4);
  },
  a2: (O, D, dots, x, y, r, t, s) => {   // aromatic ring: six petals round a hexagon
    const a = s + t * .3; for (let k = 0; k < 6; k++) { const [dx, dy] = dir(a + k * TAU / 6, r * .66); circ(O, x + dx, y + dy, r * .22); }
    for (let k = 0; k <= 6; k++) { const [dx, dy] = dir(a + k * TAU / 6, r * .66); k ? D.lineTo(x + dx, y + dy) : D.moveTo(x + dx, y + dy); }
  },
  a3: (O, D, dots, x, y, r, t, s) => {   // forked twig with a leaf on each tip
    const up = -PI / 2 + Math.sin(t * .8 + s) * .3, [bx, by] = dir(up + PI, r * .85), fx = x, fy = y;
    D.moveTo(x + bx, y + by); D.lineTo(fx, fy);
    for (const d of [-.6, .6, 0]) { const a = up + d, [ex, ey] = dir(a, r * (d ? .35 : .15)); D.moveTo(fx, fy); D.lineTo(fx + ex, fy + ey); leaf(O, fx + ex, fy + ey, r * .55, r * .2, a, 0, 4); }
    dots.push(x + bx, y + by, r * .12);
  },
  // CELL
  chan: (O, D, dots, x, y, r, t, s) => {   // a gate of two bowed petals; ions slip through
    const open = .3 + .12 * (.5 + .5 * Math.sin(t * 2 + s));   // the gap breathes; tips lean in
    for (const sd of [-1, 1]) leaf(O, x + sd * r * open, y + r * .9, r * 1.8, r * .2, -PI / 2, sd * r * .12, 6);
    const u = (t * .7 + s) % 1; dots.push(x, y + r * (.8 - 1.6 * u), r * .11);
  },
  pump: (O, D, dots, x, y, r, t, s) => { const a = s + t * 2.4; for (let k = 0; k < 4; k++) leaf(O, x, y, r * .95, r * .28, a + k * PI / 2, r * .38, 5); circ(D, x, y, r * .24); dots.push(x, y, r * .12); },   // pinwheel rotor
  motor: (O, D, dots, x, y, r, t, s) => {   // flagellar motor: a spoked ring and its whip
    const cx = x - r * .38; circ(O, cx, y, r * .42);
    for (let k = 0; k < 6; k++) { const [dx, dy] = dir(t * 3 + k * TAU / 6, r * .4); D.moveTo(cx, y); D.lineTo(cx + dx, y + dy); }
    D.moveTo(cx + r * .42, y); for (let i = 1; i <= 10; i++) { const u = i / 10; D.lineTo(cx + r * (.42 + u * .95), y + Math.sin(u * 7 - t * 9 + s) * r * .22 * u); }
  },
  // XENOBOT
  skin: (O, D, dots, x, y, r, t, s) => { ring(O, x, y, 0, 6, th => r * (.88 + .06 * Math.sin(th * 2 + s))); circ(D, x, y, r * .28); dots.push(x + r * .08, y - r * .06, r * .1); },   // flat cell, nucleus
  musc: (O, D, dots, x, y, r, t, s) => {   // spindle muscle fibre that contracts, with striations
    const k = .5 + .5 * Math.sin(t * 3 + s), L = r * 2 * (.95 - .15 * k), W = r * (.36 + .1 * k), a = s, bx = x - Math.cos(a) * L / 2, by = y - Math.sin(a) * L / 2;
    leaf(O, bx, by, L, W, a, 0, 7);
    for (let i = 1; i <= 5; i++) { const u = i / 6, p0 = onLeaf(bx, by, L, W, a, 0, u, -.8), p1 = onLeaf(bx, by, L, W, a, 0, u, .8); D.moveTo(p0[0], p0[1]); D.lineTo(p1[0], p1[1]); }
  },
  // SWARM: a pea pod of recruits
  bot: (O, D, dots, x, y, r, t, s) => {
    const a = s + Math.sin(t * .9 + s) * .4, L = r * 2, W = r * .5, b = r * .25, bx = x - Math.cos(a) * L / 2, by = y - Math.sin(a) * L / 2;
    leaf(O, bx, by, L, W, a, b, 7); rib(D, bx, by, L, a, b, .05, .95, 5);
    for (const u of [.3, .5, .7]) { const q = onLeaf(bx, by, L, W, a, b, u, 0); dots.push(q[0], q[1], r * .15 * (1 + .15 * Math.sin(t * 4 + u * 9))); }
  },
  // ORGANISM: frogspawn egg with a curled embryo, and the veined leaf
  egg: (O, D, dots, x, y, r, t, s) => {
    circ(O, x, y, r * .82); circ(D, x, y, r * .6);
    const a0 = s + t * .6; for (let i = 0; i <= 10; i++) { const u = i / 10, [dx, dy] = dir(a0 + u * 4, r * (.36 - .26 * u)); i ? D.lineTo(x + dx, y + dy) : D.moveTo(x + dx, y + dy); }
    const [ex, ey] = dir(a0, r * .36); dots.push(x + ex, y + ey, r * .11);
  },
  leaf: (O, D, dots, x, y, r, t, s) => {
    const a = s * 2 + Math.sin(t * .8 + s) * .5, L = r * 2.1, W = r * .62, b = r * .3 * Math.sin(t * 1.1 + s), bx = x - Math.cos(a) * L * .5, by = y - Math.sin(a) * L * .5;
    leaf(O, bx, by, L, W, a, b, 7); rib(D, bx, by, L, a, b); veins(D, bx, by, L, W, a, b, 3);
    const tp = onLeaf(bx, by, L, W, a, b, 1, 0); dots.push(tp[0], tp[1], r * .12);
  },
  // LATTICE: a faceted crystal leaf, and a junction whose arms end in buds
  shard: (O, D, dots, x, y, r, t, s) => {
    const a = s + t * .35, L = r * 2, W = r * .6, bx = x - Math.cos(a) * L / 2, by = y - Math.sin(a) * L / 2;
    leaf(O, bx, by, L, W, a, 0, 3);
    for (const [u, w] of [[1 / 3, 1], [1 / 3, -1], [2 / 3, 1], [2 / 3, -1], [1, 0]]) { const q = onLeaf(bx, by, L, W, a, 0, u, w); D.moveTo(bx, by); D.lineTo(q[0], q[1]); }
  },
  node: (O, D, dots, x, y, r, t, s) => {
    const a0 = s + t * .5; circ(O, x, y, r * .24);
    for (let k = 0; k < 3; k++) { const a = a0 + k * TAU / 3, [ex, ey] = dir(a, r * .58); D.moveTo(x, y); D.lineTo(x + ex, y + ey); leaf(O, x + ex, y + ey, r * .42, r * .2, a, 0, 4); }
    dots.push(x, y, r * .11);
  },
  // SERPENT: an ammonite coil, and a rune (a turning curved triangle in a circle)
  coil: (O, D, dots, x, y, r, t, s) => {
    const a0 = s + t * .5; circ(O, x, y, r * .92); let px = x, py = y;
    for (let i = 0; i <= 26; i++) { const u = i / 26, [dx, dy] = dir(a0 + u * 13, r * .88 * u ** 1.3); px = x + dx; py = y + dy; i ? D.lineTo(px, py) : D.moveTo(px, py); }
    for (let k = 0; k < 6; k++) { const u = .45 + k * .09, [dx, dy] = dir(a0 + u * 13, r * .88 * u ** 1.3), [qx, qy] = dir(a0 + u * 13, r * .88 * (u + .14) ** 1.3); D.moveTo(x + dx, y + dy); D.lineTo(x + qx, y + qy); }
  },
  glyph: (O, D, dots, x, y, r, t, s) => {
    const a0 = s - t * .7; circ(O, x, y, r * .92);
    for (let k = 0; k < 3; k++) { const p0 = dir(a0 + k * TAU / 3, r * .6), p1 = dir(a0 + (k + 1) * TAU / 3, r * .6), c = dir(a0 + (k + .5) * TAU / 3, r * .52);
      if (!k) D.moveTo(x + p0[0], y + p0[1]); for (let i = 1; i <= 5; i++) { const u = i / 5, m = (1 - u) * (1 - u), n = 2 * u * (1 - u), q = u * u; D.lineTo(x + m * p0[0] + n * c[0] + q * p1[0], y + m * p0[1] + n * c[1] + q * p1[1]); } }
    dots.push(x, y, r * .12);
  },
  // VORTEX: a three-puff cloud with rain, and a lightning bolt that flickers
  cloud: (O, D, dots, x, y, r, t, s) => {
    const b = Math.sin(t * 1.5 + s) * r * .04;
    circ(O, x - r * .42, y + r * .05, r * .38 + b); circ(O, x, y - r * .2, r * .5 - b); circ(O, x + r * .44, y + r * .08, r * .36 + b);
    for (let k = 0; k < 3; k++) { const u = (t * 1.6 + k / 3 + s) % 1, rx = x + (k - 1) * r * .38 - u * r * .15, ry = y + r * (.5 + u * .45); D.moveTo(rx, ry); D.lineTo(rx - r * .08, ry + r * .2); }
  },
  bolt: (O, D, dots, x, y, r, t, s) => {
    const P = [[.25, -1], [-.38, .12], [-.02, .08], [-.25, 1], [.38, -.12], [.02, -.08]];
    P.forEach(([u, v], i) => i ? O.lineTo(x + u * r, y + v * r) : O.moveTo(x + u * r, y + v * r)); O.closePath();
    if (Math.sin(t * 13 + s * 5) > .3) { D.moveTo(x - r * .3, y + r * .1); D.lineTo(x - r * .62, y + r * .42); D.lineTo(x - r * .5, y + r * .62); }   // a flicker of a side branch
  },
  // PLANET (and STAR): a layered pebble, and a crystal cluster
  rock: (O, D, dots, x, y, r, t, s) => {
    const a = s + t * .2, f = th => r * (.78 + .1 * Math.sin(th * 3 + s * 7) + .06 * Math.sin(th * 5 + s * 3));
    ring(O, x, y, 0, 18, th => f(th - a));
    for (const v of [-.25, .2]) { D.moveTo(x - r * .6, y + v * r); for (let i = 1; i <= 6; i++) { const u = i / 6; D.lineTo(x + r * (-.6 + 1.2 * u), y + r * (v + .12 * Math.sin(u * PI + v * 9))); } }
  },
  crys: (O, D, dots, x, y, r, t, s) => {
    const up = -PI / 2 + Math.sin(t * .6 + s) * .15, bx = x - Math.cos(up) * r * .8, by = y - Math.sin(up) * r * .8;
    for (const [d, L] of [[-.48, 1.25], [0, 1.75], [.5, 1.1]]) { leaf(O, bx, by, r * L, r * .26, up + d, 0, 3); rib(D, bx, by, r * L, up + d, 0, .1, .9, 1); }
  },
  // STAR and GALAXY: a curling wisp of gas, and a sunflower sunlet
  gas: (O, D, dots, x, y, r, t, s) => {
    // two swept wisps turning round each other (an open S, never a closed blob like the rock)
    const a0 = s + t * .7;
    for (let k = 0; k < 2; k++) {
      const a = a0 + k * PI, b = r * .55; leaf(O, x, y, r * 1.05, r * .3, a, b, 6);
      const [ex, ey] = onLeaf(x, y, r * 1.05, 0, a, b, 1, 0), ta = a + Math.atan2(2 * b, r * 1.05);
      D.moveTo(ex, ey); for (let i = 1; i <= 6; i++) { const u = i / 6, [dx, dy] = dir(ta + PI / 2 + u * 3.5, r * .22 * (1 - u * .6)); D.lineTo(ex + Math.cos(ta + PI / 2) * -r * .22 + dx, ey + Math.sin(ta + PI / 2) * -r * .22 + dy); }
    }
    dots.push(x, y, r * .12);
  },
  sunlet: (O, D, dots, x, y, r, t, s) => {
    const a0 = s + t * .3; for (let k = 0; k < 10; k++) { const a = a0 + k * TAU / 10, [dx, dy] = dir(a, r * .42); leaf(O, x + dx, y + dy, r * (.5 + .08 * Math.sin(t * 3 + k)), r * .14, a, 0, 3); }
    circ(D, x, y, r * .42); dots.push(x, y, r * .2);
  },
};
export const PIECE_NAMES = { qr: 'red quark', qg: 'green quark', qb: 'blue quark', p: 'proton', n: 'neutron', e: 'electron', C: 'carbon', N: 'nitrogen', O: 'oxygen', H: 'hydrogen', a0: 'amino · bud', a1: 'amino · tendril', a2: 'amino · ring', a3: 'amino · twig', chan: 'channel', pump: 'pump', motor: 'motor', skin: 'skin cell', musc: 'muscle', bot: 'recruit pod', egg: 'egg', leaf: 'leaf', shard: 'shard', node: 'node', coil: 'coil', glyph: 'glyph', cloud: 'cloud', bolt: 'bolt', rock: 'rock', crys: 'crystal', gas: 'gas', sunlet: 'sunlet' };

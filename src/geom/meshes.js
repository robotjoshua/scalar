// Wireframe mesh library: every form in the game is built here once, as vertex + edge lists.
import { TAU, PI } from '../util.js';

// ------------------------------------------------------------------ mesh library
function M() { return { v: [], e: [] }; }
function av(m, x, y, z) { m.v.push(x, y, z); return m.v.length / 3 - 1; }
function polyline(m, pts, closed) {
  const ids = pts.map(p => av(m, p[0], p[1], p[2]));
  for (let i = 0; i < ids.length - 1; i++) m.e.push(ids[i], ids[i + 1]);
  if (closed) m.e.push(ids[ids.length - 1], ids[0]);
}
function merge(m, s, ox = 0, oy = 0, oz = 0, k = 1, ky = null, kz = null) {
  const base = m.v.length / 3; ky = ky ?? k; kz = kz ?? k;
  for (let i = 0; i < s.v.length; i += 3) m.v.push(s.v[i] * k + ox, s.v[i + 1] * ky + oy, s.v[i + 2] * kz + oz);
  for (const e of s.e) m.e.push(e + base);
  return m;
}
function fin(m) { return { v: new Float32Array(m.v), e: new Uint16Array(m.e), n: m.v.length / 3 }; }
function noise3(seed) {
  const k = []; let s = seed * 9301 + 49297;
  const r = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < 5; i++) k.push([r() * 2 - 1, r() * 2 - 1, r() * 2 - 1, r() * TAU, 1.5 + r() * 3]);
  return (x, y, z) => k.reduce((a, q) => a + Math.sin((q[0] * x + q[1] * y + q[2] * z) * q[4] + q[3]), 0) / k.length;
}
function uvSphere(lat = 5, lon = 8, seg = 28, def = null, sx = 1, sy = 1, sz = 1) {
  const m = M(), P = (th, ph) => {
    const x = Math.sin(th) * Math.cos(ph), y = Math.cos(th), z = Math.sin(th) * Math.sin(ph);
    const k = def ? 1 + def(x, y, z) : 1;
    return [x * k * sx, y * k * sy, z * k * sz];
  };
  for (let j = 1; j < lat; j++) { const th = PI * j / lat; const ring = []; for (let i = 0; i < seg; i++) ring.push(P(th, TAU * i / seg)); polyline(m, ring, true); }
  for (let i = 0; i < lon; i++) { const ph = TAU * i / lon; const mer = []; for (let j = 0; j <= seg / 2; j++) mer.push(P(PI * j / (seg / 2), ph)); polyline(m, mer, false); }
  return m;
}
function icosphere(freq = 1, def = null) {
  const t = (1 + Math.sqrt(5)) / 2;
  let V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
  let F = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  const norm = v => { const l = Math.hypot(...v); return v.map(c => c / l); };
  V = V.map(norm);
  for (let f = 1; f < freq; f++) {
    const cache = {}, NF = [];
    const mid = (a, b) => { const k = a < b ? a + '_' + b : b + '_' + a; if (cache[k] === undefined) { V.push(norm([(V[a][0] + V[b][0]) / 2, (V[a][1] + V[b][1]) / 2, (V[a][2] + V[b][2]) / 2])); cache[k] = V.length - 1; } return cache[k]; };
    for (const [a, b, c] of F) { const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a); NF.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]); }
    F = NF;
  }
  const m = M();
  for (const v of V) { const k = def ? 1 + def(...v) : 1; av(m, v[0] * k, v[1] * k, v[2] * k); }
  const seen = new Set();
  for (const [a, b, c] of F) for (const [x, y] of [[a, b], [b, c], [c, a]]) { const k = x < y ? x * 4096 + y : y * 4096 + x; if (!seen.has(k)) { seen.add(k); m.e.push(x, y); } }
  return m;
}
function torusC(R = .72, r = .26, gap = .62, nu = 20, nv = 8, seed = 1) {
  const m = M(), nz = noise3(seed);
  const P = (u, v) => { const w = 1 + .07 * nz(Math.cos(u), Math.sin(u), 0); const t = r * (1 + .12 * Math.sin(4 * u)); return [(R * w + t * Math.cos(v)) * Math.cos(u), (R * w + t * Math.cos(v)) * Math.sin(u), t * Math.sin(v)]; };
  const us = Array.from({ length: nu + 1 }, (_, i) => gap + (TAU - 2 * gap) * i / nu);
  for (const u of us) polyline(m, Array.from({ length: nv }, (_, k) => P(u, TAU * k / nv)), true);
  for (let k = 0; k < nv; k++) polyline(m, us.map(u => P(u, TAU * k / nv)), false);
  return m;
}
function triStack() {
  const m = M();
  const tri = (s, z, rot) => {
    const pts = [];
    for (let i = 0; i < 36; i++) {
      const a = TAU * i / 36, rel = ((a - rot) % (TAU / 3) + TAU / 3) % (TAU / 3) - PI / 3;
      const rr = s * (.7 * Math.cos(PI / 3) / Math.cos(rel) + .3 * .62);
      pts.push([rr * Math.cos(a), rr * Math.sin(a), z]);
    }
    return pts;
  };
  const layers = [-.45, -.15, .15, .45];
  layers.forEach((z, i) => polyline(m, tri(1 - Math.abs(z) * .7, z, -PI / 2 + i * .12), true));
  for (let k = 0; k < 3; k++) { const a = -PI / 2 + k * TAU / 3; polyline(m, layers.map((z, i) => { const s = (1 - Math.abs(z) * .7) * .62; return [s * Math.cos(a + i * .12), s * Math.sin(a + i * .12), z]; }), false); }
  return m;
}
function ring(r = 1, n = 40, axis = 'y') { const m = M(); polyline(m, Array.from({ length: n }, (_, i) => { const a = TAU * i / n; return axis === 'y' ? [r * Math.cos(a), 0, r * Math.sin(a)] : axis === 'x' ? [0, r * Math.cos(a), r * Math.sin(a)] : [r * Math.cos(a), r * Math.sin(a), 0]; }), true); return m; }
function helix(len = 2, rad = .2, turns = 3, n = 50, ox = 0) { const m = M(); polyline(m, Array.from({ length: n + 1 }, (_, i) => { const t = i / n, a = t * turns * TAU; return [ox + rad * Math.cos(a), -len / 2 + len * t, rad * Math.sin(a)]; }), false); return m; }
function solid(kind) {
  const m = M(); let V, E;
  if (kind === 'cube') { V = [[-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1], [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]].map(v => v.map(c => c * .62)); E = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]; }
  if (kind === 'tetra') { V = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map(v => v.map(c => c * .62)); E = [[0, 1], [0, 2], [0, 3], [1, 2], [1, 3], [2, 3]]; }
  if (kind === 'octa') { V = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]; E = []; for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) if (Math.abs(V[i][0] * V[j][0] + V[i][1] * V[j][1] + V[i][2] * V[j][2]) < .1) E.push([i, j]); }
  V.forEach(v => av(m, ...v)); E.forEach(e => m.e.push(...e));
  return m;
}
function atomMesh(ports) {
  const m = icosphere(2);
  const dirs = { 4: [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]], 3: [[1, 0, 0], [-.5, .866, 0], [-.5, -.866, 0]], 2: [[.79, .61, 0], [-.79, .61, 0]], 1: [[0, -1, 0]] }[ports];
  for (const d0 of dirs) {
    const l = Math.hypot(...d0), d = d0.map(c => c / l);
    polyline(m, [d.map(c => c), d.map(c => c * 1.7)], false);
    merge(m, solid('octa'), d[0] * 1.88, d[1] * 1.88, d[2] * 1.88, .2);
  }
  return m;
}
function spikes(m, n, r0, r1, seed) { const nz = noise3(seed); for (let i = 0; i < n; i++) { const th = Math.acos(1 - 2 * (i + .5) / n), ph = i * 2.39996; const d = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]; const L = r1 + .25 * nz(...d); polyline(m, [d.map(c => c * r0), d.map(c => c * L)], false); } return m; }

export const MESH = {};
(function buildMeshes() {
  MESH.tri = fin(triStack());
  MESH.ico1 = fin(icosphere(1)); MESH.ico2 = fin(icosphere(2));
  MESH.mote = fin(solid('octa'));
  MESH.electron = fin(merge(ring(1, 36, 'y'), icosphere(1), 1, 0, 0, .28));
  const cA = M(), cB = M();
  [[0, 0, 0], [.55, .1, .2], [-.5, .2, -.1], [.1, -.55, .15], [-.2, .5, .25], [.45, -.35, -.25], [-.45, -.3, .3]].forEach((p, i) => merge(i % 2 ? cB : cA, icosphere(1), p[0], p[1], p[2], .42));
  MESH.clusA = fin(cA); MESH.clusB = fin(cB);
  MESH.orbits = fin(merge(merge(M(), ring(1.5, 48, 'y')), ring(1.5, 48, 'z')));
  MESH.atom4 = fin(atomMesh(4)); MESH.atom3 = fin(atomMesh(3)); MESH.atom2 = fin(atomMesh(2)); MESH.atom1 = fin(atomMesh(1));
  MESH.cube = fin(solid('cube')); MESH.tetra = fin(solid('tetra')); MESH.octa = fin(solid('octa'));
  // ribosome: two lumpy subunits with a cleft where they meet, packed with coiled rRNA helices
  const nzL = noise3(3), nzS = noise3(7);
  MESH.riboL = fin(uvSphere(10, 16, 40, (x, y, z) => .14 * nzL(x * 1.6, y * 1.6, z * 1.6) + .06 * nzL(x * 4, y * 4, z * 4) - .22 * Math.exp(-((y + 1) ** 2) * 4) * Math.exp(-x * x * 2), 1.15, .72, .9));
  MESH.riboS = fin(uvSphere(8, 14, 34, (x, y, z) => .18 * nzS(x * 1.5, y * 1.5, z * 1.5) + .07 * nzS(x * 4, y * 4, z * 4) + .12 * Math.exp(-((x + .6) ** 2) * 6), .82, .36, .62));
  const rna = (sx, sy, sz, n, seed) => {
    const m = M(); let q = seed * 9301 + 7; const r = () => (q = (q * 9301 + 49297) % 233280) / 233280;
    for (let i = 0; i < n; i++) {
      const p0 = [(r() * 2 - 1) * .7, (r() * 2 - 1) * .7, (r() * 2 - 1) * .7], d = [r() * 2 - 1, r() * 2 - 1, r() * 2 - 1], L = .35 + r() * .45, bend = (r() - .5) * 2;
      const dl = Math.hypot(...d); d[0] /= dl; d[1] /= dl; d[2] /= dl;
      const a = [-d[1], d[0], 0], al = Math.hypot(...a) || 1; a[0] /= al; a[1] /= al;
      const b = [d[1] * a[2] - d[2] * a[1], d[2] * a[0] - d[0] * a[2], d[0] * a[1] - d[1] * a[0]];
      const pts = [];
      for (let k = 0; k <= 40; k++) {
        const t = k / 40, th = t * 5 * TAU, c = Math.cos(th) * .07, s2 = Math.sin(th) * .07, bb = bend * t * t * .4;
        pts.push([(p0[0] + d[0] * L * t + a[0] * (c + bb) + b[0] * s2) * sx, (p0[1] + d[1] * L * t + a[1] * (c + bb) + b[1] * s2) * sy, (p0[2] + d[2] * L * t + a[2] * (c + bb) + b[2] * s2) * sz]);
      }
      polyline(m, pts, false);
    }
    return m;
  };
  MESH.riboLrna = fin(rna(1.15, .72, .9, 14, 5));
  MESH.riboSrna = fin(rna(.82, .36, .62, 8, 9));
  // cell membrane: a real bilayer: outer and inner leaflets with lipid tails between
  const mem = uvSphere(7, 12, 36, (x, y, z) => .07 * noise3(11)(x, y, z));
  merge(mem, uvSphere(5, 8, 28, (x, y, z) => .07 * noise3(11)(x, y, z)), 0, 0, 0, .88);
  for (let i = 0; i < 110; i++) { const th = Math.acos(1 - 2 * (i + .5) / 110), ph = i * 2.39996, d = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)], k = 1 + .07 * noise3(11)(...d); polyline(mem, [d.map(c => c * .88 * k), d.map(c => c * .97 * k)], false); }
  MESH.membrane = fin(mem);
  // amino acids as tiny molecules: N-Ca-C backbone, carbonyl O, side chain shaped by type
  const aa = side => {
    const m = M();
    polyline(m, [[-.6, .38, 0], [0, .18, 0], [.6, .38, 0]], false); polyline(m, [[0, .18, 0], [0, -.2, 0]], false);
    merge(m, icosphere(1), 0, .18, 0, .17); merge(m, icosphere(1), -.6, .38, 0, .12); merge(m, icosphere(1), .6, .38, 0, .12);
    merge(m, side, 0, -.58, 0, .5);
    return fin(m);
  };
  MESH.aa0 = aa(solid('cube')); MESH.aa1 = aa(solid('tetra')); MESH.aa2 = aa(solid('octa')); MESH.aa3 = aa(icosphere(1));
  MESH.atmo = fin(uvSphere(6, 10, 36));
  // LATTICE: a crystal core inside three rotating hex rings, with nodes at the corners
  const lt = merge(M(), icosphere(1), 0, 0, 0, .45);
  for (const [ax, ay] of [[0, 0], [PI / 2, 0], [PI / 4, PI / 3]]) {
    const pts = Array.from({ length: 6 }, (_, i) => { const a = i * TAU / 6; let p = [Math.cos(a) * .95, Math.sin(a) * .95, 0];
      p = [p[0], p[1] * Math.cos(ax) - p[2] * Math.sin(ax), p[1] * Math.sin(ax) + p[2] * Math.cos(ax)];
      return [p[0] * Math.cos(ay) + p[2] * Math.sin(ay), p[1], -p[0] * Math.sin(ay) + p[2] * Math.cos(ay)]; });
    polyline(lt, pts, true); pts.forEach(p => { merge(lt, solid('tetra'), p[0], p[1], p[2], .16); polyline(lt, [[0, 0, 0], p.map(c => c * .5)], false); });
  }
  MESH.lattice = fin(lt);
  MESH.serpSeg = fin(merge(merge(M(), solid('octa')), ring(.7, 18, 'x')));
  MESH.serpHead = fin(merge(merge(M(), icosphere(1)), ring(1.25, 24, 'x')));
  const shard = M(); const sv = [[0, -1.2, 0], [.4, .3, 0], [-.2, .3, .35], [-.2, .3, -.35], [0, .9, 0]];
  [[0, 1], [0, 2], [0, 3], [1, 2], [2, 3], [3, 1], [4, 1], [4, 2], [4, 3]].forEach(([a, b]) => polyline(shard, [sv[a], sv[b]], false)); MESH.shard = fin(shard);
  const node = merge(M(), icosphere(1), 0, 0, 0, .35); polyline(node, Array.from({ length: 6 }, (_, i) => [Math.cos(i * TAU / 6) * .9, Math.sin(i * TAU / 6) * .9, 0]), true); MESH.node = fin(node);
  MESH.coil = fin(torusC(.65, .2, .0001, 20, 7, 4));
  MESH.glyph = fin(merge(merge(M(), solid('cube')), solid('cube'), 0, 0, 0, .5));
  // FROG: squat body, bulging eyes, folded hind legs and front legs (faces +x)
  const fr = uvSphere(7, 11, 26, (x, y, z) => .06 * noise3(71)(x, y, z) + .14 * Math.max(0, x) * (y < 0 ? 1 : 0), .95, .5, .7);
  merge(fr, uvSphere(5, 8, 18), .6, -.38, .3, .22); merge(fr, uvSphere(5, 8, 18), .6, -.38, -.3, .22);
  merge(fr, icosphere(1), .72, -.42, .36, .08); merge(fr, icosphere(1), .72, -.42, -.36, .08);
  for (const sz of [1, -1]) {
    polyline(fr, [[-.55, .1, .55 * sz], [-.2, .35, .95 * sz], [-.85, .42, 1.05 * sz], [-1.25, .3, .85 * sz], [-1.4, .35, 1.1 * sz]], false);
    polyline(fr, [[-1.25, .3, .85 * sz], [-1.5, .3, .7 * sz]], false);
    polyline(fr, [[.45, .25, .45 * sz], [.75, .45, .75 * sz], [.95, .45, .7 * sz]], false);
  }
  polyline(fr, Array.from({ length: 12 }, (_, i) => { const a = -.9 + 1.8 * i / 11; return [.8 + .12 * Math.cos(a), .05, .42 * Math.sin(a)]; }), false);
  MESH.frog = fin(fr);
  // HERON: long neck, dagger beak, wings and stilt legs
  const hr = uvSphere(5, 8, 22, null, .7, .38, .4);
  polyline(hr, [[.55, -.1, 0], [.85, -.55, 0], [.75, -.95, 0], [1.05, -1.05, 0]], false);
  polyline(hr, [[1.05, -1.05, 0], [1.7, -1.0, 0], [1.05, -.97, 0]], false);
  for (const sz of [1, -1]) {
    const lead = Array.from({ length: 16 }, (_, i) => { const u = i / 15; return [.25 - 1.35 * u, -.3 * Math.sin(u * PI), sz * (.3 + 1.15 * Math.sin(u * PI * .9))]; });
    const trail = Array.from({ length: 16 }, (_, i) => { const u = 1 - i / 15; return [.25 - 1.35 * u, -.12 * Math.sin(u * PI), sz * (.3 + .6 * Math.sin(u * PI * .9))]; });
    polyline(hr, lead.concat(trail), true);
    for (let k = 1; k < 5; k++) { const u = k / 5; polyline(hr, [[.25 - 1.35 * u, -.3 * Math.sin(u * PI), sz * (.3 + 1.15 * Math.sin(u * PI * .9))], [.25 - 1.35 * u, -.12 * Math.sin(u * PI), sz * (.3 + .6 * Math.sin(u * PI * .9))]], false); }
  }
  polyline(hr, [[-.65, 0, 0], [-1.15, .12, 0]], false);
  for (const sz of [1, -1]) polyline(hr, [[-.1, .35, .12 * sz], [-.15, 1.0, .14 * sz], [-.2, 1.5, .14 * sz], [.05, 1.55, .18 * sz]], false);
  MESH.heron = fin(hr);
  // WHALE: long body, flukes, pectoral fins and throat grooves
  const wh = uvSphere(8, 12, 30, (x, y, z) => -.25 * Math.max(0, -x - .3) ** 1.4 + .05 * noise3(81)(x, y, z), 1.55, .52, .55);
  for (const sz of [1, -1]) { polyline(wh, [[-1.5, 0, 0], [-1.85, -.05, .55 * sz], [-2.15, .02, .62 * sz], [-1.95, 0, .2 * sz], [-1.85, 0, 0]], false); polyline(wh, [[.35, .3, .45 * sz], [.05, .62, .95 * sz], [-.2, .45, .55 * sz]], false); }
  for (let k = 0; k < 6; k++) polyline(wh, Array.from({ length: 10 }, (_, i) => { const u = i / 9; return [1.4 - u * .9, .3 + .12 * Math.sin(u * PI), (-.25 + k * .1) * (1 - u * .4)]; }), false);
  merge(wh, icosphere(1), 1.12, -.15, .42, .06); merge(wh, icosphere(1), 1.12, -.15, -.42, .06);
  MESH.whale = fin(wh);
  // STORM: hurricane spiral bands around a clear eye
  const st = M();
  for (let arm = 0; arm < 3; arm++) for (const off of [0, .1, .2]) polyline(st, Array.from({ length: 70 }, (_, i) => { const th = i / 69 * 4.3, r = .22 * Math.exp(.37 * th) * (1 + off * (1 - i / 69)) + off * .3; return [r * Math.cos(th + arm * TAU / 3), r * Math.sin(th + arm * TAU / 3), 0]; }), false);
  merge(st, ring(.2, 30, 'z')); merge(st, ring(.12, 24, 'z'), 0, 0, .08); merge(st, ring(1.2, 64, 'z'));
  MESH.storm = fin(st);
  // pieces
  const fly = merge(M(), uvSphere(3, 5, 12, null, .55, .3, .3)); polyline(fly, Array.from({ length: 13 }, (_, i) => { const a = i / 12 * TAU; return [-.05 + .3 * Math.cos(a), -.35 + .25 * Math.sin(a), .45 + .1 * Math.sin(a)]; }), true); polyline(fly, Array.from({ length: 13 }, (_, i) => { const a = i / 12 * TAU; return [-.05 + .3 * Math.cos(a), -.35 + .25 * Math.sin(a), -.45 - .1 * Math.sin(a)]; }), true);
  merge(fly, icosphere(1), .55, -.05, 0, .16); MESH.fly = fin(fly);
  const pad = M(); polyline(pad, Array.from({ length: 34 }, (_, i) => { const a = .28 + (TAU - .56) * i / 33; return [Math.cos(a), 0, Math.sin(a)]; }).concat([[0, 0, 0]]), true);
  for (let k = 0; k < 7; k++) { const a = .5 + k * .8; polyline(pad, [[0, 0, 0], [Math.cos(a) * .9, 0, Math.sin(a) * .9]], false); } MESH.pad = fin(pad);
  const kr = M(); polyline(kr, Array.from({ length: 14 }, (_, i) => { const a = -.4 + 2.6 * i / 13; return [.8 * Math.cos(a), .8 * Math.sin(a) - .3, 0]; }), false);
  for (let i = 0; i < 7; i++) { const a = -.2 + 2.2 * i / 6; polyline(kr, [[.8 * Math.cos(a), .8 * Math.sin(a) - .3, 0], [.55 * Math.cos(a), .55 * Math.sin(a) - .3, .15]], false); }
  polyline(kr, [[.75, -.6, 0], [1.15, -1.0, 0]], false); polyline(kr, [[.75, -.6, 0], [1.25, -.8, 0]], false); MESH.krill = fin(kr);
  const sq = merge(M(), uvSphere(4, 6, 16, null, .32, .7, .32), 0, -.3, 0); for (let k = 0; k < 6; k++) { const a = k * TAU / 6; polyline(sq, Array.from({ length: 8 }, (_, i) => { const u = i / 7; return [.18 * Math.cos(a) + .1 * Math.sin(u * 5), .35 + u * .75, .18 * Math.sin(a)]; }), false); } MESH.squid = fin(sq);
  MESH.cloud = fin(merge(merge(merge(M(), uvSphere(4, 6, 16), -.35, .1, 0, .45), uvSphere(4, 6, 16), .3, .05, 0, .5), uvSphere(4, 6, 16), 0, -.25, 0, .5));
  const bo = M(); polyline(bo, [[-.2, -1, 0], [.25, -.15, 0], [-.1, -.1, 0], [.3, 1, 0], [-.15, .1, 0], [.15, .05, 0], [-.2, -1, 0]], false); MESH.bolt = fin(bo);
  MESH.nucIn = fin(icosphere(2, (x, y, z) => .08 * noise3(5)(x, y, z)));
  // ion channel: a barrel of 7 helices around a pore
  const chb = M();
  for (let k = 0; k < 7; k++) { const a = k * TAU / 7, cx2 = .55 * Math.cos(a), cz2 = .55 * Math.sin(a); polyline(chb, Array.from({ length: 41 }, (_, i) => { const t = i / 40, th = t * 3.5 * TAU + a; return [cx2 + .15 * Math.cos(th), -.85 + 1.7 * t, cz2 + .15 * Math.sin(th)]; }), false); }
  merge(chb, ring(.72, 28, 'y'), 0, -.85, 0); merge(chb, ring(.72, 28, 'y'), 0, .85, 0); merge(chb, ring(.22, 14, 'y'), 0, 0, 0);
  MESH.channel = fin(chb);
  // transporter pump: two clamping lobes with a binding site, plus the cytoplasmic head
  const pump = M();
  merge(pump, uvSphere(5, 7, 20, (x, y, z) => .1 * noise3(13)(x, y, z)), -.3, -.05, 0, .42, .82, .5);
  merge(pump, uvSphere(5, 7, 20, (x, y, z) => .1 * noise3(17)(x, y, z)), .3, -.05, 0, .42, .82, .5);
  merge(pump, icosphere(2), 0, .9, 0, .3); merge(pump, icosphere(1), 0, -.1, 0, .13);
  MESH.pump = fin(pump);
  // rotary motor (ATP synthase): membrane c-ring, central stalk, six-lobed head
  const mot = M();
  for (let k = 0; k < 10; k++) { const a = k * TAU / 10; polyline(mot, [[.5 * Math.cos(a), .45, .5 * Math.sin(a)], [.5 * Math.cos(a), .9, .5 * Math.sin(a)]], false); }
  merge(mot, ring(.5, 30, 'y'), 0, .45, 0); merge(mot, ring(.5, 30, 'y'), 0, .9, 0);
  polyline(mot, [[0, .9, 0], [0, -.2, 0]], false); polyline(mot, [[.62, .7, 0], [.62, -.45, 0], [.3, -.6, 0]], false);
  for (let k = 0; k < 6; k++) { const a = k * TAU / 6; merge(mot, icosphere(1), .3 * Math.cos(a), -.55, .3 * Math.sin(a), .2); }
  merge(mot, icosphere(1), 0, -.85, 0, .14);
  MESH.motor = fin(mot);
  // tadpole body: plump head-body with eyes (the tail is painted live so it can swim)
  const tb = uvSphere(7, 11, 28, (x, y, z) => .06 * noise3(23)(x, y, z) + .12 * Math.max(0, x), .72, .5, .55);
  merge(tb, icosphere(1), .5, -.08, .34, .1); merge(tb, icosphere(1), .5, -.08, -.34, .1);
  for (let k = -1; k <= 1; k += 2) polyline(tb, Array.from({ length: 8 }, (_, i) => { const t = i / 7; return [-.1 + .2 * t, .2, k * (.52 + .08 * Math.sin(t * PI))]; }), false);
  MESH.tadBody = fin(tb);
  MESH.skin = fin(spikes(icosphere(1, (x, y, z) => .1 * noise3(2)(x, y, z)), 18, 1, 1.55, 4));
  MESH.muscle = fin(uvSphere(9, 6, 22, null, 1.4, .55, .55));
  MESH.torusC = fin(torusC(.72, .26, .62, 22, 8, 1));
  MESH.torusS = fin(torusC(.72, .26, .62, 12, 6, 2));
  const cone = M(); for (let k = 0; k <= 11; k++) { const y = -k * .8, rr = .14 + .36 * k / 11; polyline(cone, Array.from({ length: 14 }, (_, i) => [rr * Math.cos(TAU * i / 14), y, rr * Math.sin(TAU * i / 14)]), true); }
  for (let i = 0; i < 7; i++) { const a = TAU * i / 7; polyline(cone, [[.14 * Math.cos(a), 0, .14 * Math.sin(a)], [.5 * Math.cos(a), -8.8, .5 * Math.sin(a)]], false); }
  MESH.cone = fin(cone);
  // --- new upper tiers
  const tad = merge(M(), uvSphere(6, 9, 26, (x, y, z) => .08 * noise3(21)(x, y, z), .75, .62, .62), .35, 0, 0);
  for (let s = -1; s <= 1; s++) polyline(tad, Array.from({ length: 30 }, (_, i) => { const t = i / 29; const w = (1 - t) * .3; return [-.3 - 1.6 * t, s * w + .25 * Math.sin(t * 7) * t, 0]; }), false);
  for (let i = 1; i < 10; i++) { const t = i / 10, w = (1 - t) * .3, x = -.3 - 1.6 * t, o = .25 * Math.sin(t * 7) * t; polyline(tad, [[x, -w + o, 0], [x, w + o, 0]], false); }
  polyline(tad, [[.72, .22, .3], [.8, .22, .3]], false); polyline(tad, [[.72, .22, -.3], [.8, .22, -.3]], false);
  MESH.tadpole = fin(tad);
  MESH.egg = fin(merge(uvSphere(4, 6, 20), icosphere(1), .1, .05, 0, .32));
  const leaf = M(); polyline(leaf, Array.from({ length: 30 }, (_, i) => { const a = TAU * i / 30; return [Math.cos(a), .42 * Math.sin(a) * (1 - .3 * Math.cos(a)), 0]; }), true);
  polyline(leaf, [[-1, 0, 0], [1, 0, 0]], false); for (let k = -2; k <= 2; k++) polyline(leaf, [[k * .3, 0, 0], [k * .3 + .2, .3 * (1 - Math.abs(k) * .25), 0]], false);
  MESH.leaf = fin(leaf);
  MESH.rock = fin(icosphere(1, (x, y, z) => .3 * noise3(31)(x, y, z)));
  MESH.crystal = fin(merge(M(), solid('octa'), 0, 0, 0, .6, 1.3, .6));
  MESH.gas = fin(uvSphere(4, 6, 20, (x, y, z) => .35 * noise3(41)(x, y, z)));
  MESH.sunlet = fin(spikes(icosphere(1), 14, 1, 1.8, 9));
  const pl = merge(M(), icosphere(3, (x, y, z) => .05 * noise3(51)(x, y, z)));
  merge(pl, ring(1.55, 60, 'y')); merge(pl, ring(1.75, 60, 'y')); merge(pl, ring(1.85, 60, 'y'));
  MESH.planet = fin(pl);
  MESH.star = fin(spikes(uvSphere(6, 10, 30, (x, y, z) => .04 * noise3(61)(x, y, z)), 40, 1.02, 1.6, 62));
  const gx = merge(M(), icosphere(1), 0, 0, 0, .22);
  for (let a0 = 0; a0 < 3; a0++) {
    const arm = [], base = a0 * TAU / 3;
    for (let i = 0; i < 50; i++) { const th = i / 49 * 4.2, r = .18 * Math.exp(.4 * th); arm.push([r * Math.cos(th + base), r * Math.sin(th + base), .14 * r * Math.sin(th * 1.1 + base)]); }   // arms warp out of the plane
    polyline(gx, arm, false);
    for (let i = 6; i < 50; i += 5) { const [x, y] = arm[i], s = .05; polyline(gx, [[x - s, y, 0], [x + s, y, 0]], false); polyline(gx, [[x, y - s, 0], [x, y + s, 0]], false); }
  }
  merge(gx, ring(1.15, 64, 'z'));
  MESH.galaxy = fin(gx);
  const bh = M(); for (let k = 0; k < 7; k++) merge(bh, ring(.45 + k * .16, 64, 'z'), 0, 0, .035 * k * k / 6);   // the disk flares into a shallow bowl
  merge(bh, ring(.5, 48, 'x')); merge(bh, ring(.5, 48, 'y'));
  MESH.blackhole = fin(bh);
})();

// rotation matrix Rx·Ry·Rz
export function mat(px, py, pz) {
  const cx = Math.cos(px), sx = Math.sin(px), cy = Math.cos(py), sy = Math.sin(py), cz = Math.cos(pz), sz = Math.sin(pz);
  return [cy * cz, -cy * sz, sy, sx * sy * cz + cx * sz, -sx * sy * sz + cx * cz, -sx * cy, -cx * sy * cz + sx * sz, cx * sy * sz + sx * cz, cx * cy];
}

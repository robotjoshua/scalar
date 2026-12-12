// SCALAR GPU renderer.
//
// The game draws with familiar canvas calls (moveTo / lineTo / arc / stroke / fill, radial
// gradients, dashes). VCtx records those calls and turns them into GPU geometry:
//   - every stroke becomes round-capped line quads, batched into one draw call
//   - every fill becomes triangles carrying their own gradient, also batched
//   - each stroke() gets its own depth value, so a path never paints over itself
//     (overlapping joints stay the same brightness, exactly like canvas)
// The frame is drawn into a 4x multisampled buffer, resolved, then a two-level shader bloom
// and the vignette / hit flashes are applied in one final pass.
//
// If WebGL2 is not available the game falls back to a plain 2D canvas with the old bloom.

const TAU = Math.PI * 2;

// ------------------------------------------------------------------ colour parsing
const colCache = new Map();
function parseColor(s, out) {
  let c = colCache.get(s);
  if (!c) {
    c = [0, 0, 0, 1];
    if (s.charCodeAt(0) === 35) { // '#'
      const h = s.slice(1);
      if (h.length === 3 || h.length === 4) { c[0] = parseInt(h[0] + h[0], 16); c[1] = parseInt(h[1] + h[1], 16); c[2] = parseInt(h[2] + h[2], 16); c[3] = h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1; }
      else { c[0] = parseInt(h.slice(0, 2), 16); c[1] = parseInt(h.slice(2, 4), 16); c[2] = parseInt(h.slice(4, 6), 16); c[3] = h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1; }
    } else {
      const i = s.indexOf('('), p = s.slice(i + 1, s.length - 1).split(',');
      c[0] = +p[0]; c[1] = +p[1]; c[2] = +p[2]; c[3] = p.length > 3 ? +p[3] : 1;
    }
    if (colCache.size > 6000) colCache.clear();
    colCache.set(s, c);
  }
  out[0] = c[0]; out[1] = c[1]; out[2] = c[2]; out[3] = c[3];
  return out;
}
// pack straight-alpha rgba into a little-endian u32 (r in the low byte)
const pack = (r, g, b, a) => ((a * 255 + .5 & 255) << 24 | (b & 255) << 16 | (g & 255) << 8 | (r & 255)) >>> 0;

class VGrad {
  constructor(x0, y0, r0, x1, y1, r1) { this.g = [x0, y0, r0, x1, y1, r1]; this.stops = []; }
  addColorStop(o, c) { this.stops.push([o, parseColor(c, [0, 0, 0, 0])]); this.stops.sort((a, b) => a[0] - b[0]); }
}

// ------------------------------------------------------------------ paths
// Points are stored in user space and transformed when stroked or filled.
class VPath {
  constructor(v) { this.v = v; this.p = new Float64Array(512); this.n = 0; this.subs = []; this.closed = []; this.ops = 0; this.circ = null; }
  reset() { this.n = 0; this.subs.length = 0; this.closed.length = 0; this.ops = 0; this.circ = null; return this; }
  _pt(x, y) {
    if (this.n + 2 > this.p.length) { const q = new Float64Array(this.p.length * 2); q.set(this.p); this.p = q; }
    this.p[this.n++] = x; this.p[this.n++] = y;
  }
  moveTo(x, y) { this.ops++; this.subs.push(this.n); this.closed.push(false); this._pt(x, y); }
  lineTo(x, y) { if (!this.subs.length) { this.moveTo(x, y); return; } this.ops++; this._pt(x, y); }
  closePath() { if (this.subs.length) this.closed[this.closed.length - 1] = true; }
  rect(x, y, w, h) { this.moveTo(x, y); this.lineTo(x + w, y); this.lineTo(x + w, y + h); this.lineTo(x, y + h); this.closePath(); }
  ellipse(x, y, rx, ry, rot, a0, a1, ccw) { this._arc(x, y, rx, ry, rot, a0, a1, ccw); }
  arc(x, y, r, a0, a1, ccw) {
    const first = this.ops === 0, full = this._arc(x, y, r, r, 0, a0, a1, ccw);
    if (first && full) { this.circ = [x, y, r]; this.ops = 1; }
  }
  _arc(x, y, rx, ry, rot, a0, a1, ccw) {
    let sw = a1 - a0;
    if (!ccw) { if (sw >= TAU) sw = TAU; else if (sw < 0) sw = (sw % TAU + TAU) % TAU; }
    else { sw = -(a0 - a1); if (sw <= -TAU) sw = -TAU; else if (sw > 0) sw = (sw % TAU + TAU) % TAU - TAU; }
    const full = Math.abs(sw) >= TAU - 1e-6;
    const rd = Math.max(rx, ry) * this.v._sc;   // device radius picks the tessellation
    const segs = Math.min(512, Math.max(4, Math.ceil(Math.abs(sw) * Math.max(6, Math.sqrt(Math.max(rd, 0)) * 1.25))));
    const cr = Math.cos(rot), sr = Math.sin(rot);
    for (let i = 0; i <= segs; i++) {
      const a = a0 + sw * i / segs, ex = Math.cos(a) * rx, ey = Math.sin(a) * ry;
      const px = x + ex * cr - ey * sr, py = y + ex * sr + ey * cr;
      if (i === 0) { if (!this.subs.length) this.moveTo(px, py); else this.lineTo(px, py); }
      else if (!(full && i === segs)) this.lineTo(px, py);
    }
    if (full) this.closePath();
    return full;
  }
}

// ------------------------------------------------------------------ ear clipping for polygon fills
const ecIdx = [];
function earclip(xs, ys, n, emit) {
  if (n < 3) return;
  if (n === 3) { emit(0, 1, 2); return; }
  let area = 0; for (let i = 0, j = n - 1; i < n; j = i++) area += xs[j] * ys[i] - xs[i] * ys[j];
  const s = area > 0 ? 1 : -1;
  ecIdx.length = 0; for (let i = 0; i < n; i++) ecIdx.push(i);
  let guard = 0;
  while (ecIdx.length > 3 && guard++ < n * n) {
    let clipped = false;
    const m = ecIdx.length;
    for (let k = 0; k < m; k++) {
      const ia = ecIdx[(k + m - 1) % m], ib = ecIdx[k], ic = ecIdx[(k + 1) % m];
      const ax = xs[ia], ay = ys[ia], bx = xs[ib], by = ys[ib], cx = xs[ic], cy = ys[ic];
      const cr = ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) * s;
      if (cr <= 0) continue;
      let inside = false;
      for (let q = 0; q < m && !inside; q++) {
        const ip = ecIdx[q]; if (ip === ia || ip === ib || ip === ic) continue;
        const px = xs[ip], py = ys[ip];
        const d1 = ((bx - ax) * (py - ay) - (by - ay) * (px - ax)) * s, d2 = ((cx - bx) * (py - by) - (cy - by) * (px - bx)) * s, d3 = ((ax - cx) * (py - cy) - (ay - cy) * (px - cx)) * s;
        if (d1 >= 0 && d2 >= 0 && d3 >= 0) inside = true;
      }
      if (inside) continue;
      emit(ia, ib, ic); ecIdx.splice(k, 1); clipped = true; break;
    }
    if (!clipped) break;   // degenerate: fan the rest
  }
  for (let k = 1; k < ecIdx.length - 1; k++) emit(ecIdx[0], ecIdx[k], ecIdx[k + 1]);
}

// ------------------------------------------------------------------ shaders
const HDR = '#version 300 es\nprecision highp float;\n';
const LINE_VS = HDR + `
layout(location=0) in vec3 a_pos; layout(location=1) in vec3 a_uvl; layout(location=2) in vec4 a_col;
uniform vec2 u_res; out vec3 v_uvl; out vec4 v_col;
void main(){ v_uvl = a_uvl; v_col = a_col; gl_Position = vec4(a_pos.x / u_res.x * 2. - 1., 1. - a_pos.y / u_res.y * 2., a_pos.z, 1.); }`;
const LINE_FS = HDR + `
in vec3 v_uvl; in vec4 v_col; uniform float u_gain; out vec4 o;
void main(){
  float u = v_uvl.x, v = v_uvl.y, L = v_uvl.z;
  if (u < 0.) { if (u * u + v * v > 1.) discard; } else if (u > L) { float w = u - L; if (w * w + v * v > 1.) discard; }
  o = vec4(v_col.rgb * v_col.a * u_gain, v_col.a);
}`;
const FILL_VS = HDR + `
layout(location=0) in vec2 a_pos; layout(location=1) in vec3 a_g0; layout(location=2) in vec3 a_g1; layout(location=3) in vec4 a_clip;
layout(location=4) in vec4 a_c0; layout(location=5) in vec4 a_c1; layout(location=6) in vec4 a_c2;
uniform vec2 u_res;
out vec2 v_p; flat out vec3 v_g0; flat out vec3 v_g1; flat out vec4 v_clip; flat out vec4 v_c0; flat out vec4 v_c1; flat out vec4 v_c2;
void main(){ v_p = a_pos; v_g0 = a_g0; v_g1 = a_g1; v_clip = a_clip; v_c0 = a_c0; v_c1 = a_c1; v_c2 = a_c2;
  gl_Position = vec4(a_pos.x / u_res.x * 2. - 1., 1. - a_pos.y / u_res.y * 2., 0., 1.); }`;
const FILL_FS = HDR + `
in vec2 v_p; flat in vec3 v_g0; flat in vec3 v_g1; flat in vec4 v_clip; flat in vec4 v_c0; flat in vec4 v_c1; flat in vec4 v_c2;
out vec4 o;
uniform float u_gain;
float dh(vec2 p) { vec3 q = fract(p.xyx * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec4 c;
  if (v_g1.z < 0.) c = v_c0;
  else {   // canvas two-point conical radial gradient
    vec2 cd = v_g1.xy - v_g0.xy, pd = v_p - v_g0.xy; float dr = v_g1.z - v_g0.z, r0 = v_g0.z;
    float a = dot(cd, cd) - dr * dr, b = dot(pd, cd) + r0 * dr, cc = dot(pd, pd) - r0 * r0, w;
    if (abs(a) < 1e-4) { if (abs(b) < 1e-6) discard; w = cc / (2. * b); if (r0 + w * dr < 0.) discard; }
    else {
      float D = b * b - a * cc; if (D < 0.) discard;
      float s = sqrt(D), w1 = (b + s) / a, w2 = (b - s) / a; w = max(w1, w2);
      if (r0 + w * dr < 0.) { w = min(w1, w2); if (r0 + w * dr < 0.) discard; }
    }
    float t = clamp(w, 0., 1.), t1 = v_clip.w;
    c = t <= t1 ? mix(v_c0, v_c1, t1 > 0. ? t / t1 : 1.) : mix(v_c1, v_c2, (t - t1) / max(1e-5, 1. - t1));
  }
  if (v_clip.z > 0.) c.a *= clamp(v_clip.z - length(v_p - v_clip.xy) + .5, 0., 1.);
  o = vec4(c.rgb * c.a * u_gain, c.a);
  if (v_g1.z >= 0.) o.rgb += (dh(gl_FragCoord.xy) - .5) / 255. * min(1., c.a * 60.);   // a gradient's steps dithered as it is written (2026-12-11, Bob: "can we smooth the gradient glow")
}`;
const QUAD_VS = HDR + `
out vec2 v_uv; void main(){ vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); v_uv = p; gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
const DOWN_FS = HDR + `
in vec2 v_uv; uniform sampler2D u_t; uniform vec2 u_px; out vec4 o;
void main(){ o = .25 * (texture(u_t, v_uv + u_px * vec2(-1., -1.)) + texture(u_t, v_uv + u_px * vec2(1., -1.)) + texture(u_t, v_uv + u_px * vec2(-1., 1.)) + texture(u_t, v_uv + u_px * vec2(1., 1.))); }`;
const BLUR_FS = HDR + `
in vec2 v_uv; uniform sampler2D u_t; uniform vec2 u_d; out vec4 o;
float dh(vec2 p) { vec3 q = fract(p.xyx * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){ o = texture(u_t, v_uv) * .2270270270
  + (texture(u_t, v_uv + u_d * 1.3846153846) + texture(u_t, v_uv - u_d * 1.3846153846)) * .3162162162
  + (texture(u_t, v_uv + u_d * 3.2307692308) + texture(u_t, v_uv - u_d * 3.2307692308)) * .0702702703;
  o.rgb += (dh(gl_FragCoord.xy + u_d * 977.) - .5) / 255.; }`;   // the bloom's 8-bit steps dithered too
// The final pass. Besides bloom, vignette and tints it carries the screen effects (2026-12-05, prototype; each can be
// switched off with ?fx=… / ?nofx, see FXQ): ripples and lenses bend where the frame is read from, a hit splits the
// colours, the zoom between scales blurs toward the centre, a trail of the glow lingers, a faint per-scale pattern sits
// under the world, highlights roll off softly instead of clipping, and a dither hides banding in the dark glows.
const COMP_FS = HDR + `
in vec2 v_uv; uniform sampler2D u_s, u_b1, u_b2, u_tr, u_bg; uniform vec3 u_k; uniform vec4 u_vig; uniform vec2 u_res; uniform vec4 u_t1, u_t2;
uniform vec4 u_fx;      // x: soft highlights (the world was drawn at 1/x, see GAIN) · y: dither · z: trail strength · w: background on
uniform vec4 u_fx2;     // x: colour split · y: zoom blur · zw: zoom centre (uv)
uniform vec4 u_w[4];    // ripples: centre (px), radius (px), push (px)
uniform vec4 u_l[4];    // lenses: centre (px), body radius (px), strength
uniform float u_time; out vec4 o;
vec3 S(vec2 uv) {
  vec3 c = texture(u_s, uv).rgb;
  if (u_k.z > 0.) {
    vec3 b1 = texture(u_b1, uv).rgb;
    c += b1 * u_k.x + texture(u_b2, uv).rgb * u_k.y;
    if (u_fx.z > 0.) c += max(texture(u_tr, uv).rgb - b1, 0.) * u_fx.z;
  }
  return c;
}
// Headroom (2026-12-05): with soft highlights on, the world is drawn at half brightness into the usual 8-bit buffers
// (GAIN), so overlapping glows can add up to 2 before they clip, and this pass doubles it back. Half-float buffers did
// the same with no limit but cost ~3× the frame on SwiftShader and double the biggest buffer (iOS kills Safari's GPU
// process over memory). The darkest steps are now 2/255 apart; the dither covers that.
// a shoulder from .7 up: the brightest channel rolls off toward 1 and the others keep their share of it, so a hot core
// stays its colour; very hot ones lean a little to white, as light does
vec3 tone(vec3 c) {
  float m = max(max(c.r, c.g), c.b);
  if (m <= .7) return c;
  float t = .7 + .3 * (1. - exp(-(m - .7) / .3));
  return mix(c * (t / m), vec3(t), clamp((m - 1.) * .12, 0., .35));
}
float hash(vec2 p) { vec3 q = fract(p.xyx * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
void main(){
  vec2 p = v_uv * u_res, off = vec2(0.); float front = 0.;
  for (int i = 0; i < 4; i++) {
    vec4 w = u_w[i]; if (w.w == 0.) continue;
    vec2 d = p - w.xy; float l = length(d) + 1e-3, x = (l - w.z) / max(10., w.z * .18);
    off -= d / l * w.w * x * exp(-x * x) * 1.6;
    front += exp(-x * x * 2.) * w.w;   // a faint light at the wave's front, so it reads over black too
  }
  for (int i = 0; i < 4; i++) {
    vec4 L = u_l[i]; if (L.w == 0.) continue;
    vec2 d = p - L.xy; float l = length(d) + 1e-3, R = L.z;
    off += d / l * L.w * R * R / l * smoothstep(R * .9, R * 1.5, l) * (1. - smoothstep(R * 2.5, R * 5., l));
  }
  vec2 uv = v_uv + off / u_res;
  vec3 c;
  if (u_fx2.x > 0.) { vec2 sv = (uv - .5) * u_fx2.x * .014; c = vec3(S(uv + sv).r, S(uv).g, S(uv - sv).b); }
  else c = S(uv);
  if (u_fx2.y > 0.) {
    vec2 zc = u_fx2.zw; vec3 a = c;
    for (int i = 1; i < 8; i++) a += S(zc + (uv - zc) * (1. - u_fx2.y * float(i) / 7.));
    c = a / 8.;
  }
  if (u_fx.w > 0.) c += texture(u_bg, uv).rgb / u_fx.x;
  c += vec3(.85, .92, 1.) * front * (.0025 / max(1., u_res.y / 400.)) / u_fx.x;
  c *= u_fx.x;
  c = u_fx.x > 1. ? tone(c) : min(c, 1.);
  if (u_vig.w > 0.) { float d = length(v_uv * u_res - u_res * .5); c *= 1. - u_vig.z * clamp((d - u_vig.x) / (u_vig.y - u_vig.x), 0., 1.); }
  c = mix(c, u_t1.rgb, u_t1.a); c = mix(c, u_t2.rgb, u_t2.a);
  if (u_fx.y > 0.) { float m = max(max(c.r, c.g), c.b); c += (hash(p + fract(u_time * 7.13) * 619.) + hash(p.yx + fract(u_time * 3.71) * 433.) - 1.) * (2. / 255.) * smoothstep(0., 6. / 255., m); }   // triangular, ±2 steps (the darkest steps are 2/255 apart under GAIN); black stays clean
  o = vec4(c, 1.);
}`;
// the trail: this frame's glow, or last frame's (moved with the camera, so only things that moved leave one) faded
const TRAIL_FS = HDR + `
in vec2 v_uv; uniform sampler2D u_t, u_p; uniform vec3 u_m; uniform float u_dec; out vec4 o;
void main(){
  vec3 c = texture(u_t, v_uv).rgb; vec2 q = v_uv * u_m.x + u_m.yz;
  vec3 old = (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) ? vec3(0.) : texture(u_p, q).rgb * u_dec;
  o = vec4(max(c, old), 1.);
}`;
// the faint pattern under each scale, drawn at half size; world-anchored at half depth
const BG_FS = HDR + `
in vec2 v_uv; uniform vec2 u_wh, u_sh; uniform vec4 u_cam, u_col; out vec4 o;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p) { float a = .5, s = 0.; for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.03 + vec2(1.7, 9.2); a *= .5; } return s; }
float ridge(float n, float k) { return pow(1. - abs(n * 2. - 1.), k); }
void main(){
  vec2 s = vec2(v_uv.x, 1. - v_uv.y) * u_wh;
  vec2 q = (s - u_wh * .5 - u_sh) / u_cam.z * .5 + u_cam.xy * .25;
  float t = u_cam.w, v = 0.; int k = int(u_col.w + .5);
  if (k == 0) {          // foam: churning filaments
    vec2 r = q / 150.; float n = fbm(r + vec2(t * .12, -t * .08) + 1.3 * fbm(r * 1.6 - t * .15));
    v = ridge(n, 10.) + .15 * n;
  } else if (k == 1) {   // orbitals: interference fringes from three drifting centres
    float a = 0.;
    for (int i = 0; i < 3; i++) { float f = float(i); vec2 c = vec2(sin(t * .09 + f * 2.1), cos(t * .11 + f * 1.3)) * 380.; a += sin(length(q - c) / 9. - t * 1.1 + f); }
    v = pow(.5 + .5 * sin(a * 1.4), 8.) * 1.2;
  } else if (k == 2) {   // cells: wobbling membranes
    vec2 g = q / 130., i = floor(g), f = fract(g); float d1 = 8., d2 = 8.;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 b = vec2(x, y), h = vec2(h21(i + b), h21(i + b + 17.)), pt = b + .5 + .38 * sin(t * .35 + 6.2831 * h) - f;
      float d = dot(pt, pt); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    v = (1. - smoothstep(0., .05, sqrt(d2) - sqrt(d1))) * .6 + .06 * (1. - sqrt(d1));
  } else if (k == 3) {   // caustics: light through water
    vec2 r = q / 80.;
    for (int i = 0; i < 3; i++) { float f = float(i), a = f * 2.094; r += .55 * vec2(sin(r.y * .9 + t * .5 + f), cos(r.x * .8 - t * .4 + f * 2.)); v += pow(1. - abs(sin(dot(r, vec2(cos(a), sin(a))))), 12.); }
    v *= .55;
  } else if (k == 4) {   // lattice: a hex grid with a slow wave of light across it
    vec2 r = q / 60., hs = vec2(1., 1.7320508), a = mod(r, hs) - hs * .5, b = mod(r - hs * .5, hs) - hs * .5, g = dot(a, a) < dot(b, b) ? a : b, ag = abs(g);
    float e = .5 - max(dot(ag, vec2(.5, .8660254)), ag.x);
    v = (1. - smoothstep(0., .05, e)) * (.25 + .75 * pow(.5 + .5 * sin(length(r) * .3 - t * 1.4), 4.));
  } else if (k == 5) {   // flow: a swirl round the arena's middle
    float rr = length(q), a = t * .08 + 500. / (rr + 220.);
    vec2 w = mat2(cos(a), -sin(a), sin(a), cos(a)) * q;
    v = ridge(fbm(w / 130. + vec2(0., t * .05)), 9.);
  } else {               // stars: twinkling points over a faint nebula
    vec2 g = q / 34., i = floor(g), f = fract(g); float h = h21(i); vec2 c = vec2(h21(i + 3.1), h21(i + 7.7)) * .7 + .15;
    v = step(.84, h) * smoothstep(.07, .0, length(f - c)) * (.55 + .45 * sin(t * 1.7 + h * 40.)) * 3. + pow(fbm(q / 360. + t * .01), 3.) * .7;
  }
  o = vec4(u_col.rgb * v, 1.);
}`;

// Which effects are on: all by default; ?nofx turns them off (the look before them), ?fx=tone,ripple picks some.
// tone (soft highlights with 2× headroom), ripple, split, zoom, lens, grain (dither), trail, bg.
const FX_ALL = ['tone', 'ripple', 'split', 'zoom', 'lens', 'grain', 'trail', 'bg'];
const FXQ = (() => {
  const s = typeof location === 'undefined' ? '' : location.search;
  if (/[?&]nofx\b/.test(s)) return new Set();
  const m = s.match(/[?&]fx=([\w,]+)/);
  return new Set(m ? m[1].split(',') : FX_ALL);
})();
const TRAIL_TAU = .09;
const GLOW_K = .7;       // the bloom's strength while GAIN is on (2026-12-05, Bob: "lets turn down that glow a bit")
const GAIN = .5;         // the world's brightness in the buffers when soft highlights are on (headroom, see COMP_FS)   // seconds for the trail to fall to 37%

function compile(gl, vs, fs) {
  const p = gl.createProgram(); if (!p) throw new Error(gl.isContextLost() ? 'context lost at start' : 'createProgram failed');
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); if (!s) throw new Error(gl.isContextLost() ? 'context lost at start' : 'createShader failed'); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
  return { p, u };
}

// ------------------------------------------------------------------ the GPU canvas
const LINE_STRIDE = 7;            // x y z u v L rgba   (28 bytes)
const FILL_STRIDE = 15;           // x y g0(3) g1(3) clip(3) t1 c0 c1 c2   (60 bytes)
const MAX_QUADS = 16384, MAX_FILL = 49152;
const LIGHTER = 1, OVER = 0;
const tmpC = [0, 0, 0, 0];

class VCtx {
  constructor(gl) {
    this.gl = gl;
    this.lb = new ArrayBuffer(MAX_QUADS * 4 * LINE_STRIDE * 4); this.lf = new Float32Array(this.lb); this.lu = new Uint32Array(this.lb); this.ln = 0;
    this.fb = new ArrayBuffer(MAX_FILL * FILL_STRIDE * 4); this.ff = new Float32Array(this.fb); this.fu = new Uint32Array(this.fb); this.fn = 0;
    this.pool = []; this.poolN = 0;
    this.path = new VPath(this);
    this.xs = new Float64Array(1024); this.ys = new Float64Array(1024);
    this._reset();
  }
  _reset() {
    this.a = 1; this.b = 0; this.c = 0; this.d = 1; this.e = 0; this.f = 0; this._sc = 1;
    this.globalAlpha = 1; this.globalCompositeOperation = 'source-over';
    this.fillStyle = '#000'; this.strokeStyle = '#000'; this.lineWidth = 1; this.lineCap = 'butt'; this.lineJoin = 'miter';
    this._dash = null; this.lineDashOffset = 0; this.stack = [];
    this.font = ''; this.textAlign = 'start'; this.textBaseline = 'alphabetic'; this.imageSmoothingEnabled = true;
    this.id = 0; this.blend = -1; this.last = 0; this.poolN = 0;
  }
  // state
  save() { this.stack.push([this.a, this.b, this.c, this.d, this.e, this.f, this.globalAlpha, this.globalCompositeOperation, this.fillStyle, this.strokeStyle, this.lineWidth, this.lineCap, this.lineJoin, this._dash, this.lineDashOffset]); }
  restore() {
    const s = this.stack.pop(); if (!s) return;
    [this.a, this.b, this.c, this.d, this.e, this.f, this.globalAlpha, this.globalCompositeOperation, this.fillStyle, this.strokeStyle, this.lineWidth, this.lineCap, this.lineJoin, this._dash, this.lineDashOffset] = s;
    this._scale();
  }
  _scale() { this._sc = Math.sqrt(Math.abs(this.a * this.d - this.b * this.c)); }
  setTransform(a, b, c, d, e, f) { this.a = a; this.b = b; this.c = c; this.d = d; this.e = e; this.f = f; this._scale(); }
  resetTransform() { this.setTransform(1, 0, 0, 1, 0, 0); }
  transform(a, b, c, d, e, f) {
    const A = this.a, B = this.b, C = this.c, D = this.d;
    this.a = A * a + C * b; this.b = B * a + D * b; this.c = A * c + C * d; this.d = B * c + D * d;
    this.e += A * e + C * f; this.f += B * e + D * f; this._scale();
  }
  translate(x, y) { this.e += this.a * x + this.c * y; this.f += this.b * x + this.d * y; }
  scale(x, y) { this.a *= x; this.b *= x; this.c *= y; this.d *= y; this._scale(); }
  rotate(r) { const c = Math.cos(r), s = Math.sin(r); this.transform(c, s, -s, c, 0, 0); }
  setLineDash(d) { this._dash = d && d.length ? (d.length % 2 ? d.concat(d) : d.slice()) : null; }
  getLineDash() { return this._dash ? this._dash.slice() : []; }
  createRadialGradient(x0, y0, r0, x1, y1, r1) { return new VGrad(x0, y0, r0, x1, y1, r1); }
  createLinearGradient() { return new VGrad(0, 0, 0, 0, 0, 1); }   // not used on the GPU surface
  // text belongs on the overlay; these keep stray calls harmless
  fillText() {} strokeText() {} measureText(t) { return { width: String(t).length * 7 }; }
  drawImage() {} clearRect() {}
  newPath() { let p = this.pool[this.poolN]; if (!p) p = this.pool[this.poolN] = new VPath(this); this.poolN++; return p.reset(); }
  // current path
  beginPath() { this.path.reset(); }
  moveTo(x, y) { this.path.moveTo(x, y); }
  lineTo(x, y) { this.path.lineTo(x, y); }
  closePath() { this.path.closePath(); }
  arc(x, y, r, a0, a1, ccw) { this.path.arc(x, y, r, a0, a1, ccw); }
  ellipse(x, y, rx, ry, rot, a0, a1, ccw) { this.path.ellipse(x, y, rx, ry, rot, a0, a1, ccw); }
  rect(x, y, w, h) { this.path.rect(x, y, w, h); }
  quadraticCurveTo(cx, cy, x, y) {
    const P = this.path; if (!P.n) { P.moveTo(cx, cy); }
    const x0 = P.p[P.n - 2], y0 = P.p[P.n - 1];
    for (let i = 1; i <= 12; i++) { const t = i / 12, u = 1 - t; P.lineTo(u * u * x0 + 2 * u * t * cx + t * t * x, u * u * y0 + 2 * u * t * cy + t * t * y); }
  }
  // ---------------------------------------------------------- drawing
  _blendFor() {
    const m = this.globalCompositeOperation === 'lighter' ? LIGHTER : OVER;
    if (m !== this.blend) { this.flush(); this.blend = m; }
  }
  stroke(path) {
    const P = path || this.path; if (!P.n) return;
    this._blendFor();
    if (this.blend === OVER && this.last === 2) this._flushFill();
    this.last = 1;
    parseColor(typeof this.strokeStyle === 'string' ? this.strokeStyle : '#fff', tmpC);
    let al = tmpC[3] * this.globalAlpha;
    let wd = this.lineWidth * this._sc;
    if (wd < 1) { al *= Math.max(wd, 0); wd = 1; }
    if (al <= .002) return;
    const col = pack(tmpC[0], tmpC[1], tmpC[2], Math.min(1, al)), h = wd / 2;
    const z = -1 + (++this.id) * 4.76837158203125e-7;   // 2 / 2^22
    const { a, b, c, d, e, f } = this, pts = P.p, subs = P.subs;
    const dash = this._dash;
    for (let s = 0; s < subs.length; s++) {
      const i0 = subs[s], i1 = s + 1 < subs.length ? subs[s + 1] : P.n, cnt = (i1 - i0) >> 1;
      if (cnt < 1) continue;
      let px = a * pts[i0] + c * pts[i0 + 1] + e, py = b * pts[i0] + d * pts[i0 + 1] + f;
      const fx = px, fy = py;
      if (cnt === 1) { this._seg(px, py, px, py, h, z, col); continue; }
      let dashI = 0, dashLeft = 0, on = true;
      if (dash) {   // phase restarts at every subpath, like canvas
        let tot = 0; for (const q of dash) tot += q * this._sc;
        let off = ((this.lineDashOffset * this._sc) % tot + tot) % tot;
        dashI = 0; while (off >= dash[dashI] * this._sc) { off -= dash[dashI] * this._sc; dashI = (dashI + 1) % dash.length; }
        dashLeft = dash[dashI] * this._sc - off; on = dashI % 2 === 0;
      }
      const n = cnt + (P.closed[s] ? 1 : 0);
      for (let k = 1; k < n; k++) {
        const j = k < cnt ? i0 + k * 2 : i0;
        const qx = k < cnt ? a * pts[j] + c * pts[j + 1] + e : fx, qy = k < cnt ? b * pts[j] + d * pts[j + 1] + f : fy;
        if (!dash) this._seg(px, py, qx, qy, h, z, col);
        else {
          let L = Math.hypot(qx - px, qy - py), t0 = 0;
          while (L > 1e-9) {
            const step = Math.min(dashLeft, L), t1 = t0 + step;
            if (on) { const sl = Math.hypot(qx - px, qy - py); this._seg(px + (qx - px) * (t0 / sl), py + (qy - py) * (t0 / sl), px + (qx - px) * (t1 / sl), py + (qy - py) * (t1 / sl), h, z, col); }
            dashLeft -= step; L -= step; t0 = t1;
            if (dashLeft <= 1e-9) { dashI = (dashI + 1) % dash.length; dashLeft = dash[dashI] * this._sc; on = !on; }
          }
        }
        px = qx; py = qy;
      }
    }
  }
  _seg(x0, y0, x1, y1, h, z, col) {
    if (this.ln >= MAX_QUADS) this._flushLine();
    let dx = x1 - x0, dy = y1 - y0; const len = Math.hypot(dx, dy);
    if (len > 1e-6) { dx /= len; dy /= len; } else { dx = 1; dy = 0; }
    const nx = -dy * h, ny = dx * h, ex = dx * h, ey = dy * h, Lh = len / h;
    const F = this.lf, U = this.lu; let o = this.ln * 4 * LINE_STRIDE;
    F[o] = x0 - ex + nx; F[o + 1] = y0 - ey + ny; F[o + 2] = z; F[o + 3] = -1; F[o + 4] = 1; F[o + 5] = Lh; U[o + 6] = col; o += 7;
    F[o] = x0 - ex - nx; F[o + 1] = y0 - ey - ny; F[o + 2] = z; F[o + 3] = -1; F[o + 4] = -1; F[o + 5] = Lh; U[o + 6] = col; o += 7;
    F[o] = x1 + ex - nx; F[o + 1] = y1 + ey - ny; F[o + 2] = z; F[o + 3] = Lh + 1; F[o + 4] = -1; F[o + 5] = Lh; U[o + 6] = col; o += 7;
    F[o] = x1 + ex + nx; F[o + 1] = y1 + ey + ny; F[o + 2] = z; F[o + 3] = Lh + 1; F[o + 4] = 1; F[o + 5] = Lh; U[o + 6] = col;
    this.ln++;
  }
  // paint for fills: solid colour or a radial gradient mapped into device space
  _paint() {
    const st = this.fillStyle, ga = this.globalAlpha, P = this._pt || (this._pt = { g: new Float32Array(7), c: new Uint32Array(3) });
    if (typeof st === 'string') {
      parseColor(st, tmpC); const al = tmpC[3] * ga; if (al <= .002) return null;
      P.g[5] = -1; P.c[0] = pack(tmpC[0], tmpC[1], tmpC[2], Math.min(1, al)); P.c[1] = P.c[2] = P.c[0]; P.g[6] = 1;
      return P;
    }
    const g = st.g, s = st.stops; if (!s.length) return null;
    const { a, b, c, d, e, f } = this, sc = this._sc;
    P.g[0] = a * g[0] + c * g[1] + e; P.g[1] = b * g[0] + d * g[1] + f; P.g[2] = g[2] * sc;
    P.g[3] = a * g[3] + c * g[4] + e; P.g[4] = b * g[3] + d * g[4] + f; P.g[5] = Math.max(0, g[5] * sc);
    // collapse to three stops: first, middle, last (the game never uses more)
    const s0 = s[0], s2 = s[s.length - 1], s1 = s.length > 2 ? s[s.length >> 1] : s2;
    let maxA = 0;
    for (let i = 0; i < 3; i++) { const q = [s0, s1, s2][i][1]; const al = q[3] * ga; maxA = Math.max(maxA, al); P.c[i] = pack(q[0], q[1], q[2], Math.min(1, al)); }
    if (maxA <= .002) return null;
    // stop offsets must start at 0 and end at 1 for the shader; remap when they don't
    const o0 = s0[0], o2 = s2[0], span = o2 - o0;
    if (span > 1e-6 && (o0 > 0 || o2 < 1)) { const r0 = P.g[2], r1 = P.g[5]; P.g[2] = r0 + (r1 - r0) * o0; P.g[5] = r0 + (r1 - r0) * o2;
      P.g[0] += (P.g[3] - P.g[0]) * o0; P.g[1] += (P.g[4] - P.g[1]) * o0; }
    P.g[6] = s.length > 2 ? (span > 1e-6 ? (s1[0] - o0) / span : .5) : 1;
    return P;
  }
  _fv(x, y, P, cx, cy, cr) {
    const F = this.ff, U = this.fu, o = this.fn * FILL_STRIDE, g = P.g;
    F[o] = x; F[o + 1] = y; F[o + 2] = g[0]; F[o + 3] = g[1]; F[o + 4] = g[2]; F[o + 5] = g[3]; F[o + 6] = g[4]; F[o + 7] = g[5];
    F[o + 8] = cx; F[o + 9] = cy; F[o + 10] = cr; F[o + 11] = g[6]; U[o + 12] = P.c[0]; U[o + 13] = P.c[1]; U[o + 14] = P.c[2];
    this.fn++;
  }
  _fillPrep(nv) {
    this._blendFor();
    if (this.blend === OVER && this.last === 1) this._flushLine();
    this.last = 2;
    if (this.fn + nv > MAX_FILL) this._flushFill();
  }
  fill(path) {
    const P = path || this.path; if (!P.n) return;
    const paint = this._paint(); if (!paint) return;
    const { a, b, c, d, e, f } = this;
    if (P.circ && P.ops === 1) {   // a full circle: one quad, clipped exactly in the shader
      const [x, y, r] = P.circ, cx = a * x + c * y + e, cy = b * x + d * y + f, cr = r * this._sc, q = cr + 1.5;
      if (cr <= .05) return;
      this._fillPrep(6);
      this._fv(cx - q, cy - q, paint, cx, cy, cr); this._fv(cx + q, cy - q, paint, cx, cy, cr); this._fv(cx + q, cy + q, paint, cx, cy, cr);
      this._fv(cx - q, cy - q, paint, cx, cy, cr); this._fv(cx + q, cy + q, paint, cx, cy, cr); this._fv(cx - q, cy + q, paint, cx, cy, cr);
      return;
    }
    const pts = P.p, subs = P.subs;
    for (let s = 0; s < subs.length; s++) {
      const i0 = subs[s], i1 = s + 1 < subs.length ? subs[s + 1] : P.n;
      let n = 0;
      if ((i1 - i0) >> 1 > this.xs.length) { this.xs = new Float64Array((i1 - i0)); this.ys = new Float64Array((i1 - i0)); }
      const xs = this.xs, ys = this.ys;
      for (let j = i0; j < i1; j += 2) {
        const x = a * pts[j] + c * pts[j + 1] + e, y = b * pts[j] + d * pts[j + 1] + f;
        if (n && Math.abs(x - xs[n - 1]) < 1e-3 && Math.abs(y - ys[n - 1]) < 1e-3) continue;
        xs[n] = x; ys[n] = y; n++;
      }
      while (n > 1 && Math.abs(xs[n - 1] - xs[0]) < 1e-3 && Math.abs(ys[n - 1] - ys[0]) < 1e-3) n--;
      if (n < 3) continue;
      this._fillPrep((n - 2) * 3);
      earclip(xs, ys, n, (i, j, k) => { this._fv(xs[i], ys[i], paint, 0, 0, -1); this._fv(xs[j], ys[j], paint, 0, 0, -1); this._fv(xs[k], ys[k], paint, 0, 0, -1); });
    }
  }
  fillRect(x, y, w, h) {
    const paint = this._paint(); if (!paint) return;
    const { a, b, c, d, e, f } = this;
    const X = (u, v) => a * u + c * v + e, Y = (u, v) => b * u + d * v + f;
    this._fillPrep(6);
    const x0 = X(x, y), y0 = Y(x, y), x1 = X(x + w, y), y1 = Y(x + w, y), x2 = X(x + w, y + h), y2 = Y(x + w, y + h), x3 = X(x, y + h), y3 = Y(x, y + h);
    this._fv(x0, y0, paint, 0, 0, -1); this._fv(x1, y1, paint, 0, 0, -1); this._fv(x2, y2, paint, 0, 0, -1);
    this._fv(x0, y0, paint, 0, 0, -1); this._fv(x2, y2, paint, 0, 0, -1); this._fv(x3, y3, paint, 0, 0, -1);
  }
  strokeRect(x, y, w, h) { const p = this.newPath(); p.rect(x, y, w, h); this.stroke(p); }
  // ---------------------------------------------------------- batches
  flush() { this._flushLine(); this._flushFill(); }
  _flushLine() { if (this.ln) { this.onLines(this.lf, this.ln, this.blend); this.ln = 0; } }
  _flushFill() { if (this.fn) { this.onFills(this.ff, this.fn, this.blend); this.fn = 0; } }
}

// ------------------------------------------------------------------ the renderer
function webgl(gl, cv) {

  let W = 1, H = 1, PW = 1, PH = 1, dpr = 1, lost = false, R = null;
  let trailOK = false, tCur = 0, clock = 0;   // the glow's trail (see end)
  const V = new VCtx(gl);

  function init() {
    const S = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) || 0);
    const line = compile(gl, LINE_VS, LINE_FS), fill = compile(gl, FILL_VS, FILL_FS);
    const down = compile(gl, QUAD_VS, DOWN_FS), blur = compile(gl, QUAD_VS, BLUR_FS), comp = compile(gl, QUAD_VS, COMP_FS);
    const trail = compile(gl, QUAD_VS, TRAIL_FS), bgp = compile(gl, QUAD_VS, BG_FS);
    const gain = FXQ.has('tone') ? GAIN : 1;
    // line buffers: a static index buffer of quads
    const lvao = gl.createVertexArray(); gl.bindVertexArray(lvao);
    const lvbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, lvbo); gl.bufferData(gl.ARRAY_BUFFER, V.lb.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 28, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 28, 24);
    const idx = new Uint16Array(MAX_QUADS * 6);
    for (let i = 0; i < MAX_QUADS; i++) { const v = i * 4, o = i * 6; idx[o] = v; idx[o + 1] = v + 1; idx[o + 2] = v + 2; idx[o + 3] = v; idx[o + 4] = v + 2; idx[o + 5] = v + 3; }
    const ibo = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    // fill buffers
    const fvao = gl.createVertexArray(); gl.bindVertexArray(fvao);
    const fvbo = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, fvbo); gl.bufferData(gl.ARRAY_BUFFER, V.fb.byteLength, gl.DYNAMIC_DRAW);
    const fl = [[0, 2, 0], [1, 3, 8], [2, 3, 20], [3, 4, 32]];
    for (const [loc, n, off] of fl) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 60, off); }
    for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(4 + i); gl.vertexAttribPointer(4 + i, 4, gl.UNSIGNED_BYTE, true, 60, 48 + i * 4); }
    gl.bindVertexArray(null);
    const evao = gl.createVertexArray();
    R = { S, line, fill, down, blur, comp, trail, bgp, lvao, lvbo, fvao, fvbo, evao, fbo: null, gain };
    lost = false;
    if (PW > 1) alloc();
  }
  function tex(w, h) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return { t, f, w, h };
  }
  const TEXS = ['scene', 'a1', 'b1', 'a2', 'b2', 'tA', 'tB', 'bg'];
  function alloc() {
    const old = R.fbo;
    if (old) { for (const k of TEXS) if (old[k]) { gl.deleteTexture(old[k].t); gl.deleteFramebuffer(old[k].f); } gl.deleteRenderbuffer(old.rc); gl.deleteRenderbuffer(old.rd); gl.deleteFramebuffer(old.ms); }
    R.fbo = null; trailOK = false;
    const ms = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
    const rc = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rc);
    if (R.S > 1) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, R.S, gl.RGBA8, PW, PH); else gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, PW, PH);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rc);
    const rd = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rd);
    if (R.S > 1) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, R.S, gl.DEPTH_COMPONENT24, PW, PH); else gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, PW, PH);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rd);
    const w1 = Math.max(2, PW >> 2), h1 = Math.max(2, PH >> 2), w2 = Math.max(2, PW >> 4), h2 = Math.max(2, PH >> 4);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) { gl.deleteRenderbuffer(rc); gl.deleteRenderbuffer(rd); gl.deleteFramebuffer(ms); throw new Error('multisample buffer incomplete'); }
    R.fbo = { ms, rc, rd, scene: tex(PW, PH), a1: tex(w1, h1), b1: tex(w1, h1), a2: tex(w2, h2), b2: tex(w2, h2), tA: tex(w1, h1), tB: tex(w1, h1), bg: tex(Math.max(2, PW >> 1), Math.max(2, PH >> 1)) };
    gl.bindFramebuffer(gl.FRAMEBUFFER, R.fbo.scene.f);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('scene buffer incomplete');
  }

  V.onLines = (F, n, blend) => {
    gl.useProgram(R.line.p); gl.uniform2f(R.line.u.u_res, PW, PH); gl.uniform1f(R.line.u.u_gain, R.gain);
    gl.bindVertexArray(R.lvao); gl.bindBuffer(gl.ARRAY_BUFFER, R.lvbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, F, 0, n * 4 * LINE_STRIDE);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.GREATER); gl.depthMask(true);
    blendMode(blend);
    gl.drawElements(gl.TRIANGLES, n * 6, gl.UNSIGNED_SHORT, 0);
  };
  V.onFills = (F, n, blend) => {
    gl.useProgram(R.fill.p); gl.uniform2f(R.fill.u.u_res, PW, PH); gl.uniform1f(R.fill.u.u_gain, R.gain);
    gl.bindVertexArray(R.fvao); gl.bindBuffer(gl.ARRAY_BUFFER, R.fvbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, F, 0, n * FILL_STRIDE);
    gl.disable(gl.DEPTH_TEST);
    blendMode(blend);
    gl.drawArrays(gl.TRIANGLES, 0, n);
  };
  function blendMode(m) { gl.enable(gl.BLEND); if (m === LIGHTER) gl.blendFunc(gl.ONE, gl.ONE); else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); }

  let self = null;
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); lost = true; self && self.onLost && self.onLost(); });
  cv.addEventListener('webglcontextrestored', () => { try { init(); self && self.onRestored && self.onRestored(); } catch (e) { console.error(e); } });
  init();

  function pass(prog, src, dst, uni) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst ? dst.f : null);
    gl.viewport(0, 0, dst ? dst.w : PW, dst ? dst.h : PH);
    gl.useProgram(prog.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, src.t); gl.uniform1i(prog.u.u_t, 0);
    uni && uni(prog.u);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  let frames = 0;
  const W4 = new Float32Array(16), L4 = new Float32Array(16);
  // ripples / lenses from the game, in CSS px (y down) → this buffer's px (y up)
  function pack(dst, list, k3) {
    dst.fill(0);
    if (list) for (let i = 0; i < Math.min(4, list.length); i++) { const a = list[i]; dst[i * 4] = a[0] * dpr; dst[i * 4 + 1] = PH - a[1] * dpr; dst[i * 4 + 2] = a[2] * dpr; dst[i * 4 + 3] = a[3] * (k3 ? dpr : 1); }
    return dst;
  }
  return self = {
    gain: () => R ? R.gain : 1, fxOn: k => FXQ.has(k),
    // test hook: switch effects at run time
    setFx(list) {
      FXQ.clear(); for (const k of list === 'all' ? FX_ALL : list || []) FXQ.add(k);
      if (R) R.gain = FXQ.has('tone') ? GAIN : 1;
    },
    gl: true, V,
    // draw a white square and a white line through the whole pipeline, read them back
    selfTest() {
      this.begin(); V.fillStyle = '#fff'; V.fillRect(2, 2, 8, 8);
      V.strokeStyle = '#fff'; V.lineWidth = 4; V.beginPath(); V.moveTo(14, 6); V.lineTo(30, 6); V.stroke();
      this.end({ glow: true });
      const px = new Uint8Array(4), at = (x, y) => { gl.readPixels(x, PH - 1 - y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); return px[0] + px[1] + px[2]; };
      const fillOK = at(6, 6) > 600, lineOK = at(22, 6) > 600, bgOK = at(Math.min(PW - 1, 80), Math.min(PH - 1, 80)) < 200;
      if (!fillOK || !lineOK || !bgOK) throw new Error(`self-test ${fillOK ? '' : 'fill '}${lineOK ? '' : 'line '}${bgOK ? '' : 'bg'}`.trim());
    },
    // iOS fires resize (window + visualViewport) in bursts. Rebuilding ~70 MB of GPU buffers
    // for an unchanged size piles up memory in Safari's GPU process until iOS kills it.
    resize(w, h, d) {
      const pw = Math.max(1, Math.round(w * d)), ph = Math.max(1, Math.round(h * d));
      W = w; H = h; dpr = d;
      if (pw === PW && ph === PH && R && R.fbo) return;
      PW = pw; PH = ph;
      cv.width = PW; cv.height = PH;
      if (R && !lost) alloc();
    },
    begin() {
      V._reset();
      if (lost) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, R.fbo.ms); gl.viewport(0, 0, PW, PH);
      gl.disable(gl.SCISSOR_TEST); gl.disable(gl.CULL_FACE);
      gl.clearColor(0, 0, 0, 1); gl.clearDepth(0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    },
    // glow: bloom on/off · vig: vignette on/off · tints: up to two [r,g,b,a] washes on top
    end(o = {}) {
      if (lost) { V.ln = V.fn = 0; return; }
      V.flush();
      const F = R.fbo;
      gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, F.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, F.scene.f);
      gl.blitFramebuffer(0, 0, PW, PH, 0, 0, PW, PH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindVertexArray(R.evao);
      if (o.glow) {
        const dn = (s, d) => pass(R.down, s, d, u => gl.uniform2f(u.u_px, .5 / s.w * 2, .5 / s.h * 2));
        const bl = (s, d, x, y) => pass(R.blur, s, d, u => gl.uniform2f(u.u_d, x / s.w, y / s.h));
        // full → 1/2 → 1/4 in one 4-tap step each would need two passes; one pass with
        // offsets of ±1 texel reads a 4×4 block, which is exactly a 1/4 box.
        dn(F.scene, F.a1); bl(F.a1, F.b1, 1, 0); bl(F.b1, F.a1, 0, 1);
        dn(F.a1, F.a2); bl(F.a2, F.b2, 1, 0); bl(F.b2, F.a2, 0, 1);
      }
      const fx = o.fx || null, dt = fx ? Math.max(0, fx.dt || 0) : 0; clock += dt;
      // the glow's trail: ping-pong between tA and tB at the bloom's first size
      let trk = 0, trT = null;
      if (o.glow && fx && fx.trail && FXQ.has('trail')) {
        const m = fx.trail, src = tCur ? F.tB : F.tA, dst = tCur ? F.tA : F.tB, ok = trailOK && !m.reset;
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.f); gl.viewport(0, 0, dst.w, dst.h); gl.useProgram(R.trail.p);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, F.a1.t); gl.uniform1i(R.trail.u.u_t, 0);
        gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, src.t); gl.uniform1i(R.trail.u.u_p, 1);
        gl.uniform3f(R.trail.u.u_m, m.k, .5 - .5 * m.k + m.ox / W, .5 - .5 * m.k - m.oy / H);
        gl.uniform1f(R.trail.u.u_dec, ok ? Math.exp(-dt / TRAIL_TAU) : 0);
        gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE0);
        tCur ^= 1; trailOK = true; trk = fx.trailK || 1.3; trT = dst;
      } else trailOK = false;
      // the scale's pattern
      const bgOn = !!(fx && fx.bg && FXQ.has('bg') && fx.bg.a > 0);
      if (bgOn) {
        const b = fx.bg, p = R.bgp;
        gl.bindFramebuffer(gl.FRAMEBUFFER, F.bg.f); gl.viewport(0, 0, F.bg.w, F.bg.h); gl.useProgram(p.p);
        gl.uniform2f(p.u.u_wh, W, H); gl.uniform2f(p.u.u_sh, b.sx || 0, b.sy || 0);
        gl.uniform4f(p.u.u_cam, b.cx, b.cy, b.vs, b.t);
        gl.uniform4f(p.u.u_col, b.col[0] / 255 * b.a, b.col[1] / 255 * b.a, b.col[2] / 255 * b.a, b.kind);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, PW, PH);
      const c = R.comp; gl.useProgram(c.p);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, F.scene.t); gl.uniform1i(c.u.u_s, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, F.a1.t); gl.uniform1i(c.u.u_b1, 1);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, F.a2.t); gl.uniform1i(c.u.u_b2, 2);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, (trT || F.tA).t); gl.uniform1i(c.u.u_tr, 3);
      gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, F.bg.t); gl.uniform1i(c.u.u_bg, 4);
      gl.activeTexture(gl.TEXTURE0);
      const zc = fx && fx.zoomC ? fx.zoomC : [W / 2, H / 2];
      gl.uniform4f(c.u.u_fx, 1 / R.gain, FXQ.has('grain') ? 1 : 0, trk, bgOn ? 1 : 0);
      gl.uniform4f(c.u.u_fx2, fx && FXQ.has('split') ? fx.split || 0 : 0, fx && FXQ.has('zoom') ? fx.zoom || 0 : 0, zc[0] / W, 1 - zc[1] / H);
      gl.uniform4fv(c.u['u_w[0]'], pack(W4, fx && FXQ.has('ripple') ? fx.waves : null, true));
      gl.uniform4fv(c.u['u_l[0]'], pack(L4, fx && FXQ.has('lens') ? fx.lens : null, false));
      gl.uniform1f(c.u.u_time, clock + performance.now() * 1e-3);
      // with headroom the bright parts feed the bloom up to 2× (they used to clip at 1), so it is turned down to match
      const k = o.bloom || [.55, .45], gk = R.gain < 1 ? GLOW_K : 1;
      gl.uniform3f(c.u.u_k, k[0] * gk, k[1] * gk, o.glow ? 1 : 0);
      gl.uniform2f(c.u.u_res, PW, PH);
      gl.uniform4f(c.u.u_vig, Math.min(PW, PH) * .35, Math.max(PW, PH) * .75, .65, o.vig ? 1 : 0);
      const t = o.tints || [];
      const t1 = t[0] || [0, 0, 0, 0], t2 = t[1] || [0, 0, 0, 0];
      gl.uniform4f(c.u.u_t1, t1[0] / 255, t1[1] / 255, t1[2] / 255, t1[3]); gl.uniform4f(c.u.u_t2, t2[0] / 255, t2[1] / 255, t2[2] / 255, t2[3]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
      if (frames < 5) { frames++; const err = gl.getError(); if (err) throw new Error('GL error 0x' + err.toString(16)); }
    },
  };
}

// ------------------------------------------------------------------ public: GPU first, canvas 2D if anything goes wrong
const GL_OPTS = { antialias: false, alpha: false, depth: false, stencil: false, premultipliedAlpha: true, preserveDrawingBuffer: false };

export function createGfx(cv, ui) {
  const api = { gl: false, V: null, U: ui.getContext('2d'), canvas: cv, note: '', diag: '', resize, begin, end, ws: 1 };
  // world resolution scale for the canvas 2D fallback (the GPU path always draws at full resolution)
  api.setWorldScale = k => { api.ws = k; if (!api.gl && impl && impl.setScale) impl.setScale(k); };
  // crisp pixels (2026-12-11, Bob: "crisp pixels"): pixelMode keeps the canvas 2D path (the look is made there, and it
  // is what Bob's iPhone runs anyway); pixelLook turns the look on for frames in play (game.js render)
  api.px = false; api.look = false;
  api.pixelMode = on => { if (on === api.px) return; api.px = on; if (on && api.gl) use2D(''); else if (!on && !api.gl) retry(true); };
  // The UI in the pixel look (2026-12-11, Bob: "let's make the UI into our retro look too"): the overlay (HUD, menus, text,
  // sticks) is drawn at api.uk of its resolution and shown with hard pixel edges. Scanlines (Bob: "C1" of the CRT boards,
  // ../shots/draw/crt/) lie over both on a canvas of their own at full resolution (#scan, pointer-events none, so input
  // still reaches the overlay): a dark line every k screen pixels, k whole (Bob: "should be uniform": following the art
  // rows, 2.5 or 4.5 px tall at 1.25× or 2.25×, they alternated thick and thin); the bottom quarter of each period at
  // the given strength, the quarter above at a third of it from k 4 up.
  api.uk = 1;
  api.setUiScale = k => { if (k === api.uk) return; api.uk = k; ui.style.imageRendering = k < 1 ? 'pixelated' : ''; if (size) resize(...size); };
  const SC = document.createElement('canvas'); SC.id = 'scan'; SC.style.pointerEvents = 'none'; SC.style.display = 'none'; ui.after(SC);
  let scKey = '';
  api.scan = (k, a) => {
    if (!(a > 0) || !size) { if (SC.style.display !== 'none') SC.style.display = 'none'; return; }
    const [w, h, d] = size, PW = Math.max(1, Math.round(w * d)), PH = Math.max(1, Math.round(h * d)), key = PW + 'x' + PH + ':' + k + ':' + a;
    if (scKey !== key) {
      scKey = key; SC.width = PW; SC.height = PH; const g = SC.getContext('2d'), q = Math.max(1, Math.round(k / 4));
      for (let y = 0; y < PH; y += k) {
        g.fillStyle = `rgba(0,0,0,${a})`; g.fillRect(0, y + k - q, PW, q);
        if (k >= 4) { g.fillStyle = `rgba(0,0,0,${(a / 3).toFixed(3)})`; g.fillRect(0, y + k - 2 * q, PW, q); }
      }
    }
    if (SC.style.display !== '') SC.style.display = '';
  };
  api.pixelLook = on => { if (on === api.look) return; api.look = on; if (!api.gl && impl && impl.setPixel) impl.setPixel(on); };
  let impl = null, size = null, tested = false, tries = 0, why = '', losses = 0, gpu = '';
  const force2d = /[?&]canvas2d\b/.test(location.search);
  const msg = e => String(e && e.message || e).slice(0, 80) + (why ? ' · ' + why : '');
  // ?debug line: what the GPU is, what Safari said when it refused, how often it dropped us
  const diag = () => { api.diag = [gpu, why && 'browser: ' + why, losses && 'lost x' + losses, tries && 'retries ' + tries].filter(Boolean).join(' · '); };
  // the visible canvas can be swapped at any time: input lives on the overlay
  function show(c) { if (api.canvas !== c) { api.canvas.replaceWith(c); api.canvas = c; } }
  function use2D(reason) {
    const c = document.createElement('canvas'); c.id = 'c'; show(c);
    impl = canvasFallback(c); api.gl = false; api.V = impl.V; impl.setScale(api.ws); impl.setPixel(api.look);
    if (reason) { api.note = 'GPU off · ' + reason; console.warn(api.note); }
    if (size) impl.resize(...size);
  }
  // build the GPU renderer on a canvas; it only goes on screen once it has passed the self-test
  function tryGL(c) {
    // Safari explains a refusal only through this event (e.g. "WebGL is blocked for this site")
    if (!c.__why) { c.__why = true; c.addEventListener('webglcontextcreationerror', e => { why = String(e.statusMessage || 'creation error').slice(0, 90); diag(); }); }
    const gl = c.getContext('webgl2', GL_OPTS);
    if (!gl) throw new Error('no WebGL2');
    waitRestore(c);
    try { const d = gl.getExtension('WEBGL_debug_renderer_info'); gpu = (d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) + ' · samples ' + gl.getParameter(gl.MAX_SAMPLES); diag(); } catch (e) {}
    if (gl.isContextLost()) throw new Error('context lost at start');
    const g = webgl(gl, c); c.__built = true;
    if (size) { g.resize(...size); g.selfTest(); tested = true; }
    // phones drop the GPU context (backgrounding, memory): keep playing on canvas, come back when it returns
    g.onLost = () => { losses++; diag(); if (impl === g) { use2D('context lost'); setTimeout(() => { if (!api.gl) retry(true); }, 4000); } };
    g.onRestored = () => { if (api.gl || force2d || api.px) return; try { g.resize(...size); g.selfTest(); impl = g; api.gl = true; api.V = g.V; show(c); api.note = ''; } catch (e) { api.note = 'GPU off · ' + msg(e); } };
    impl = g; api.gl = true; api.V = g.V; show(c); api.note = '';
    return true;
  }
  function waitRestore(c) {
    if (c.__waiting) return; c.__waiting = true;
    c.addEventListener('webglcontextlost', e => e.preventDefault());
    c.addEventListener('webglcontextrestored', () => { if (!api.gl && !force2d && !api.px && !c.__built) { try { tryGL(c); } catch (e) { api.note = 'GPU off · ' + msg(e); } } });
  }
  // A context that arrives lost (Safari's GPU process restarting, or the app launched while
  // iOS was still bringing it up) often works a moment later on a fresh canvas. Retry on a
  // short timer, then again on each tap and whenever the app comes back to the foreground.
  // Capped, because every failed attempt holds a context slot until it is garbage collected.
  const MAX_TRIES = 8;
  function attempt() {
    if (api.gl || force2d || api.px || tries >= MAX_TRIES) return;
    tries++; diag();
    try { const c = document.createElement('canvas'); c.id = 'c'; tryGL(c); }
    catch (e) { api.note = 'GPU off · ' + msg(e) + ` (try ${tries + 1})`; }
  }
  let timer = 0;
  function retry(now) {
    if (api.gl || force2d || api.px || timer) return;
    timer = setTimeout(() => { timer = 0; attempt(); if (!api.gl && tries < 3) retry(); }, now ? 0 : 1200 * (tries + 1));
  }
  let lastPoke = 0;
  const poke = () => { const t = performance.now(); if (!api.gl && t - lastPoke > 1500) { lastPoke = t; attempt(); } };
  addEventListener('pointerup', poke, true);
  addEventListener('pageshow', poke);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(poke, 300); });
  if (force2d) use2D('');
  else {
    try { tryGL(cv); }
    catch (e) { use2D(msg(e)); retry(); }
  }
  const guard = fn => (...a) => { try { return fn(...a); } catch (e) { if (!api.gl) throw e; use2D(msg(e)); } };
  function resize(w, h, d) {
    size = [w, h, d]; ui.width = Math.max(1, Math.round(w * d * api.uk)); ui.height = Math.max(1, Math.round(h * d * api.uk));
    guard(() => { impl.resize(w, h, d); if (api.gl && !tested) { tested = true; impl.selfTest(); } })();
  }
  function begin() { guard(() => impl.begin())(); }
  function end(o) { guard(() => impl.end(o))(); }
  // the 2D fallback hands the vignette and tints to the overlay: drawn there in place of its clear (see canvasFallback)
  api.under = c => !api.gl && !!impl.under && impl.under(c);
  // screen effects (GPU only): which are switched on, and whether highlights roll off (half-float buffers)
  api.fxOn = k => api.gl && !!impl.fxOn && impl.fxOn(k);
  api.gain = () => api.gl && impl.gain ? impl.gain() : 1;
  api.setFx = list => { if (api.gl && impl.setFx) impl.setFx(list); };
  // the game calls this if a frame throws while drawing on the GPU
  api.fail = e => { if (api.gl) { use2D(msg(e)); return true; } return false; };
  return api;
}

// ------------------------------------------------------------------ 2D fallback (old pipeline)
// Crisp pixels: the world is drawn small (game.js sets the world scale to one pixel per PX screen points) on black,
// additively, so a pixel's brightness is its colour × how much of it is covered. Each pixel is then either off (dim:
// faint fills, the edges of antialiased lines) or snapped to one of three tones of its own hue, and the canvas is shown
// with hard pixel edges (image-rendering: pixelated). ~36k pixels on an 844×390 phone. Mockup: test/pixel.html (P2).
// The world is drawn at PXO.a of its brightness while the look is on (every globalAlpha on the world canvas is scaled),
// so overlapping lines add up without clipping to white (a dense pink mesh came out as a white disc); the snap puts each
// pixel back at full tone, so only the hue and the coverage decide, and its thresholds are scaled to match.
// PXO: every setting of the pixel look, live (2026-12-11, Bob: "can we build a tool where I can adjust the look I am going
// for with suggested shaders and levels"; the LOOK panel, src/tune.js, edits it). LOOK_DEF is what the game ships with; a
// look saved from the panel (localStorage `scalar_look`) is laid over it, and the address over that (?pix= ?pixlw= ?uipix=
// ?pixsnap=0 ?pixglow= ?pixsoft ?pixlg= ?pixgrad ?pixspace= ?pixbase= ?pixscan= for tests).
//  pix    screen points per art pixel (world)          lw     line width, in art pixels (×.. of one)
//  upix   screen points per UI pixel                   a      world brightness before the snap (headroom so meshes keep their hue)
//  off    cut-off: dimmer pixels become space          t0/t1  bright / mid thresholds (of 255, at full brightness)
//  l1/l2  the mid / low tones (the top one is 1)       boost  mid and low tones × this while scanlines are on
//  space  empty space's grey (of 255)                  base   the smooth haze under the pixels (sky, soft glows)
//  scan   scanline darkness                            lg     line glow strokes (0 off .. 1 full)
//  grad   gradient fills (auras, glass) on / off        glow   bloom over the pixels
//  soft   smooth upscale instead of hard pixels         snap   snap to tones at all
//  pal    own | mono | amber | green | ice              dither ordered (Bayer 4×4) dither between tones, 0..1
// (off 56 → 34, lw .8 → 1, t1 140 → 120: thin and faint lines were breaking into dots, Bob: "our characters have dithered out a bit")
// (then ARCADE made the default: off 44, space 10, scan .6, boost 1.45, bloom .2; Bob: "arcade is perfect")
//  sat    saturation × (1 as drawn)                     pal 'arcade': each pixel to the nearest of ARC's 12 colours
export const LOOK_DEF = { pix: 2, lw: 1, upix: 1.5, a: .5, off: 44, t0: 200, t1: 120, l1: .78, l2: .56, boost: 1.45, space: 10, base: .5, scan: .6, lg: 0, grad: false, glow: .2, soft: false, snap: true, pal: 'arcade', dither: 0, sat: 1 };   // (pal 'arcade': Bob picked D of four colour directions)
export const PXO = { ...LOOK_DEF };
export function loadLook() {
  let saved = {}; try { saved = JSON.parse(localStorage.getItem('scalar_look') || '{}') || {}; } catch (e) {}
  Object.assign(PXO, LOOK_DEF, saved);
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new Map(), n = (k, f) => { if (q.has(k)) PXO[f] = +q.get(k); };
  n('pix', 'pix'); n('pixlw', 'lw'); n('uipix', 'upix'); n('pixglow', 'glow'); n('pixlg', 'lg'); n('pixspace', 'space'); n('pixbase', 'base'); n('pixscan', 'scan');
  if (q.get('pixsnap') === '0') PXO.snap = false; if (q.has('pixsoft')) PXO.soft = true; if (q.has('pixgrad')) PXO.grad = true;
}
export function saveLook() {   // (only what differs from LOOK_DEF, so a later change to the shipped look still reaches a device that has tuned)
  const d = {}; for (const k in LOOK_DEF) if (PXO[k] !== LOOK_DEF[k]) d[k] = PXO[k];
  try { localStorage.setItem('scalar_look', JSON.stringify(d)); } catch (e) {}
}
loadLook();
// Line glow under the pixels: the drawing code glows a line with a wide faint stroke under it (4-7 × its line width, alpha
// .08-.2). Pixelated, those read as fat soft borders, so while the look is on a stroke that wide (in art pixels) and that
// faint is drawn at PXO.lg of its strength (0: not at all, which also saves its fill).
const LG_W = 2.6, LG_A = .21;
// ARC: a strong 12-colour set, each at full brightness (the snap then sets the tone)
const ARC = [[255,40,40],[255,120,0],[255,210,0],[150,255,0],[0,230,90],[0,240,220],[0,150,255],[60,70,255],[160,60,255],[255,40,200],[255,130,170],[255,255,255]];
// by hue, not by distance: a pastel takes its strong colour, and only a near grey goes white
const ARC_H = ARC.slice(0, 11).map(([r, g, b]) => hueOf(r, g, b));
function hueOf(r, g, b) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn || 1; const h = mx === r ? (g - b) / d : mx === g ? 2 + (b - r) / d : 4 + (r - g) / d; return ((h * 60) + 360) % 360; }
function arcOf(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if ((mx - mn) / (mx || 1) < .14) return ARC[11];
  const h = hueOf(r, g, b); let best = 0, bd = 999; for (let j = 0; j < 11; j++) { let d = Math.abs(ARC_H[j] - h); if (d > 180) d = 360 - d; if (d < bd) { bd = d; best = j; } }
  return ARC[best];
}
const PAL = { amber: [255, 176, 48], green: [70, 255, 120], ice: [130, 205, 255], mono: [255, 255, 255] };
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => v / 16 - .47);
function snapPixels(V, w, h, k, boost = 1) {   // (boost: the mid tones lifted, to make up for scanlines)
  const d = V.getImageData(0, 0, w, h), a = d.data, off = PXO.off * k, t0 = PXO.t0 * k, t1 = PXO.t1 * k, sp = PXO.space;
  const L0 = 1, L1 = Math.min(1, PXO.l1 * boost), L2 = Math.min(1, PXO.l2 * boost), pc = PAL[PXO.pal], dz = PXO.dither * 70 * k, sat = PXO.sat, arc = PXO.pal === 'arcade';
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i += 4) {
    const r = a[i], g = a[i + 1], b = a[i + 2], m0 = r > g ? (r > b ? r : b) : (g > b ? g : b), m = dz ? m0 + BAYER[(x & 3) | (y & 3) << 2] * dz : m0;
    if (m < off || m0 < 1) { a[i] = a[i + 1] = a[i + 2] = sp; continue; }   // (empty space: a dark grey, Bob: "space needs to be a tad greyer")
    const lv = m > t0 ? L0 : m > t1 ? L1 : L2;
    if (pc) { a[i] = pc[0] * lv; a[i + 1] = pc[1] * lv; a[i + 2] = pc[2] * lv; }
    else if (sat !== 1 || arc) {
      let R = r * 255 / m0, G = g * 255 / m0, B = b * 255 / m0;
      if (sat !== 1) { const y = (R + G + B) / 3; R = y + (R - y) * sat; G = y + (G - y) * sat; B = y + (B - y) * sat; const mx = Math.max(R, G, B, 1), mn = Math.min(R, G, B); if (mn < 0) { R -= mn; G -= mn; B -= mn; } const k2 = 255 / Math.max(R, G, B, 1); R *= k2; G *= k2; B *= k2; }
      if (arc) { const c = arcOf(R, G, B); R = c[0]; G = c[1]; B = c[2]; }
      a[i] = R * lv; a[i + 1] = G * lv; a[i + 2] = B * lv;
    }
    else { const q = lv * 255 / m0; a[i] = r * q; a[i + 1] = g * q; a[i + 2] = b * q; }
  }
  V.putImageData(d, 0, 0);
}
function canvasFallback(cv) {
  const V = cv.getContext('2d');
  let PX = false, AK = 1, ga = 1;
  // globalAlpha on the world canvas is scaled by AK (PXO.a while crisp pixels are on): an own accessor over the prototype's
  const GA = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'globalAlpha');
  if (GA && GA.set) Object.defineProperty(V, 'globalAlpha', { configurable: true, get: () => ga, set: v => { ga = v; GA.set.call(V, v * AK); } });
  const setAK = k => { AK = k; V.globalAlpha = ga; };
  // Gradient fills (auras, the glass sheen, soft glows round food and cores) are skipped while the look is on: snapped to
  // pixels a smooth gradient breaks into blotchy bands (Bob, circling one on the title: "this flare shows up in all our
  // graphics"). ?pixgrad keeps them.
  const fill0 = V.fill, fillRect0 = V.fillRect;
  V.fill = function (...a) { if (PX && !PXO.grad && typeof V.fillStyle !== 'string') return; return fill0.apply(V, a); };
  V.fillRect = function (...a) { if (PX && !PXO.grad && typeof V.fillStyle !== 'string') return; return fillRect0.apply(V, a); };
  const stroke0 = V.stroke;
  V.stroke = function (p) {
    if (PX && PXO.lg < 1) {
      const ss = V.strokeStyle;
      if (typeof ss === 'string' && ss.charCodeAt(0) === 114) {   // 'rgba(...)': only see-through colours can be glow
        const al = +ss.slice(ss.lastIndexOf(',') + 1, -1);
        if (al < LG_A) { const m = V.getTransform(), w = V.lineWidth * Math.hypot(m.a, m.b);
          if (w >= LG_W) { if (!PXO.lg) return; const g = ga; V.globalAlpha = g * PXO.lg; p ? stroke0.call(V, p) : stroke0.call(V); V.globalAlpha = g; return; } }
      }
    }
    return p ? stroke0.call(V, p) : stroke0.call(V);
  };
  const BL1 = document.createElement('canvas'), BL2 = document.createElement('canvas'), BL3 = document.createElement('canvas'), b1 = BL1.getContext('2d'), b2 = BL2.getContext('2d'), b3 = BL3.getContext('2d'), VG = document.createElement('canvas'), g4 = VG.getContext('2d');
  let W = 1, H = 1, D = 1, S = 1, pend = null;
  const fit = () => { cv.width = Math.max(1, Math.round(W * D * S)); cv.height = Math.max(1, Math.round(H * D * S)); };
  return {
    gl: false, V,
    resize(w, h, d) { W = w; H = h; D = d; fit(); },
    // the world can draw below screen resolution (the game lowers it when frames run slow; text and controls stay sharp)
    setScale(k) { if (k !== S) { S = k; fit(); } },
    setPixel(on) { PX = on; cv.style.imageRendering = on && !PXO.soft ? 'pixelated' : ''; setAK(on ? PXO.a : 1); },
    begin() { V.setTransform(1, 0, 0, 1, 0, 0); V.globalCompositeOperation = 'source-over'; V.setLineDash([]); if (PX) { setAK(1); V.globalAlpha = 1; V.fillStyle = '#000'; V.fillRect(0, 0, cv.width, cv.height); setAK(PXO.a); const ir = PXO.soft ? '' : 'pixelated'; if (cv.style.imageRendering !== ir) cv.style.imageRendering = ir; } V.globalAlpha = 1; },   // (crisp pixels: an opaque clear first, since every fill after it is at half strength)
    end(o = {}) {
      const ctx = V;
      let GK = 1; if (PX) { if (PXO.snap) snapPixels(V, cv.width, cv.height, PXO.a, PXO.scan > 0 ? PXO.boost : 1); else { setAK(1); ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(cv, 0, 0); ctx.restore(); } setAK(1); GK = PXO.glow; if (!GK) o = { ...o, glow: false }; }   // crisp pixels: no bloom over them; the soft glows (o.base) stay smooth under them
      if (o.glow) {
        const w1 = Math.max(2, cv.width >> 3), h1 = Math.max(2, cv.height >> 3), w2 = Math.max(2, w1 >> 2), h2 = Math.max(2, h1 >> 2);
        if (BL1.width !== w1 || BL1.height !== h1) { BL1.width = BL3.width = w1; BL1.height = BL3.height = h1; BL2.width = w2; BL2.height = h2; }
        b1.globalCompositeOperation = 'copy'; b1.drawImage(cv, 0, 0, w1, h1);
        b2.globalCompositeOperation = 'copy'; b2.drawImage(BL1, 0, 0, w2, h2);
        // both bloom levels are summed at 1/8 size, so the full-screen pass happens once (blits that size are a big share of a frame on a phone)
        b3.globalCompositeOperation = 'copy'; b3.globalAlpha = .38 * GK; b3.drawImage(BL1, 0, 0);
        b3.globalCompositeOperation = 'lighter'; b3.globalAlpha = .32 * GK; b3.drawImage(BL2, 0, 0, w1, h1);
        // o.base: the game's soft glows (game.js drawGlows), summed at this size; added here instead of under the world, so
        // they cost no full-screen pass of their own. ×1.7: once as themselves, .7 as the bloom they would have made (they
        // are smooth, so their bloom is about .38 + .32 of them)
        if (o.base) { b3.globalAlpha = 1; b3.drawImage(o.base, 0, 0, w1, h1); b3.globalAlpha = .7; b3.drawImage(o.base, 0, 0, w1, h1); }
        ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 1;
        ctx.drawImage(BL3, 0, 0, cv.width, cv.height);
        ctx.restore();
      } else if (o.base) { ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = PX ? PXO.base : 1;   // (the pixel look: the sky and soft glows turned down, Bob: "bring out the black")
 ctx.drawImage(o.base, 0, 0, cv.width, cv.height); ctx.restore(); }
      // The vignette and tints darken / wash everything under the HUD. They used to be two more full-screen blends
      // here (~3.3 ms a frame at iPhone size on a CPU canvas, test/perf.cjs); now the overlay draws them in place of
      // its own clear (under()), which writes every pixel anyway, and the browser lays it over the world as before.
      pend = o.vig || (o.tints && o.tints.length) ? o : null;
    },
    under(c) {
      const o = pend; pend = null; if (!o) return false;
      const PW = c.canvas.width, PH = c.canvas.height;
      c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
      if (o.vig) {   // drawn once at full size, so each frame is a straight 1:1 copy (stretching a small one cost ~3 ms)
        if (VG.width !== PW || VG.height !== PH) {
          VG.width = PW; VG.height = PH;
          const vg = g4.createRadialGradient(PW / 2, PH / 2, Math.min(PW, PH) * .35, PW / 2, PH / 2, Math.max(PW, PH) * .75);
          vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,.65)'); g4.fillStyle = vg; g4.fillRect(0, 0, PW, PH);
        }
        c.globalCompositeOperation = 'copy'; c.drawImage(VG, 0, 0);
      } else { c.globalCompositeOperation = 'source-over'; c.clearRect(0, 0, PW, PH); }
      c.globalCompositeOperation = 'source-over';
      for (const t of o.tints || []) if (t[3] > 0) { c.fillStyle = `rgba(${t[0]},${t[1]},${t[2]},${t[3]})`; c.fillRect(0, 0, PW, PH); }
      c.restore(); return true;
    },
  };
}

// SCALAR title hero: POWERS OF TEN (2026-12-03, Bob picked it from three concepts: this, a carousel of the day's
// species, and the ending's web folding into the quark). Every scale's form sits inside the next: the plate rests
// on one scale, then zooms out until it is a speck at the heart of the next, quark to galaxy, and past GALAXY the
// next one out is the quark again. A 10ⁿ m readout and the scale's name sit under the plate.
// Everything is a function of the clock T (frame strips: __scalar.slowmo(0) + __scalar.clock(t)).
import { TAU, PI, clamp, lerp, rgba, mix } from './util.js';
import { COL, FORMS, TIERS, NT } from './data.js';
import { drawForm, drawFood } from './render/forms.js';

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹', supN = n => (n < 0 ? '⁻' : '') + String(Math.abs(n)).split('').map(d => SUP[+d]).join('');
const expOf = s => { const m = /^10([⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/.exec(s || ''); if (!m) return 0; let n = 0; for (const ch of m[1]) if (ch !== '⁻') n = n * 10 + SUP.indexOf(ch); return m[1][0] === '⁻' ? -n : n; };
const wrap = i => ((i % NT) + NT) % NT;
const smooth = u => u * u * (3 - 2 * u);

// one scale every STEP seconds: it rests, then zooms out over MOVE (eased). Form i is drawn at Rh * RATIO^(i - z).
export const POT = { STEP: 4.6, MOVE: 2.2, RATIO: 6, FOOD: 5 };
export function zoomZ(T) { const k = Math.floor(T / POT.STEP), u = (T % POT.STEP) / POT.STEP, m0 = 1 - POT.MOVE / POT.STEP; return k + smooth(clamp((u - m0) / (1 - m0), 0, 1)); }
// the scale whose colour the title wears (the wordmark's glow, the menu arrow)
export function heroScale(T) { const z = zoomZ(T), k0 = Math.floor(z); return wrap(z - k0 > .5 ? k0 + 1 : k0); }

// The dust (2026-12-03, Bob: "more active random particles"): a field round the plate that the zoom pulls in.
// Each mote has a place in log-radius; a zoom step moves the whole field inward by RATIO (far motes less, so it
// has depth) and motes that reach the middle come back in at the edge, so it streams in while the plate zooms
// and only creeps while it rests. On top, each one orbits, wanders and twinkles; toward the plate they shrink
// and dim (far away); a few bright ones draw a short streak while it moves.
const fr = x => x - Math.floor(x);
const DUST = Array.from({ length: 400 }, (_, i) => {
  const h = k => fr(Math.sin(i * 127.1 + k * 311.7) * 43758.5453);
  return { lr: h(1), th: h(2) * TAU, k: .35 + .65 * h(3), om: (h(4) - .5) * .18, ph: h(5) * TAU, wf: .5 + h(6) * 1.4, wa: 3 + h(10) * 8, tw: 1 + h(7) * 3, big: h(8) < .14, food: h(9) < .2 };
});
export function drawDust(ctx, L, T, W, H) {
  const z = zoomZ(T), ti = heroScale(T), pale = mix(TIERS[ti].col, COL.wht, .4), fc = mix(TIERS[ti].food, COL.wht, .2);
  const rmin = L.s * .55, rmax = Math.hypot(Math.max(L.px, W - L.px), Math.max(L.py, H - L.py)) + 30, span = Math.log(rmax / rmin), LR = Math.log(POT.RATIO) / span;
  const mv = Math.sin(PI * (z - Math.floor(z))), far = L.s * 2.4;
  const pos = (p, u) => {
    const r = rmin * Math.exp(u * span), a = p.th + T * p.om + .3 * Math.sin(T * .23 * p.wf + p.ph), w = p.wa * (.4 + .6 * p.k);
    return [L.px + Math.cos(a) * r + Math.sin(T * p.wf + p.ph) * w, L.py + Math.sin(a) * r + Math.cos(T * p.wf * .83 + p.ph * 1.7) * w, r];
  };
  ctx.lineWidth = 1; ctx.strokeStyle = rgba(pale, .4 * mv); if (mv > .05) ctx.beginPath();
  for (const p of DUST) {
    const u = fr(p.lr - (z + T * .035) * p.k * LR);   // 0 the middle, 1 the edge
    const [x, y, r] = pos(p, u);
    if (x < -4 || x > W + 4 || y < -4 || y > H + 4) continue;
    const near = clamp(r / far, .3, 1), fade = clamp(Math.min(u / .12, (1 - u) / .08), 0, 1);
    const al = (.22 + .55 * p.k) * near * fade * (.5 + .5 * Math.sin(T * p.tw + p.ph)), sz = (.9 + 1.6 * p.k) * (.5 + .5 * near) * (p.big ? 1.7 : 1);
    if (al < .01) continue;
    ctx.fillStyle = rgba(p.food ? fc : pale, Math.min(1, al * (p.big ? 1.6 : 1))); ctx.fillRect(x - sz / 2, y - sz / 2, sz, sz);
    if (p.big && mv > .05) { const u2 = u + .05 * mv * p.k * LR; if (u2 < 1) { const [x2, y2] = pos(p, u2); ctx.moveTo(x, y); ctx.lineTo(x2, y2); } }
  }
  if (mv > .05) ctx.stroke();
}

// the plate (world surface, lighter blending). L: titleLayout() (px, py, s)
export function drawHero(ctx, L, T) {
  const z = zoomZ(T), k0 = Math.floor(z), Rh = L.s * .62, c = TIERS[heroScale(T)].col;
  const gr = L.s * 1.4, glow = ctx.createRadialGradient(L.px, L.py, 0, L.px, L.py, gr);
  glow.addColorStop(0, rgba(c, .1)); glow.addColorStop(1, rgba(c, 0)); ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(L.px, L.py, gr, 0, TAU); ctx.fill();
  for (let d = -2; d <= 1; d++) {
    const i = k0 + d, ti = wrap(i), r = Rh * POT.RATIO ** (i - z), q = r / Rh;
    const a = q > 1 ? clamp(1 - (q - 1) / 1.1, 0, 1) : clamp(q * 4, 0, 1);   // the vast next one fades in as it closes; specks stay lit
    if (a < .01) continue;
    if (r < 3.5) {   // a speck: one glow dot
      const g = ctx.createRadialGradient(L.px, L.py, 0, L.px, L.py, 7); g.addColorStop(0, rgba(mix(TIERS[ti].col, COL.wht, .5), .9 * a)); g.addColorStop(1, rgba(TIERS[ti].col, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(L.px, L.py, 7, 0, TAU); ctx.fill(); continue;
    }
    drawForm(FORMS[ti], L.px, L.py, r, T * .6, -PI / 2 + T * .25, ti, a * (q > 1 ? .7 : 1));
    const fr = r * .1; if (fr < 2.2 || q > 2) continue;   // its food drifting round it, scaled with it
    for (let n = 0; n < POT.FOOD; n++) {
      const an = n * TAU / POT.FOOD + T * .08 + ti, rr = r * (1.45 + .18 * Math.sin(T * .5 + n * 2));
      drawFood(ti, L.px + Math.cos(an) * rr, L.py + Math.sin(an) * rr * .8, fr, T, n + ti * 7, TIERS[ti].food, a * .85);
    }
  }
}

// the readout under the plate (overlay): 10ⁿ m climbing with the zoom, the scale's name dipping while it moves.
// GALAXY → QUARK has no power of ten to climb to: the readout fades out and comes back as the quark's.
export function heroText(ctx, L, T, caption, SANS) {
  const z = zoomZ(T), k0 = Math.floor(z), f = z - k0, ti = heroScale(T), seam = wrap(k0) === NT - 1;
  const n = seam ? expOf(TIERS[ti].scale) : Math.round(lerp(expOf(TIERS[wrap(k0)].scale), expOf(TIERS[wrap(k0 + 1)].scale), f));
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.globalAlpha = seam ? Math.abs(Math.cos(PI * f)) : 1;
  ctx.fillStyle = '#fff'; ctx.font = `200 ${L.land ? 18 : 17}px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '3px';
  ctx.shadowColor = rgba(TIERS[ti].col, .9); ctx.shadowBlur = 10;
  ctx.fillText('10' + supN(n) + ' m', L.px + 1.5, L.capY);
  ctx.shadowBlur = 0; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
  ctx.globalAlpha = 1 - Math.sin(PI * f) * .85; caption(TIERS[ti].name, L.px, L.capY + 20, .55, 9);
  ctx.restore();
}

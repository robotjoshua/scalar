// Shared math, colour and layout constants.
export const TAU = Math.PI * 2, PI = Math.PI;
export const MONO = '"IBM Plex Mono",ui-monospace,SFMono-Regular,Menlo,Consolas,monospace';
export const SANS = '"IBM Plex Sans",Inter,system-ui,-apple-system,Helvetica,sans-serif';
export const ARENA = 1150, R0 = 22;
export const rnd = (a, b) => a + Math.random() * (b - a);
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const ease = t => t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
export const angDiff = (a, b) => { let d = (a - b) % TAU; if (d > PI) d -= TAU; if (d < -PI) d += TAU; return d; };
// A colour map that every rgba() passes through while it is set: the hero is drawn in its scale's complement this way
// (heroMap below; game.js asHero), which reaches the hand-drawn painters' built-in colours on both renderers.
let CMAP = null;
export const setCmap = f => { CMAP = f; };
export const rgba = (c, a) => { if (CMAP) c = CMAP(c); return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${clamp(a, 0, 1).toFixed(3)})`; };
// hue (0-1), saturation, lightness of an sRGB 0-255 colour, and back
export function toHsl(c) {
  const r = c[0] / 255, g = c[1] / 255, b = c[2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (d < 1e-6) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) / 6 : mx === g ? ((b - r) / d + 2) / 6 : ((r - g) / d + 4) / 6;
  return [h, s, l];
}
export function fromHsl(h, s, l) {
  const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = t => { t = ((t % 1) + 1) % 1; return 255 * (t < 1 / 6 ? p + (q - p) * 6 * t : t < .5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p); };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}
const lum = c => .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
// The hero in the complement of a scale colour (2026-12-05, Bob: "make the hero complimentary color to whatever level
// they are in after quark"). Each colour of the hero takes the complement's hue plus 30% of how far its own hue sat
// from the scale's (so a two-colour body keeps a little variety), at least .6 saturation and at most .8 lightness, so
// the white and pale parts of the hand-drawn bodies (basket star, cyclone) become a light pastel of it rather than
// staying white. Black stays black. A coloured part that comes out darker to the eye (yellow → blue) is lifted toward
// white to the brightness it had (at most halfway), so you stay as easy to see as before.
const HMAPS = new Map();
export function heroMap(scaleCol) {
  const key = scaleCol.join();
  let f = HMAPS.get(key); if (f) return f;
  const h0 = toHsl(scaleCol)[0], comp = (h0 + .5) % 1, cache = new Map();
  f = c => {
    const k = c[0] << 16 ^ c[1] << 8 ^ c[2]; let o = cache.get(k); if (o) return o;
    const [h, s, l] = toHsl(c);
    if (l < .03) o = [c[0], c[1], c[2]];
    else {
      let dh = s < .12 ? 0 : h - h0; dh -= Math.round(dh);
      o = fromHsl(comp + .3 * dh, Math.max(s, .6), Math.min(l, .8));
      const y0 = lum(c), y1 = lum(o);
      if (s >= .12 && y1 < y0) o = mix(o, [255, 255, 255], Math.min(.5, (y0 - y1) / Math.max(1, 255 - y1)));
    }
    if (cache.size < 4096) cache.set(k, o);
    return o;
  };
  HMAPS.set(key, f); return f;
}
export const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

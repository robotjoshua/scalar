// The LOOK tool (2026-12-11, Bob: "can we build a tool where I can adjust the look I am going for with suggested shaders
// and levels and what not"). A panel over the game that edits PXO (src/engine/gl.js) live: every change shows on the
// next frame and is saved (localStorage `scalar_look`), so the look stays as set on that device. COPY puts the settings
// on the clipboard as JSON, to be baked into LOOK_DEF. Open: SETTINGS → LOOK TOOL, Shift+T, or ?tune in the address.
// Black and white with a light / dark switch (`scalar_tune_theme`), IBM Plex Sans, tabular figures.
import { PXO, LOOK_DEF, saveLook } from './engine/gl.js';

const ROWS = [
  ['PIXELS', [
    ['pix', 'PIXEL SIZE', 1, 4, .25, 'screen points per art pixel'],
    ['lw', 'LINE WIDTH', .4, 1.6, .05, 'in art pixels'],
    ['upix', 'UI PIXEL', 1, 3, .25, 'screen points per pixel of text and HUD'],
  ]],
  ['LEVELS', [
    ['off', 'CUT-OFF', 0, 140, 1, 'dimmer pixels become space: lower keeps faint lines whole'],
    ['t1', 'MID FROM', 20, 240, 1, 'brightness where the mid tone starts'],
    ['t0', 'BRIGHT FROM', 40, 255, 1, 'brightness where the top tone starts'],
    ['l1', 'MID TONE', .1, 1, .01, ''],
    ['l2', 'LOW TONE', .05, 1, .01, ''],
    ['a', 'HEADROOM', .2, 1, .01, 'lower keeps dense meshes from turning white'],
  ]],
  ['COLOUR', [
    ['sat', 'SATURATION', 0, 2.5, .05, '1 is as drawn; higher is punchier'],
  ]],
  ['SPACE', [
    ['space', 'SPACE GREY', 0, 60, 1, 'empty space, of 255'],
    ['base', 'HAZE', 0, 1.5, .05, 'the smooth sky and glows under the pixels'],
  ]],
  ['SHADERS', [
    ['scan', 'SCANLINES', 0, .9, .01, ''],
    ['boost', 'SCAN BOOST', 1, 1.8, .05, 'lifts the tones while scanlines are on'],
    ['dither', 'DITHER', 0, 1, .05, 'ordered dither between tones'],
    ['glow', 'BLOOM', 0, 1, .05, 'phosphor glow over the pixels'],
    ['lg', 'LINE GLOW', 0, 1, .05, 'the soft stroke under each line'],
  ]],
];
const TOGGLES = [['grad', 'GRADIENTS'], ['soft', 'SOFT UPSCALE'], ['snap', 'SNAP TO TONES']];
const PALS = ['own', 'arcade', 'mono', 'amber', 'green', 'ice'];
// suggested looks: each is laid over the shipped one
export const PRESETS = {
  ARCADE: {},
  SOLID: { off: 34, space: 16, scan: .4, boost: 1.3, glow: 0 },
  CRISP: { off: 56, lw: .8, t1: 140, space: 16, scan: .4, boost: 1.3, glow: 0 },
  PHOSPHOR: { glow: .35, scan: .3, lg: .35, off: 40 },
  'AS DRAWN': { pal: 'own' },
  POP: { pal: 'own', sat: 1.5 },
  DITHER: { dither: .65, off: 28, l2: .45 },
  CHUNKY: { pix: 3, upix: 2.25, off: 44 },
  FINE: { pix: 1.5, lw: .9, upix: 1 },
  MONO: { pal: 'mono', space: 12, off: 44 },
  AMBER: { pal: 'amber', scan: .5, space: 8 },
  GREEN: { pal: 'green', scan: .5, space: 8 },
};

let root = null, open = false, frozen = false, hooks = {};
const CSS = `
#tune{--bg:#000;--fg:#fff;--mid:#8a8a8a;--line:#2a2a2a;--chip:#111;position:fixed;top:0;right:0;bottom:0;z-index:20;width:300px;
  background:color-mix(in srgb,var(--bg) 92%,transparent);color:var(--fg);font:500 12px "IBM Plex Sans",system-ui,sans-serif;
  font-variant-numeric:tabular-nums;border-left:1px solid var(--line);display:flex;flex-direction:column;touch-action:auto;
  -webkit-user-select:none;user-select:none}
#tune[data-theme=light]{--bg:#fff;--fg:#000;--mid:#6b6b6b;--line:#d8d8d8;--chip:#f2f2f2}
#tune,#tune *{scrollbar-width:none;-ms-overflow-style:none;box-sizing:border-box}
#tune *::-webkit-scrollbar{width:0;height:0;display:none}
#tune .hd{display:flex;align-items:center;gap:6px;padding:12px 14px;border-bottom:1px solid var(--line)}
#tune .ttl{font-weight:600;letter-spacing:.22em;font-size:12px;flex:1}
#tune button{font:inherit;font-size:10px;letter-spacing:.14em;text-transform:uppercase;color:var(--fg);background:var(--chip);
  border:1px solid var(--line);border-radius:0;padding:6px 8px;cursor:pointer}
#tune button.on{background:var(--fg);color:var(--bg);border-color:var(--fg)}
#tune .body{flex:1;overflow-y:auto;padding:4px 14px 14px;touch-action:pan-y}
#tune h4{margin:16px 0 6px;font-size:9px;letter-spacing:.26em;color:var(--mid);font-weight:600}
#tune .chips{display:flex;flex-wrap:wrap;gap:4px}
#tune .row{padding:5px 0}
#tune .lab{display:flex;justify-content:space-between;font-size:10px;letter-spacing:.14em}
#tune .val{color:var(--fg);font-weight:600}
#tune .hint{font-size:9px;color:var(--mid);letter-spacing:.04em;margin-top:1px}
#tune input[type=range]{width:100%;margin:6px 0 0;-webkit-appearance:none;appearance:none;height:18px;background:transparent;touch-action:none}
#tune input[type=range]::-webkit-slider-runnable-track{height:1px;background:var(--mid)}
#tune input[type=range]::-moz-range-track{height:1px;background:var(--mid)}
#tune input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:14px;margin-top:-7px;background:var(--fg);border:0;border-radius:0}
#tune input[type=range]::-moz-range-thumb{width:14px;height:14px;background:var(--fg);border:0;border-radius:0}
#tune .ft{display:flex;gap:6px;padding:10px 14px;border-top:1px solid var(--line)}
#tune .ft button{flex:0 0 auto}
#tune .note{font-size:9px;letter-spacing:.14em;color:var(--mid);align-self:center;margin-left:auto}
@media (max-height:520px),(max-width:700px){#tune{width:250px;font-size:11px}#tune .hd{padding:8px 10px}#tune .body{padding:2px 10px 10px}
  #tune h4{margin:10px 0 4px}#tune .row{padding:3px 0}#tune .hint{display:none}#tune .ft{padding:8px 10px}}`;

function el(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
const fmt = (v, st) => st >= 1 ? String(Math.round(v)) : v.toFixed(st >= .1 ? 1 : 2);

function changed() { saveLook(); if (hooks.redraw) hooks.redraw(); }

function build() {
  const st = el('style'); st.textContent = CSS; document.head.appendChild(st);
  root = el('div'); root.id = 'tune'; root.dataset.theme = localStorage.getItem('scalar_tune_theme') || 'dark';
  // keep the game's keys and gestures out of the panel
  for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'touchmove', 'wheel', 'dblclick']) root.addEventListener(ev, e => e.stopPropagation());
  // Keys always go to the game, never to the panel: a slider or button left focused after a tap took the arrow keys and
  // Space while you played, so the sliders crept to their ends and Space re-applied the last look (Bob: "suggested looks are
  // automating?"). Nothing in the panel keeps focus once let go, and a key that reaches it does nothing there.
  root.addEventListener('keydown', e => { if (e.target !== document.body) e.preventDefault(); });
  const letGo = () => setTimeout(() => { const a = document.activeElement; if (a && root.contains(a)) a.blur(); }, 0);
  for (const ev of ['pointerup', 'click', 'change', 'touchend']) root.addEventListener(ev, letGo, true);
  const hd = el('div', 'hd'); hd.appendChild(el('div', 'ttl', 'LOOK'));
  const th = el('button', '', '◐'); th.title = 'light / dark'; th.onclick = () => { root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light'; try { localStorage.setItem('scalar_tune_theme', root.dataset.theme); } catch (e) {} };
  const fz = el('button', '', 'FREEZE'); fz.onclick = () => { frozen = !frozen; fz.classList.toggle('on', frozen); if (hooks.freeze) hooks.freeze(frozen); };
  const x = el('button', '', '×'); x.onclick = () => show(false);
  hd.append(th, fz, x); root.appendChild(hd);
  const body = el('div', 'body'); root.appendChild(body);
  const sync = [];
  body.appendChild(el('h4', '', 'SUGGESTED LOOKS'));
  const pr = el('div', 'chips');
  for (const [name, o] of Object.entries(PRESETS)) { const b = el('button', '', name); b.onclick = () => { Object.assign(PXO, LOOK_DEF, o); sync.forEach(f => f()); changed(); }; pr.appendChild(b); }
  body.appendChild(pr);
  for (const [sec, rows] of ROWS) {
    body.appendChild(el('h4', '', sec));
    for (const [k, label, min, max, step, hint] of rows) {
      const row = el('div', 'row'), lab = el('div', 'lab'), val = el('span', 'val');
      lab.append(el('span', '', label), val); row.appendChild(lab);
      const r = el('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step;
      const put = () => { r.value = PXO[k]; val.textContent = fmt(+PXO[k], step); };
      r.oninput = () => { PXO[k] = +r.value; val.textContent = fmt(+r.value, step); changed(); };
      row.appendChild(r); if (hint) row.appendChild(el('div', 'hint', hint)); body.appendChild(row); sync.push(put); put();
    }
    if (sec === 'SHADERS') {
      body.appendChild(el('h4', '', 'PALETTE'));
      const pc = el('div', 'chips'), bs = PALS.map(p => { const b = el('button', '', p); b.onclick = () => { PXO.pal = p; sync.forEach(f => f()); changed(); }; pc.appendChild(b); return b; });
      sync.push(() => bs.forEach((b, i) => b.classList.toggle('on', PXO.pal === PALS[i]))); body.appendChild(pc);
      body.appendChild(el('h4', '', 'SWITCHES'));
      const tc = el('div', 'chips');
      for (const [k, label] of TOGGLES) { const b = el('button', '', label); b.onclick = () => { PXO[k] = !PXO[k]; sync.forEach(f => f()); changed(); }; sync.push(() => b.classList.toggle('on', !!PXO[k])); tc.appendChild(b); }
      body.appendChild(tc);
    }
  }
  sync.forEach(f => f());
  const ft = el('div', 'ft'), note = el('div', 'note', 'SAVED ON THIS DEVICE');
  const rs = el('button', '', 'RESET'); rs.onclick = () => { Object.assign(PXO, LOOK_DEF); sync.forEach(f => f()); changed(); note.textContent = 'RESET'; };
  const cp = el('button', '', 'COPY'); cp.onclick = async () => {
    const txt = JSON.stringify(PXO);
    try { await navigator.clipboard.writeText(txt); note.textContent = 'COPIED'; } catch (e) { window.prompt('Copy the look:', txt); }
  };
  ft.append(rs, cp, note); root.appendChild(ft);
  document.body.appendChild(root);
}

export function show(on = !open) {
  if (!root) build();
  open = on; root.style.display = on ? '' : 'none';
  if (!on && frozen) { frozen = false; root.querySelector('.hd button:nth-of-type(2)').classList.remove('on'); if (hooks.freeze) hooks.freeze(false); }
}
export function initTune(h) { hooks = h || {}; if (/[?&]tune\b/.test(location.search)) show(true); }
export const tuneOpen = () => open;

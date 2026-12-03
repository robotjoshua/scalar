// Daily universe (2026-12-02, Bob: "a daily universe"). One run seed per UTC day, so every device plays the
// same generated scales, species and apex bodies that day. Its own best for today and a streak live in
// localStorage (`scalar_daily`); a daily run in progress is saved apart from the regular run (`scalar_drun`),
// so Continue never loses the real one. At the end of a daily run the card offers SHARE: a PNG drawn here
// (date, score, how far you got, and that day's species) plus a short text line, through the Web Share API
// with a download + clipboard fallback. No server: there is no global leaderboard.
import { TAU, PI, SANS, rgba, mix, clamp } from './util.js';
import { TIERS, NT, COL } from './data.js';
import { R } from './render/forms.js';
import { speciesFor, drawSpecies } from './render/species.js';

const KEY = 'scalar_daily', RUN = 'scalar_drun';
const DAY0 = Date.UTC(2026, 11, 1);   // DAILY #1
const DOW = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export const SHARE_URL = 'https://robotjoshua.github.io/scalar/';

// FNV-1a over the date, then a final mix: the same seed on every device for the same UTC date
function seedOf(key) {
  let h = 2166136261;
  for (const c of 'scalar-daily:' + key) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 0x45d9f3b); h ^= h >>> 16;
  return (h >>> 0) % 2000000000 + 1;
}
const prevKey = key => new Date(Date.parse(key + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);

// today in UTC: { key: '2026-12-02', n: 2, seed, label: '2 DEC', long: 'WED 2 DEC 2026' }
export function today(now = Date.now()) {
  const d = new Date(now), key = d.toISOString().slice(0, 10);
  const mid = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return { key, n: Math.round((mid - DAY0) / 864e5) + 1, seed: seedOf(key),
    label: `${d.getUTCDate()} ${MON[d.getUTCMonth()]}`, long: `${DOW[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}` };
}

function load() { try { return JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { return {}; } }
function store(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) {} }
// { best: today's best, streak: days in a row (still alive if you played yesterday), played: today already }
export function dailyStats(day = today()) {
  const d = load(), alive = d.last === day.key || d.last === prevKey(day.key);
  return { best: d.bestKey === day.key ? d.best || 0 : 0, streak: alive ? d.streak || 0 : 0, played: d.last === day.key };
}
// starting a daily counts the day for the streak
export function markPlayed(day) {
  const d = load(); if (d.last === day.key) return;
  d.streak = d.last === prevKey(day.key) ? (d.streak || 0) + 1 : 1; d.last = day.key; store(d);
}
export function saveDailyBest(day, score) {
  const d = load(), b = d.bestKey === day.key ? d.best || 0 : 0;
  if (score <= b) return false;
  d.best = Math.round(score); d.bestKey = day.key; store(d); return true;
}
// the daily run in progress (only today's comes back)
export function saveDailyRun(day, r) { try { localStorage.setItem(RUN, JSON.stringify(Object.assign({ day: day.key }, r))); } catch (e) {} }
export function loadDailyRun(day = today()) { try { const r = JSON.parse(localStorage.getItem(RUN) || 'null'); return r && r.day === day.key && r.tier >= 0 && r.tier < 1000 ? r : null; } catch (e) { return null; } }
export function clearDailyRun() { try { localStorage.removeItem(RUN); } catch (e) {} }

// ---- share
const fmt = n => String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const fmtT = s => { s = Math.max(0, Math.floor(s)); return `${s / 60 | 0}:${String(s % 60).padStart(2, '0')}`; };
// how far: hand-made scales reached of 14, and how many generated ones past GALAXY
const reach = rc => rc.loop > 1 || rc.tier >= NT ? NT : rc.tier + 1;
const beyond = rc => Math.max(0, rc.tier - NT + 1);

// the line people paste
export function shareText(day, rc, streak) {
  const n = reach(rc), dots = '●'.repeat(n) + '○'.repeat(NT - n) + (beyond(rc) ? ` +${beyond(rc)}` : '');
  return `SCALAR · DAILY #${day.n} · ${day.long}\n${fmt(rc.score)} · reached ${TIERS[rc.tier].name}\n${dots}${streak > 1 ? `\nstreak ${streak}` : ''}\n${SHARE_URL}`;
}

// The card: 1080 × 1350 (4:5, reads well on a phone), black, white type, the day's species glowing.
export const CARD_W = 1080, CARD_H = 1350;
export function drawShareCard(day, rc, streak, cv = document.createElement('canvas')) {
  cv.width = CARD_W; cv.height = CARD_H;
  const c = cv.getContext('2d'), W = CARD_W, H = CARD_H, cx = W / 2;
  const sp = Array.from({ length: NT }, (_, i) => speciesFor(day.seed, i, 1, 1)[0]);
  const n = reach(rc), TI = TIERS[rc.tier], hero = rc.tier < NT ? sp[rc.tier] : speciesFor(day.seed, rc.tier, rc.loop, 1)[0];
  const saved = { ctx: R.ctx, LW: R.LW }; R.ctx = c;
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
  // glow behind the hero in its colour
  const hy = 500, hr = 190, g = c.createRadialGradient(cx, hy, 0, cx, hy, hr * 2.2);
  g.addColorStop(0, rgba(hero.col, .2)); g.addColorStop(1, rgba(hero.col, 0)); c.fillStyle = g; c.fillRect(0, hy - hr * 2.2, W, hr * 4.4);
  // dust
  let s = day.seed; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 160; i++) { const z = r(); c.fillStyle = rgba(mix(TI.col, COL.wht, .4), .05 + z * .25); c.fillRect(r() * W, r() * H, 1.5 + z * 3, 1.5 + z * 3); }
  c.globalCompositeOperation = 'lighter'; c.lineCap = 'round'; c.lineJoin = 'round';
  R.LW = 2.2; drawSpecies(hero, cx, hy, hr, 1.3, -PI / 2, 3, 1);
  // the day's 14 species, two rows of 7, lit up to where the run got
  const per = 7, cell = 128, fr = 34, x0 = cx - cell * per / 2 + cell / 2, y0 = 1070, rowH = 120;
  R.LW = 1.4;
  for (let row = 0; row < 2; row++) {
    const a = x0, b = x0 + cell * (per - 1), y = y0 + row * rowH;
    c.strokeStyle = rgba(COL.wht, .1); c.lineWidth = 2; c.beginPath(); c.moveTo(a, y); c.lineTo(b, y); c.stroke();
    const last = Math.min(per, n - row * per) - 1;
    if (last >= 0) { c.strokeStyle = rgba(COL.wht, .4); c.lineWidth = 3; c.beginPath(); c.moveTo(a, y); c.lineTo(x0 + cell * last, y); c.stroke(); }
  }
  for (let i = 0; i < NT; i++) {
    const x = x0 + cell * (i % per), y = y0 + ((i / per) | 0) * rowH, on = i < n;
    if (on) { const gg = c.createRadialGradient(x, y, 0, x, y, fr * 2.3); gg.addColorStop(0, rgba(sp[i].col, .22)); gg.addColorStop(1, rgba(sp[i].col, 0)); c.fillStyle = gg; c.fillRect(x - fr * 2.3, y - fr * 2.3, fr * 4.6, fr * 4.6); }
    drawSpecies(sp[i], x, y, fr, 1 + i * 1.3, -PI / 2, i, on ? 1 : .2, on ? null : COL.wht, on ? 0 : .85);
  }
  { const e = n - 1, x = x0 + cell * (e % per), y = y0 + ((e / per) | 0) * rowH; c.strokeStyle = rgba(COL.wht, .8); c.lineWidth = 3; c.beginPath(); c.arc(x, y, fr * 1.55, 0, TAU); c.stroke(); }
  // a cheap bloom: the lines, shrunk to 1/8 and laid back on top
  c.globalCompositeOperation = 'source-over';
  const sm = document.createElement('canvas'); sm.width = W / 8; sm.height = H / 8;
  const sc = sm.getContext('2d'); sc.imageSmoothingEnabled = true; sc.drawImage(cv, 0, 0, sm.width, sm.height);
  c.globalCompositeOperation = 'lighter'; c.imageSmoothingEnabled = true; c.globalAlpha = .7; c.drawImage(sm, 0, 0, W, H); c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  R.ctx = saved.ctx; R.LW = saved.LW;
  // ---- type
  const ls = (px) => { if (c.letterSpacing !== undefined) c.letterSpacing = `${px}px`; };
  const cap = (t, x, y, a, size, align = 'center') => { c.font = `500 ${size}px ${SANS}`; c.textAlign = align; c.fillStyle = rgba(COL.wht, a); const p = Math.round(size * .32); ls(p); c.fillText(t, x + (align === 'center' ? p / 2 : 0), y); ls(0); };
  c.textBaseline = 'middle';
  // wordmark
  c.save(); c.font = `300 76px ${SANS}`; c.textAlign = 'center'; ls(23); c.shadowColor = rgba(TI.col, .6); c.shadowBlur = 38; c.fillStyle = '#fff'; c.fillText('SCALAR', cx + 11, 116); ls(0); c.restore();
  cap(`DAILY  #${day.n}  ·  ${day.long}`, cx, 186, .62, 24);
  // the hero's name and scale
  c.font = `italic 300 34px ${SANS}`; c.textAlign = 'center'; c.fillStyle = rgba(mix(hero.col, COL.wht, .55), 1); c.fillText(hero.name.charAt(0) + hero.name.slice(1).toLowerCase(), cx, 740);
  // score
  cap('SCORE', cx, 812, .45, 22);
  c.font = `300 132px ${SANS}`; c.textAlign = 'center'; c.fillStyle = '#fff'; if (c.fontVariantNumeric !== undefined) c.fontVariantNumeric = 'tabular-nums'; c.fillText(fmt(rc.score), cx, 892);
  cap(`REACHED  ${TI.name}  ·  ${n} / ${NT}${beyond(rc) ? `  +${beyond(rc)}` : ''}  ·  ${fmtT(rc.time)}`, cx, 976, .72, 24);
  // footer
  cap(streak > 1 ? `STREAK  ${streak}` : 'DAILY UNIVERSE', 72, H - 64, .5, 20, 'left');
  cap(SHARE_URL.replace(/^https:\/\//, '').replace(/\/$/, ''), W - 72, H - 64, .35, 20, 'right');
  return cv;
}

// OUTRUN voices (2026-12-03, Bob picked the Outrun sound world; plan: ../plans/sound-overhaul-outrun.md).
// One 1984 studio: wide detuned-saw chords, an octave bass, a gated snare, a gliding saw lead, FM bells and electric piano.
// The expensive parts (a chord is 4 notes × 7 saws) are rendered once into buffers on an OfflineAudioContext when a
// scale loads (renderChords, renderKit) and played back as buffers; only the bass, lead and FM plucks run live.
const mtof = m => 440 * 2 ** ((m - 69) / 12);
const OAC = typeof OfflineAudioContext !== 'undefined' ? OfflineAudioContext : (typeof webkitOfflineAudioContext !== 'undefined' ? webkitOfflineAudioContext : null);

// a chord of detuned saws spread across the stereo field, through a lowpass, with a soft attack and release
function sawChord(c, out, notes, dur, o) {
  const f = c.createBiquadFilter(), a = c.createGain(), n = o.voices || 7, sp = o.spread || 16, rel = o.rel ?? .35;
  f.type = 'lowpass'; f.frequency.value = o.cut || 5200; f.Q.value = .6;
  a.gain.setValueAtTime(0, 0); a.gain.linearRampToValueAtTime(o.g || .1, o.att ?? .03); a.gain.setValueAtTime(o.g || .1, dur); a.gain.setTargetAtTime(0, dur, rel);
  notes.forEach((m, j) => {
    for (let k = 0; k < n; k++) {
      const os = c.createOscillator(), p = c.createStereoPanner(), x = n > 1 ? k / (n - 1) * 2 - 1 : 0;
      os.type = 'sawtooth'; os.frequency.value = mtof(m); os.detune.value = x * sp + ((j * 7 + k * 13) % 5 - 2);   // fixed tiny offsets: the same chord every render
      p.pan.value = x * (o.width ?? .85);
      os.connect(p); p.connect(f); os.start(0, ((j * 3 + k * 5) % 11) / 11 / mtof(m)); os.stop(dur + rel * 6);
    }
  });
  f.connect(a); a.connect(out);
}
// render chords (arrays of MIDI notes), each `dur` seconds long plus its release, into stereo buffers
export function renderChords(sr, chords, dur, o = {}) {
  if (!OAC) return Promise.resolve(chords.map(() => null));
  return Promise.all(chords.map(notes => {
    const c = new OAC(2, Math.ceil(sr * (dur + (o.rel ?? .35) * 6 + .05)), sr);
    sawChord(c, c.destination, notes, dur, o);
    return c.startRendering();
  }));
}
// the drum machine, rendered once: a gated snare (the reverb cut dead after a quarter second), three toms, the kick's click
export function renderKit(sr) {
  if (!OAC) return Promise.resolve({});
  const noise = c => { const b = c.createBuffer(1, c.sampleRate | 0, c.sampleRate), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; return b; };
  const irBuf = (c, len, dec) => { const b = c.createBuffer(2, c.sampleRate * len | 0, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / c.sampleRate * dec); } return b; };
  const snare = () => {
    const c = new OAC(2, sr * .55 | 0, sr), n = c.createBufferSource(), bp = c.createBiquadFilter(), e = c.createGain(), b = c.createOscillator(), be = c.createGain(), mix = c.createGain();
    n.buffer = noise(c); bp.type = 'bandpass'; bp.frequency.value = 1900; bp.Q.value = .7;
    e.gain.setValueAtTime(.8, 0); e.gain.exponentialRampToValueAtTime(.001, .2);
    b.type = 'triangle'; b.frequency.setValueAtTime(230, 0); b.frequency.exponentialRampToValueAtTime(170, .08); be.gain.setValueAtTime(.7, 0); be.gain.exponentialRampToValueAtTime(.001, .12);
    n.connect(bp); bp.connect(e); e.connect(mix); b.connect(be); be.connect(mix); mix.connect(c.destination);
    const cv = c.createConvolver(), gate = c.createGain(); cv.buffer = irBuf(c, .9, 2.5); gate.gain.setValueAtTime(1.5, 0); gate.gain.setValueAtTime(1.5, .24); gate.gain.linearRampToValueAtTime(0, .27);
    mix.connect(cv); cv.connect(gate); gate.connect(c.destination);
    n.start(0); n.stop(.3); b.start(0); b.stop(.15);
    return c.startRendering();
  };
  const tom = f => {
    const c = new OAC(2, sr * .5 | 0, sr), o = c.createOscillator(), e = c.createGain(), n = c.createBufferSource(), nf = c.createBiquadFilter(), ne = c.createGain();
    o.frequency.setValueAtTime(f * 1.7, 0); o.frequency.exponentialRampToValueAtTime(f, .09); e.gain.setValueAtTime(.9, 0); e.gain.exponentialRampToValueAtTime(.001, .45);
    n.buffer = noise(c); nf.type = 'bandpass'; nf.frequency.value = 1200; ne.gain.setValueAtTime(.25, 0); ne.gain.exponentialRampToValueAtTime(.001, .04);
    // a second partial a phone can play
    const o2 = c.createOscillator(), e2 = c.createGain(); o2.frequency.setValueAtTime(f * 3.4, 0); o2.frequency.exponentialRampToValueAtTime(f * 2.1, .09); e2.gain.setValueAtTime(.25, 0); e2.gain.exponentialRampToValueAtTime(.001, .2);
    o.connect(e); e.connect(c.destination); o2.connect(e2); e2.connect(c.destination); n.connect(nf); nf.connect(ne); ne.connect(c.destination);
    o.start(0); o.stop(.5); o2.start(0); o2.stop(.3); n.start(0); n.stop(.05);
    return c.startRendering();
  };
  // the kick's beater click: what a phone hears of an 808-style kick (laid over the score's own kick)
  const click = () => {
    const c = new OAC(1, sr * .06 | 0, sr), o = c.createOscillator(), e = c.createGain(), n = c.createBufferSource(), nf = c.createBiquadFilter(), ne = c.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(1400, 0); o.frequency.exponentialRampToValueAtTime(600, .02); e.gain.setValueAtTime(.8, 0); e.gain.exponentialRampToValueAtTime(.001, .035);
    n.buffer = noise(c); nf.type = 'bandpass'; nf.frequency.value = 3200; nf.Q.value = .8; ne.gain.setValueAtTime(.5, 0); ne.gain.exponentialRampToValueAtTime(.001, .012);
    o.connect(e); e.connect(c.destination); n.connect(nf); nf.connect(ne); ne.connect(c.destination);
    o.start(0); o.stop(.05); n.start(0); n.stop(.02);
    return c.startRendering();
  };
  return Promise.all([snare(), tom(196), tom(147), tom(110), click()]).then(([snareB, t1, t2, t3, cl]) => ({ snare: snareB, toms: [t1, t2, t3], click: cl }));
}
export function playBuf(ac, buf, out, t, g = 1, rate = 1, pan = 0) {
  if (!buf) return;
  const s = ac.createBufferSource(), e = ac.createGain(); s.buffer = buf; s.playbackRate.value = rate; e.gain.value = g;
  s.connect(e);
  if (pan) { const p = ac.createStereoPanner(); p.pan.value = pan; e.connect(p); p.connect(out); } else e.connect(out);
  s.start(t);
}
// render many short notes in one offline pass (one context is far cheaper than one per note), then cut them apart.
// notes: [{ key, len, play(ctx, out, t) }] → Map(key → mono AudioBuffer)
export function renderNotes(sr, notes) {
  const map = new Map();
  if (!OAC || !notes.length) return Promise.resolve(map);
  const slots = notes.map(x => Math.ceil(sr * x.len)), total = slots.reduce((a, b) => a + b, 0), c = new OAC(1, total, sr);
  let at = 0; notes.forEach((x, i) => { x.play(c, c.destination, at / sr); at += slots[i]; });
  return c.startRendering().then(buf => {
    const d = buf.getChannelData(0); let a = 0;
    notes.forEach((x, i) => { const b = new AudioBuffer({ length: slots[i], sampleRate: sr, numberOfChannels: 1 }), q = d.subarray(a, a + slots[i]); for (let j = 0, m = 64; j < m; j++) q[q.length - 1 - j] *= j / m; b.copyToChannel(q, 0); map.set(x.key, b); a += slots[i]; });
    return map;
  });
}
// the octave bass: a saw through a resonant lowpass that snaps shut, a sine an octave under it
export function bassNote(ac, out, t, m, dur, o = {}) {
  const os = ac.createOscillator(), f = ac.createBiquadFilter(), a = ac.createGain(), sub = ac.createOscillator(), sg = ac.createGain(), cut = o.cut || 600;
  os.type = o.w || 'sawtooth'; os.frequency.value = mtof(m); f.type = 'lowpass'; f.Q.value = o.q || 3;
  f.frequency.setValueAtTime(cut * (o.env || 4), t); f.frequency.setTargetAtTime(cut, t + .003, o.envT || .06);
  a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(o.g || .15, t + .004); a.gain.setTargetAtTime((o.g || .15) * .7, t + .004, .1);
  a.gain.setValueAtTime((o.g || .15) * .7, t + dur); a.gain.setTargetAtTime(0, t + dur, .03);
  sub.type = 'sine'; sub.frequency.value = mtof(m - 12); sg.gain.value = o.sub ?? .45;
  os.connect(f); f.connect(a); sub.connect(sg); sg.connect(a); a.connect(out);
  os.start(t); sub.start(t); os.stop(t + dur + .25); sub.stop(t + dur + .25);
}
// the lead: two saws a few cents apart (or a saw and a square), gliding from the last note, with a vibrato that comes in
export function leadNote(ac, out, t, m, dur, o = {}, prev = null) {
  // o.lfo: a shared, always-running vibrato oscillator (the studio's), so a note costs two oscillators, not three
  const f = ac.createBiquadFilter(), a = ac.createGain(), vib = o.lfo || ac.createOscillator(), vg = ac.createGain(), g = o.g || .05, rel = o.rel || .15;
  f.type = 'lowpass'; f.frequency.value = o.cut || 3400; f.Q.value = o.q || 1;
  if (!o.lfo) vib.frequency.value = 5.4; vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(o.vib ?? 14, t + Math.min(dur, .45)); vib.connect(vg);
  a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + (o.att || .012)); a.gain.setTargetAtTime(g * .85, t + .02, .2);
  a.gain.setValueAtTime(g * .85, t + dur); a.gain.setTargetAtTime(0, t + dur, rel);
  [-(o.det || 7), o.det || 7].forEach((d, k) => {
    const os = ac.createOscillator(); os.type = k && o.w2 ? o.w2 : (o.w || 'sawtooth'); os.detune.value = d;
    if (prev != null && o.glide && prev !== m) { os.frequency.setValueAtTime(mtof(prev), t); os.frequency.exponentialRampToValueAtTime(mtof(m), t + o.glide); } else os.frequency.value = mtof(m);
    vg.connect(os.detune); os.connect(f); os.start(t); os.stop(t + dur + rel * 6);
  });
  if (!o.lfo) { vib.start(t); vib.stop(t + dur + rel * 6); } else setTimeout(() => { try { vib.disconnect(vg); } catch (e) {} }, (dur + rel * 6 + 1) * 1000);
  f.connect(a); a.connect(out);
}
// FM: an electric piano (ratio 1) or a bell (ratio 3.5): two oscillators, the modulation dying away
export function fmNote(ac, out, t, m, o = {}) {
  const car = ac.createOscillator(), mod = ac.createOscillator(), mg = ac.createGain(), a = ac.createGain(), f = mtof(m), len = o.len || .3;
  car.frequency.value = f; mod.frequency.value = f * (o.ratio || 1);
  mg.gain.setValueAtTime(f * (o.index ?? 1.5), t); mg.gain.setTargetAtTime(f * (o.indexEnd ?? .2), t, o.modT || .12);
  a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(o.g || .03, t + .003); a.gain.setTargetAtTime(0, t + .003, len);
  mod.connect(mg); mg.connect(car.frequency); car.connect(a);
  if (o.pan) { const p = ac.createStereoPanner(); p.pan.value = o.pan; a.connect(p); p.connect(out); } else a.connect(out);
  car.start(t); mod.start(t); car.stop(t + len * 6 + .05); mod.stop(t + len * 6 + .05);
}

// The bell (2026-12-03, Bob: "lets make our bells something better"; of five on a listening page, the old FM plink and
// four new ones, he picked "glass. replace all"). Everything the game plays on a bell goes through here: food (the
// scale's tune), the theme's head, the shards of a breaking weak point, warp, the kill and the landing.
// The 80s FM bell: two FM pairs a few cents apart, one left and one right, so it shimmers; the strike is bright and
// clears in under a tenth of a second to a long, pure ring. A scale's own food settings still colour it: `len` is how
// long it rings (2.2 × as long as the old plink did), `index` how bright the strike is, `ratio` its overtone.
// BELL_G: its level against the old bell, set so the same tune alone measures the same (LUFS, CELL and SWARM).
// Returns { cut(at) }: stop this note early with a short fade (music.js caps how many food notes ring at once).
const BELL_G = .65;
export function bellNote(ac, out, t, m, o = {}) {
  const f = mtof(m), len = o.len || .3, g = (o.g || .03) * BELL_G * .62, R = o.ratio || 3.5, tc = len * 2.2, att = .003;
  const br = Math.min(1.6, Math.max(.5, (o.index ?? 1.5) / 1.5)), t1 = t + att + tc * 3.6, end = t1 + tc * .8, nodes = [];
  for (const sd of [-1, 1]) {
    const car = ac.createOscillator(), mod = ac.createOscillator(), mg = ac.createGain(), a = ac.createGain(), p = ac.createStereoPanner();
    car.frequency.value = f * (1 + sd * .0016); mod.frequency.value = f * R * (1 + sd * .0016);
    mg.gain.setValueAtTime(f * 1.9 * br, t); mg.gain.setTargetAtTime(f * .12, t, .07 + len * .12);
    // rings down by itself; from 31 dB under the strike a straight fade to nothing, so the note ends and frees its oscillators
    a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + att); a.gain.setTargetAtTime(0, t + att, tc);
    a.gain.setValueAtTime(g * Math.exp(-3.6), t1); a.gain.linearRampToValueAtTime(0, end);
    p.pan.value = Math.max(-1, Math.min(1, (o.pan || 0) + sd * .45));
    mod.connect(mg); mg.connect(car.frequency); car.connect(a); a.connect(p); p.connect(out);
    car.start(t); mod.start(t); car.stop(end + .02); mod.stop(end + .02); nodes.push([car, mod, a]);
  }
  return { end, cut(at) { if (at >= end - .08) return; for (const [car, mod, a] of nodes) { try { a.gain.cancelScheduledValues(at); a.gain.setTargetAtTime(0, at, .02); car.stop(at + .15); mod.stop(at + .15); } catch (e) {} } } };
}

// Lead-synth voices for the bell notes (2026-12-04, Bob: "can we do something with the glass bells. lead synth?").
// The same calls as bellNote (food's tune, the theme's head, shards, warp, kill, landing) and the same { end, cut }.
//   lead   a plain mono saw lead: two saws 3 cents apart, a small filter dip after the strike. No sub, no vibrato,
//          no glide (Bob, the same day: "the lead is getting too fancy"). Food still plays it one note at a time.
//   pluck  a synth pluck: two wide saws, the filter snapping shut, no sustain; a quick bright note, stereo spread.
//   square a square lead: a square and a quieter square an octave up, softly filtered, held with a vibrato.
// SYN_G: each voice's level against the glass bell, set on test/lead.html (the same tune alone, equal RMS).
export const SYN_G = { lead: .66, pluck: .95, square: .44 };
export function synthNote(ac, out, t, m, kind, o = {}) {
  const f0 = mtof(m), g = (o.g || .03) * (SYN_G[kind] ?? .3) * (o.gk ?? 1), dur = o.dur ?? Math.min(.55, Math.max(.18, (o.len || .3) * 1.4));
  const pk = kind === 'pluck', rel = pk ? .05 : .14, end = t + dur + rel * 5, nodes = [];
  const flt = ac.createBiquadFilter(), a = ac.createGain(), p = ac.createStereoPanner();
  flt.type = 'lowpass'; flt.Q.value = pk ? 3 : 1;
  const top = Math.min(9000, f0 * (pk ? 14 : kind === 'lead' ? 4.5 : 5)), low = Math.min(5000, f0 * (pk ? 2 : 3));
  flt.frequency.setValueAtTime(top, t); flt.frequency.setTargetAtTime(low, t + .005, pk ? .06 : .12);
  a.gain.setValueAtTime(0, t); a.gain.linearRampToValueAtTime(g, t + (pk ? .002 : .006));
  if (pk) a.gain.setTargetAtTime(0, t + .002, .11 + (o.len || .3) * .25);
  else { a.gain.setTargetAtTime(g * .72, t + .01, .12); a.gain.setValueAtTime(g * .72, t + dur); a.gain.setTargetAtTime(0, t + dur, rel); }
  p.pan.value = Math.max(-1, Math.min(1, o.pan || 0));
  const vg = ac.createGain(); vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(pk || kind === 'lead' ? 0 : 12, t + Math.min(dur, .35));
  if (o.lfo) o.lfo.connect(vg);
  const glide = 0;   // no glide (2026-12-04, Bob: the lead was getting too fancy)
  const osc = (type, ratio, det, lvl) => {
    const os = ac.createOscillator(), og = ac.createGain(); os.type = type; os.detune.value = det; og.gain.value = lvl;
    if (glide) { os.frequency.setValueAtTime(mtof(o.prev) * ratio, t); os.frequency.exponentialRampToValueAtTime(f0 * ratio, t + glide); } else os.frequency.value = f0 * ratio;
    vg.connect(os.detune); os.connect(og); og.connect(flt); os.start(t); os.stop(end + .05); nodes.push(os);
  };
  if (kind === 'square') { osc('square', 1, 0, 1); osc('square', 2, 4, .28); }
  else { osc('sawtooth', 1, pk ? -11 : -3, 1); osc('sawtooth', 1, pk ? 11 : 3, 1); }
  flt.connect(a); a.connect(p); p.connect(out);
  const fin = end + .1; setTimeout(() => { try { if (o.lfo) o.lfo.disconnect(vg); } catch (e) {} }, Math.max(0, (fin - ac.currentTime) * 1000 + 500));
  return { end, cut(at) { if (at >= end - .05) return; try { a.gain.cancelScheduledValues(at); a.gain.setTargetAtTime(0, at, pk ? .01 : .025); for (const os of nodes) os.stop(at + .15); } catch (e) {} } };
}

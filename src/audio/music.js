// Generative score plus every sound effect.
// Each scale has its own tempo, pad, arpeggio, bass and texture (SCALES below); changing scale
// crossfades the pad. On top of that: a boss layer (kick + bass ostinato) while a boss is alive,
// a 1-bar stinger when you outgrow a hunter, a short one when a boss dies, and the whole score
// moves up a whole step (and a little faster) per loop.
// ------------------------------------------------------------------ generative music
export const Mus = (() => {
  let ac = null, offline = false, master, send, musG, sfxG, cur, bossG, bossF, voice = null;
  let mOn = true, sOn = true, nextT = 0, step = 0, tier = 0, loopN = 1, key = 0, inten = 0, danger = 0;
  let noiseBuf = null, windBuf = null, kickBuf = null, pat = [], bossOn = false, bossLive = false, lastSet = -9, stingUntil = 0;
  const _ = null, SCALE = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22];
  const mtof = m => 440 * 2 ** ((m - 69) / 12);
  const MODE = {
    minPent: [0, 3, 5, 7, 10], majPent: [0, 2, 4, 7, 9], sus: [0, 2, 5, 7, 9], dorian: [0, 2, 3, 5, 7, 9, 10], aeol: [0, 2, 3, 5, 7, 8, 10],
    phryg: [0, 1, 3, 5, 7, 8, 10], harm: [0, 2, 3, 5, 7, 8, 11], lyd: [0, 2, 4, 6, 7, 9, 11], mixo: [0, 2, 4, 5, 7, 9, 10], whole: [0, 2, 4, 6, 8, 10],
  };
  // One row per scale (TIERS order). bpm: tempo. mode: notes the arp and ostinato use. prog: bar roots (4 bars).
  // pad: 3 oscillators (w types, iv intervals, det detune) into a lowpass (cut + open × intensity, q),
  //      g level, lfo [rate, depth] on the cutoff, wind [freq, Q, gain, rate, depth] adds a swelling noise band.
  // arp: w type, oct register, dens/up (chance per step, base and with intensity), dur (in 16th steps), g level,
  //      style (how notes are picked), every (only every n steps), len (polymeter), slide (pitch ratio), att, cut.
  // bass: shape (16 steps, semitones or _ for rest), dur in steps. tex: extra texture. hat: intensity hats.
  // Oscillators per step stay around today's budget: every voice here is one oscillator per note.
  const SCALES = [
    { name: 'QUARK', root: 45, bpm: 140, mode: MODE.minPent, prog: [0, 0, 5, -2], tex: 'click', hat: true,      // fast, clicky triangles
      pad: { w: ['triangle', 'triangle', 'square'], iv: [0, 12, 19], det: [-6, 6, 0], cut: 700, open: 2600, q: 2, g: .55 },
      arp: { w: 'triangle', oct: 2, dens: .3, up: .45, dur: .9, g: .05, style: 'pp' },
      bass: { w: 'triangle', shape: [0, _, _, _, _, _, 12, _, 0, _, _, _, 7, _, _, _], dur: 1.5, g: .13 } },
    { name: 'NUCLEUS', root: 47, bpm: 128, mode: MODE.aeol, prog: [0, -4, 3, -2], tex: _, hat: true,             // pulsing, bound
      pad: { w: ['square', 'square', 'sawtooth'], iv: [0, 7, 12], det: [-10, 10, 0], cut: 420, open: 1800, q: 6, g: .5 },
      arp: { w: 'square', oct: 1, dens: .45, up: .4, dur: 1.2, g: .035, style: 'oct', every: 2, cut: 2600 },
      bass: { w: 'sine', shape: [0, _, 0, _, 0, _, 0, _, 0, _, 0, _, 0, _, 12, _], dur: 1.1, g: .13 } },
    { name: 'ATOM', root: 43, bpm: 118, mode: MODE.lyd, prog: [0, 2, 0, -3], tex: _, hat: false,                 // orbiting sine bells
      pad: { w: ['sine', 'triangle', 'sine'], iv: [0, 7, 16], det: [0, 4, -4], cut: 1200, open: 2400, q: 1, g: .8 },
      arp: { w: 'sine', oct: 2, dens: .45, up: .4, dur: 3, g: .05, style: 'pp' },
      bass: { w: 'sine', shape: [0, _, _, _, _, _, _, _, 7, _, _, _, _, _, _, _], dur: 6, g: .15 } },
    { name: 'PROTEIN', root: 48, bpm: 110, mode: MODE.dorian, prog: [0, -2, -4, -2], tex: _, hat: true,           // folding 3-against-4
      pad: { w: ['sawtooth', 'sawtooth', 'triangle'], iv: [0, 10, 15], det: [-8, 8, 0], cut: 500, open: 2000, q: 4, g: .55 },
      arp: { w: 'triangle', oct: 1, dens: .5, up: .4, dur: 1.5, g: .05, style: 'fold', len: 12 },
      bass: { w: 'triangle', shape: [0, _, _, 0, _, _, 7, _, _, 0, _, _, 10, _, _, _], dur: 1.6, g: .13 } },
    { name: 'CELL', root: 50, bpm: 96, mode: MODE.sus, prog: [0, 5, -3, 2], tex: 'bubble', hat: false, swing: .18, // wet, bubbly
      pad: { w: ['sine', 'triangle', 'sine'], iv: [0, 7, 14], det: [-5, 5, 12], cut: 600, open: 1600, q: 8, g: .75, lfo: [.35, 300] },
      arp: { w: 'sine', oct: 2, dens: .32, up: .35, dur: 2, g: .05, style: 'rand', slide: 1.5 },
      bass: { w: 'sine', shape: [0, _, _, _, _, _, _, _, 0, _, _, 7, _, _, _, _], dur: 3, g: .16, slide: .8 } },
    { name: 'XENOBOT', root: 46, bpm: 108, mode: MODE.whole, prog: [0, 0, -2, 2], tex: 'click', hat: true,        // mechanical, 7-step motor
      pad: { w: ['square', 'sawtooth', 'square'], iv: [0, 6, 12], det: [-3, 3, 0], cut: 350, open: 1400, q: 10, g: .5 },
      arp: { w: 'square', oct: 1, dens: .45, up: .35, dur: .8, g: .035, style: 'up', len: 7, cut: 2200 },
      bass: { w: 'sawtooth', shape: [0, _, 0, _, _, _, _, 0, _, _, 0, _, 6, _, _, _], dur: .8, g: .08 } },
    { name: 'SWARM', root: 52, bpm: 124, mode: MODE.minPent, prog: [0, -5, -2, -7], tex: _, hat: true,          // buzzing saws
      pad: { w: ['sawtooth', 'sawtooth', 'sawtooth'], iv: [0, 0, 12], det: [-22, 22, 7], cut: 900, open: 2200, q: 3, g: .65, lfo: [6, 120] },
      arp: { w: 'sawtooth', oct: 2, dens: .38, up: .35, dur: .5, g: .032, style: 'rand', cut: 3500 },
      bass: { w: 'triangle', shape: [0, _, _, 0, _, _, 0, _, 0, _, _, 0, _, _, 7, _], dur: 1, g: .12 } },
    { name: 'ORGANISM', root: 41, bpm: 100, mode: MODE.majPent, prog: [0, 5, -3, -5], tex: _, hat: true, swing: .12, // warm, walking
      pad: { w: ['triangle', 'triangle', 'sine'], iv: [0, 7, 16], det: [-6, 6, 0], cut: 800, open: 1800, q: 2, g: .8 },
      arp: { w: 'triangle', oct: 1, dens: .4, up: .4, dur: 2, g: .05, style: 'walk' },
      bass: { w: 'triangle', shape: [0, _, _, _, 4, _, _, _, 7, _, _, _, 9, _, 7, _], dur: 3, g: .15 } },
    { name: 'LATTICE', root: 44, bpm: 114, mode: MODE.lyd, prog: [0, 0, -5, 2], tex: _, hat: false,              // crystalline pings in 3s
      pad: { w: ['sine', 'sine', 'triangle'], iv: [12, 19, 26], det: [0, 3, -3], cut: 2400, open: 3000, q: 1, g: .5 },
      arp: { w: 'sine', oct: 3, dens: .6, up: .35, dur: 4, g: .035, style: 'up', every: 3 },
      bass: { w: 'triangle', shape: [0, _, _, _, _, _, _, _, _, _, _, _, -5, _, _, _], dur: 6, g: .13 } },
    { name: 'SERPENT', root: 43, bpm: 90, mode: MODE.phryg, prog: [0, 1, 0, -2], tex: _, hat: true,               // slithering minor
      pad: { w: ['sawtooth', 'sawtooth', 'sine'], iv: [0, 3, 7], det: [-12, 12, 0], cut: 380, open: 1500, q: 7, g: .6, lfo: [.15, 200] },
      arp: { w: 'sawtooth', oct: 1, dens: .38, up: .35, dur: 3, g: .032, style: 'snake', slide: .94, cut: 1800 },
      bass: { w: 'triangle', shape: [0, _, _, 1, _, _, 0, _, _, _, -2, _, _, _, _, _], dur: 3, g: .15, slide: .94 } },
    { name: 'VORTEX', root: 38, bpm: 98, mode: MODE.aeol, prog: [0, -2, -4, -5], tex: 'gust', hat: false,         // windy noise swells
      pad: { w: ['sine', 'triangle', 'sine'], iv: [0, 7, 12], det: [0, 5, -5], cut: 500, open: 1400, q: 3, g: .55, wind: [900, 2.5, .5, .07, 700] },
      arp: { w: 'triangle', oct: 2, dens: .22, up: .35, dur: 2, g: .045, style: 'rand', every: 2, slide: 1.12 },
      bass: { w: 'sine', shape: [0, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _], dur: 12, g: .17 } },
    { name: 'PLANET', root: 40, bpm: 84, mode: MODE.aeol, prog: [0, 0, -4, -2], tex: _, hat: true,               // heavy, geological
      pad: { w: ['sawtooth', 'triangle', 'triangle'], iv: [0, 7, 12], det: [-6, 0, 6], cut: 300, open: 1200, q: 4, g: .75 },
      arp: { w: 'sine', oct: 1, dens: .3, up: .4, dur: 3, g: .065, style: 'walk', every: 2 },
      bass: { w: 'triangle', shape: [0, _, _, _, _, _, 0, _, _, _, _, _, -5, _, _, _], dur: 4, g: .18 } },
    { name: 'STAR', root: 49, bpm: 74, mode: MODE.mixo, prog: [0, -5, -3, 2], tex: _, hat: false,                 // slow, wide saws
      pad: { w: ['sawtooth', 'sawtooth', 'sawtooth'], iv: [0, 7, 12], det: [-20, 0, 20], cut: 600, open: 3000, q: 1.5, g: .85, glide: .8 },
      arp: { w: 'sawtooth', oct: 1, dens: .3, up: .35, dur: 6, g: .036, style: 'up', every: 2, att: .15, cut: 2400 },
      bass: { w: 'sawtooth', shape: [0, _, _, _, _, _, _, _, 0, _, _, _, _, _, _, _], dur: 7, g: .07, att: .08 } },
    { name: 'GALAXY', root: 44, bpm: 62, mode: MODE.lyd, prog: [0, 4, -3, 2], tex: 'sparkle', hat: false,          // very slow, glassy
      pad: { w: ['sine', 'triangle', 'sine'], iv: [12, 19, 28], det: [0, 4, -4], cut: 2000, open: 1500, q: .7, g: .7, lfo: [.1, 600], glide: 1.5, fade: 1.5 },
      arp: { w: 'sine', oct: 3, dens: .25, up: .3, dur: 8, g: .035, style: 'rand', every: 2, att: .02 },
      bass: { w: 'sine', shape: [0, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _], dur: 14, g: .15, att: .3 } },
  ];
  const S = () => SCALES[tier];
  const shift = () => ((loopN - 1) * 2) % 12;                                    // one whole step up per loop
  const base = () => S().root + shift() + key;                                   // the tonic right now
  const spb = () => 60 / (S().bpm * (1 + .04 * Math.min(loopN - 1, 5))) / 4;     // one 16th; loops run a bit faster
  function setPattern() { let s = tier * 7919 + 13; const r = () => (s = (s * 9301 + 49297) % 233280) / 233280; pat = Array.from({ length: 16 }, () => r()); }
  // iPhone audio rules:
  //  - an AudioContext starts 'suspended' unless resume() runs inside a real tap. iOS only
  //    counts pointerup / touchend / click as a tap, not pointerdown, which is where the game
  //    first asks for sound. So every tap re-checks and resumes.
  //  - after a call, Siri, an alarm or the app going to the background the context is
  //    'interrupted' and stays silent until resumed from another tap.
  //  - Web Audio follows the silent switch by default. 'playback' makes the game audible like
  //    any other game (it also pauses other apps' music while SCALAR plays).
  function unlock() {
    if (offline) return;
    init(); if (!ac) return;
    if (ac.state !== 'running' && document.visibilityState === 'visible') ac.resume().catch(() => {});
    if (!unlocked) {   // a one-sample silent buffer started inside the tap fully opens audio on older iOS
      unlocked = true;
      try { const b = ac.createBufferSource(); b.buffer = ac.createBuffer(1, 1, ac.sampleRate); b.connect(ac.destination); b.start(0); } catch (e) {}
    }
  }
  let unlocked = false;
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
  for (const ev of ['pointerup', 'touchend', 'click', 'keydown']) addEventListener(ev, unlock, true);
  document.addEventListener('visibilitychange', () => {
    if (!ac || offline) return;
    if (document.visibilityState === 'hidden') ac.suspend().catch(() => {});   // no drone from the background
    else { ac.resume().catch(() => {}); nextT = 0; }                          // and pick the beat up cleanly
  });
  // stop one sound from stacking on itself: rapid fire would otherwise start dozens of
  // oscillators a second, which crackles and clips on a phone
  const lastHit = {};
  function gate(name, gap) { if (!ac || (!offline && ac.state !== 'running')) return false; const t = ac.currentTime; if (t - (lastHit[name] || -9) < gap) return false; lastHit[name] = t; return true; }
  const now = () => ac.currentTime + .01;   // a hair ahead, so envelopes never start in the past (clicks)
  function init() {
    if (ac) return;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      ac.onstatechange = () => { if (ac.state === 'running') nextT = 0; };
      build();
      setInterval(() => { if (!offline) sched(); }, 25);
    } catch (e) { ac = null; }
  }
  function build() {
    master = ac.createGain(); master.gain.value = .55;
    musG = ac.createGain(); sfxG = ac.createGain(); musG.connect(master); sfxG.connect(master); musG.gain.value = mOn ? 1 : 0; sfxG.gain.value = sOn ? 1 : 0; cur = sfxG;
    const comp = ac.createDynamicsCompressor(); master.connect(comp); comp.connect(ac.destination);
    const dly = ac.createDelay(1), fb = ac.createGain(), lp = ac.createBiquadFilter();
    dly.delayTime.value = .43; fb.gain.value = .34; lp.type = 'lowpass'; lp.frequency.value = 2200;
    send = ac.createGain(); send.gain.value = .35; send.connect(dly); dly.connect(lp); lp.connect(fb); fb.connect(dly); lp.connect(master);
    // boss layer: kick + filtered saw ostinato, faded in and out as one
    bossG = ac.createGain(); bossG.gain.value = 0; bossG.connect(musG);
    bossF = ac.createBiquadFilter(); bossF.type = 'lowpass'; bossF.frequency.value = 600; bossF.Q.value = 6; bossF.connect(bossG);
    const sr = ac.sampleRate;
    noiseBuf = ac.createBuffer(1, sr * .5, sr); let d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    windBuf = ac.createBuffer(1, sr * 3, sr); d = windBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // the kick is rendered once into a buffer: no oscillator per beat
    kickBuf = ac.createBuffer(1, sr * .4, sr); d = kickBuf.getChannelData(0);
    for (let i = 0, ph = 0; i < d.length; i++) { const t = i / sr; ph += 2 * Math.PI * (44 + 120 * Math.exp(-t * 28)) / sr; d[i] = Math.sin(ph) * Math.exp(-t * 8) + (Math.random() * 2 - 1) * Math.exp(-t * 400) * .25; }
    setPattern(); voice = makeVoice(tier); nextT = ac.currentTime + .1;
  }
  // a voice = one scale's pad (+ wind) and the filter its arpeggio plays through, behind one crossfade gain
  function makeVoice(i) {
    const sp = SCALES[i], P = sp.pad, root = sp.root + shift() + sp.prog[0];
    const vg = ac.createGain(); vg.gain.value = 0; vg.connect(musG);
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = P.cut; f.Q.value = P.q;
    const pg = ac.createGain(); pg.gain.value = P.g * .07; f.connect(pg); pg.connect(vg);
    const arp = ac.createBiquadFilter(); arp.type = 'lowpass'; arp.frequency.value = sp.arp.cut || 8000; arp.Q.value = .7; arp.connect(vg);
    const oscs = P.w.map((w, k) => { const o = ac.createOscillator(); o.type = w; o.detune.value = P.det[k]; o.frequency.value = mtof(root + P.iv[k]); o.connect(f); o.start(); return o; });
    const srcs = oscs.slice();
    const lfo = (rate, depth, param) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = rate; g.gain.value = depth; o.connect(g); g.connect(param); o.start(); srcs.push(o); };
    if (P.lfo) lfo(P.lfo[0], P.lfo[1], f.frequency);
    if (P.wind) {
      const [fr, q, gn, rate, depth] = P.wind, n = ac.createBufferSource(), nf = ac.createBiquadFilter(), ng = ac.createGain();
      n.buffer = windBuf; n.loop = true; nf.type = 'bandpass'; nf.frequency.value = fr; nf.Q.value = q; ng.gain.value = gn * .1;
      n.connect(nf); nf.connect(ng); ng.connect(vg); n.start(); srcs.push(n);
      lfo(rate, depth, nf.frequency); lfo(rate * .7, gn * .08, ng.gain);
    }
    return { sp, vg, f, arp, oscs, srcs };
  }
  function swapVoice() {   // crossfade: the old pad fades out over ~1.5 s while the new one fades in (in sched)
    if (!ac) return;
    const t = ac.currentTime;
    if (voice) {
      const v = voice; v.vg.gain.cancelScheduledValues(t); v.vg.gain.setValueAtTime(v.vg.gain.value, t); v.vg.gain.setTargetAtTime(0, t, .5);
      v.srcs.forEach(o => { try { o.stop(t + 3); } catch (e) {} }); v.srcs[0].onended = () => v.vg.disconnect();
    }
    setPattern(); voice = makeVoice(tier); step = 0;
  }
  function pluck(f, t, dur, g, type = 'triangle', wet = true, slide = 0, att = .006, out = cur) {
    const o = ac.createOscillator(), e = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t + dur * .9);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + att); e.gain.exponentialRampToValueAtTime(.0001, t + Math.max(dur, att + .03));
    o.connect(e); e.connect(out); if (wet && ((cur === musG && mOn) || (cur === sfxG && sOn))) e.connect(send); o.start(t); o.stop(t + Math.max(dur, att + .03) + .05);
  }
  function noise(t, dur, g, freq = 7000, buf = noiseBuf) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), e = ac.createGain();
    s.buffer = buf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
    e.gain.setValueAtTime(g, t); e.gain.exponentialRampToValueAtTime(.0001, t + dur);
    s.connect(f); f.connect(e); e.connect(cur); s.start(t); s.stop(t + dur + .02);
  }
  function kick(t, g = 1, out = bossG) { const s = ac.createBufferSource(), e = ac.createGain(); s.buffer = kickBuf; e.gain.value = g; s.connect(e); e.connect(out); s.start(t); }
  // a noise band that swells up and back down over dur, filter sweeping with it (wind, risers)
  function swell(t, dur, g, f0, f1, peak = .5) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), e = ac.createGain();
    s.buffer = windBuf; s.loop = true; f.type = 'bandpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur * peak); f.frequency.exponentialRampToValueAtTime(f0, t + dur);
    e.gain.setValueAtTime(.0001, t); e.gain.exponentialRampToValueAtTime(g, t + dur * peak); e.gain.exponentialRampToValueAtTime(.0001, t + dur);
    s.connect(f); f.connect(e); e.connect(cur); s.start(t, Math.random() * 2); s.stop(t + dur + .05);
  }
  function pick(style, k, n, s, bar) {
    switch (style) {
      case 'up': return k % (n + 1);                                                       // runs up to the octave
      case 'pp': { const i = k % (2 * n); return i <= n ? i : 2 * n - i; }                 // up and back down
      case 'oct': return k % 2 ? n : (k % 8 === 7 ? 3 : 0);                                // root / octave pulses
      case 'fold': return (k % 3) * 2 + ((k / 3 | 0) % 4);                                 // 3-note cells that climb
      case 'snake': return Math.round(n / 2 * (1 + Math.sin(k * .55)));                    // a slow sine through the mode
      case 'rand': return Math.floor(pat[(s * 5 + 3) % 16] * (n + 3));
      default: return (s * 3 + bar * 2) % n;                                               // 'walk'
    }
  }
  function playStep(s, t) {
    cur = musG; try { playStep0(s, t); } finally { cur = sfxG; }
  }
  function playStep0(s, t) {
    const sp = S(), d = spb(), q = s % 16, bar = (s / 16 | 0) % 4, root = base() + sp.prog[bar], m = sp.mode, n = m.length;
    if (q === 0) voice.oscs.forEach((o, k) => o.frequency.setTargetAtTime(mtof(root + sp.pad.iv[k]), t, sp.pad.glide || .4));
    // bass (the boss ostinato takes its place)
    const B = sp.bass, bn = B.shape[q];
    if (!bossLive && bn !== null) pluck(mtof(root + 12 * (B.oct || 0) + bn), t, B.dur * d, B.g * (.6 + inten * .4), B.w, false, B.slide || 0, B.att, musG);
    // arpeggio, quiet while a stinger plays
    const A = sp.arp, ev = A.every || 1;
    if (t >= stingUntil && s % ev === 0 && pat[q] < A.dens + inten * A.up * (bossLive ? .4 : 1)) {   // thinner under the boss layer
      const idx = pick(A.style, A.len ? s % A.len : s / ev | 0, n, s, bar);
      pluck(mtof(root + 12 * A.oct + m[idx % n] + 12 * Math.floor(idx / n)), t, A.dur * d, A.g, A.w, true, A.slide || 0, A.att, voice.arp);
    }
    // texture
    switch (sp.tex) {
      case 'click': if (pat[(q + 3) % 16] < .55) noise(t, .014, .03 + inten * .025, 7000 + pat[q] * 5000); break;
      case 'bubble': if (q % 2 && pat[(q + 9) % 16] < .16 + inten * .2) pluck(mtof(root + 24 + m[(s * 7) % n]), t, .14, .03, 'sine', true, 2.4, .004, voice.arp); break;
      case 'gust': if (s % 32 === 8) swell(t, 20 * d, .05 + inten * .05, 300, 1800 + inten * 2000, .45); break;
      case 'sparkle': if (q % 4 === 3 && pat[(q + 5) % 16] < .2 + inten * .25) pluck(mtof(root + 48 + m[(s * 3) % n]), t, 1.4, .012, 'sine', true, 0, .004, voice.arp); break;
    }
    if (sp.hat && inten > .3 && q % 4 === 2) noise(t, .05, .028 * inten);
    if (sp.hat && inten > .65 && s % 2 === 1 && pat[(s + 5) % 16] < .5) noise(t, .03, .015, 9000);
    if (danger > .12 && (s % 8 === 0 || s % 8 === 2)) pluck(55, t, .28, .22 * danger, 'sine', false, 0, .006, musG);
    // boss: four-on-the-floor kick, offbeat hats and a saw ostinato (16ths on slow scales so it still drives)
    if (bossLive) {
      if (q % 4 === 0) kick(t, .65);
      if (q % 4 === 2) noise(t, .04, .03, 8000);
      const oe = sp.bpm < 95 ? 1 : 2;
      if (s % oe === 0) {
        const f5 = m.includes(7) ? 7 : m[3], o = [0, 0, 12, 0, f5, 0, m[n - 1], 12][(s / oe | 0) % 8];
        pluck(mtof(root + o), t, oe * d * .9, .075, 'sawtooth', false, 0, .004, bossF);
      }
    }
  }
  function sched() {
    if (!ac || !voice) return;
    if (!offline && ac.state !== 'running') return;
    const t = ac.currentTime, d = spb(), P = voice.sp.pad;
    // the boss layer plays only while the game keeps reporting in (Mus.set each frame), so pausing
    // or quitting to the title mid-fight lets it fade without any extra calls from the game
    bossLive = bossOn && t - lastSet < .6;
    // After a stall (background tab, suspended context, a slow frame) the clock has run ahead.
    // Catching up would fire every missed note at once as one loud burst: skip them instead.
    if (nextT < t) nextT = t + .05;
    while (nextT < t + .12) { playStep(step, nextT + (step % 2 ? (voice.sp.swing || 0) * d : 0)); nextT += d; step = (step + 1) % 64; }
    voice.f.frequency.setTargetAtTime(P.cut + inten * P.open * (1 - danger * .6), t, .3);
    voice.vg.gain.setTargetAtTime(1, t, P.fade || .6);
    bossG.gain.setTargetAtTime(bossLive ? .7 : 0, t, bossLive ? .15 : .5);
    bossF.frequency.setTargetAtTime(450 + inten * 1500, t, .2);
  }
  // stingers play on the sfx bus (they are feedback, audible with music off) and quiet the arp meanwhile
  function flipSting() {
    const sp = S(), d = Math.min(spb() * 2, .24), t0 = nextT > ac.currentTime ? nextT : now(), r = base() + 12, w = sp.arp.w === 'sine' ? 'triangle' : sp.arp.w;
    kick(t0, .8, cur);
    [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => pluck(mtof(r + n), t0 + i * d, d * 2.5, .05, w, true));
    swell(t0, d * 7.5, .045, 700, 3200, .93);
    const tc = t0 + d * 7; [12, 16, 19].forEach(n => pluck(mtof(r + n), tc, 1.6, .035, 'triangle', true, 0, .01));
    noise(tc, .7, .07, 5000); kick(tc, .7, cur);
    stingUntil = tc + .6;
  }
  function killSting() {
    const t0 = now(), d = Math.min(spb() * 2, .2), r = base();
    kick(t0, 1, cur); noise(t0, .9, .1, 2500);
    [0, 7, 12, 16].forEach(n => pluck(mtof(r + 12 + n), t0, .5, .04, 'sawtooth', true));
    [12, 19, 24].forEach(n => pluck(mtof(r + 12 + n), t0 + d, 1.2, .04, 'triangle', true, 0, .01));
    stingUntil = t0 + d + .8;
  }
  return {
    init, unlock, get on() { return mOn; },
    scales: SCALES, modes: MODE,   // the scale generator (src/gen/scales.js) appends a score per generated scale
    toggle() { this.setMusic(!mOn); },
    setMusic(v) { mOn = v; if (musG) musG.gain.setTargetAtTime(v ? 1 : 0, ac.currentTime, .05); },
    setSfx(v) { sOn = v; if (sfxG) sfxG.gain.setTargetAtTime(v ? 1 : 0, ac.currentTime, .05); },
    // new scale (and loop): crossfade to its voice. Same scale again (a reset after dying) keeps playing.
    setTier(i, lp = loopN) { const nt = i % SCALES.length, change = nt !== tier || lp !== loopN; tier = nt; loopN = Math.max(1, lp); key = 0; bossOn = false; if (change) swapVoice(); },
    setLoop(n) { if (n !== loopN) { loopN = Math.max(1, n); swapVoice(); } },
    set(i, d) { inten = i; danger = d; if (ac) lastSet = ac.currentTime; },
    flip() { key = 2; if (gate('flip', 1)) flipSting(); },
    boss(v, quiet) { v = !!v; if (v === bossOn) return; bossOn = v; if (!v && !quiet && gate('kill', 1)) killSting(); },   // quiet: the boss left without dying (you lost a life)
    // test hooks (test/audio.html): run the score on an OfflineAudioContext, ticking sched by hand
    _attach(ctx, t = 0, lp = 1) { offline = true; ac = ctx; tier = t % SCALES.length; loopN = lp; key = 0; bossOn = bossLive = false; lastSet = -9; stingUntil = 0; step = 0; for (const k in lastHit) delete lastHit[k]; build(); },
    _tick: () => sched(),
    scales: SCALES.map(s => s.name),
    pickup(n) { if (!gate('pickup', 0.04)) return; pluck(mtof(base() + 24 + SCALE[n % SCALE.length]), now(), .3, .07); },
    eat() { if (!gate('eat', 0.06)) return; const t = now(); pluck(mtof(base() + 12), t, .5, .12, 'square'); pluck(mtof(base() + 19), t + .06, .5, .08); noise(t, .2, .05, 1200); },
    build() { if (!gate('build', 0.15)) return; const t = now(), r = base() + 24; [0, 7, 12, 19].forEach((n, i) => pluck(mtof(r + n), t + i * .07, .6, .07)); },
    hit() { if (!gate('hit', 0.12)) return; const t = now(); pluck(90, t, .4, .25, 'sawtooth', false); noise(t, .3, .12, 400); },
    dash() { if (!gate('dash', 0.08)) return; noise(now(), .18, .06, 3000); },
    shot() { if (!gate('shot', 0.05)) return; const t = now(); pluck(mtof(base() + 36), t, .07, .025, 'square', false); },
    // weapon shots: short and dry. Long pitch sweeps through the echo stacked into a siren under rapid fire
    weapon(i, strong) {
      if (!gate('weapon', 0.05)) return; const t = now(), r = base(), g = strong ? 1.2 : 1;
      switch (i) {
        case 0: [0, 4, 7].forEach((n, j) => pluck(mtof(r + 36 + n), t + j * .012, .09, .02 * g, 'triangle', false)); break;     // color triplet
        case 1: pluck(1500, t, .06, .022 * g, 'triangle', false, .8); break;                                                      // beta stream
        case 2: pluck(900, t, .14, .028 * g, 'sawtooth', false, .55); noise(t, .08, .03, 6000); break;                          // bond lance
        case 3: pluck(mtof(r + 19), t, .12, .035 * g, 'square', false, 1.2); break;                                            // enzyme blob
        case 4: noise(t, .1, .07 * g, 1400); pluck(220, t, .08, .03, 'triangle', false, .6); break;                            // spore shotgun
        case 5: pluck(1300, t, .03, .035 * g, 'square', false); pluck(1700, t + .03, .03, .025 * g, 'square', false); break;   // cilia darts
        case 6: pluck(900, t, .09, .026 * g, 'triangle', false, 1.25); break;                                                        // drones
        case 7: pluck(140, t, .22, .12 * g, 'sine', false, .5); noise(t, .12, .04, 700); break;                                // spit
        case 8: pluck(520, t, .12, .045 * g, 'sine', false, .65); noise(t, .06, .03, 2200); break;                              // tongue
        case 9: pluck(1250, t, .22, .03 * g, 'sine', false, .9); break;                                                         // sonar
        case 10: noise(t, .18, .1 * g, 5200); pluck(160, t, .22, .06 * g, 'sawtooth', false, .4); break;                     // lightning
        case 11: pluck(75, t, .35, .16 * g, 'sine', false, .6); noise(t, .3, .08, 300); break;                                 // meteor
        case 12: pluck(380, t, .16, .03 * g, 'triangle', false, 1.5); noise(t, .2, .03, 4000); break;                            // flare
        case 13: [0, 7, 12, 19].forEach((n, j) => pluck(mtof(r + 31 + n), t + j * .02, .3, .018 * g, 'triangle', true)); break; // stellar spiral
      }
    },
    zap() { if (!gate('zap', 0.04)) return; noise(now(), .06, .04, 5000); },
    power() { if (!gate('power', 0.2)) return; const t = now(); [0, 4, 7, 12, 16].forEach((n, i) => pluck(mtof(base() + 24 + n), t + i * .05, .4, .06, 'square')); },
    // a species caught: a glassy rising arpeggio; a rare one adds a high sparkle
    catch(rare) { if (!gate('catch', 0.3)) return; const t = now(), r = base() + 24; [0, 7, 12, 16, 19, 24].forEach((n, i) => pluck(mtof(r + n), t + i * .055, .6, .045, 'triangle')); if (rare) [28, 31, 36, 40].forEach((n, i) => pluck(mtof(r + n), t + .36 + i * .07, .8, .035, 'sine')); },
    bump() { if (!gate('bump', 0.08)) return; noise(now(), .04, .02, 2500); },
    rise() { if (!gate('rise', 0.5)) return; const t = now(); for (let i = 0; i < 8; i++) pluck(mtof(base() + 12 + i * 2), t + i * .11, .5, .05); },
    warp() { if (!gate('warp', 0.8)) return; const t = now(); for (let i = 0; i < 14; i++) pluck(mtof(40 + i * 3), t + i * .09, .4, .05, 'sawtooth'); },
  };
})();

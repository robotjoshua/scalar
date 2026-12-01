// Generative score: a pad, bass and arpeggio per scale, plus every sound effect.
// ------------------------------------------------------------------ generative music
export const Mus = (() => {
  let ac = null, master, send, padF, padG, oscs = [], on = true, musG, sfxG, cur, mOn = true, sOn = true, nextT = 0, step = 0, tier = 0, key = 0, inten = 0, danger = 0, noiseBuf = null, pat = [];
  const ROOTS = [45, 47, 43, 48, 50, 46, 52, 41, 39, 43, 38, 44, 49, 40], SCALE = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22], CH = [0, -4, 3, -2];
  const mtof = m => 440 * 2 ** ((m - 69) / 12);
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
    if (!ac) return;
    if (document.visibilityState === 'hidden') ac.suspend().catch(() => {});   // no drone from the background
    else { ac.resume().catch(() => {}); nextT = 0; }                          // and pick the beat up cleanly
  });
  // stop one sound from stacking on itself: rapid fire would otherwise start dozens of
  // oscillators a second, which crackles and clips on a phone
  const lastHit = {};
  function gate(name, gap) { if (!ac || ac.state !== 'running') return false; const t = ac.currentTime; if (t - (lastHit[name] || -9) < gap) return false; lastHit[name] = t; return true; }
  const now = () => ac.currentTime + .01;   // a hair ahead, so envelopes never start in the past (clicks)
  function init() {
    if (ac) return;
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
      ac.onstatechange = () => { if (ac.state === 'running') nextT = 0; };
      master = ac.createGain(); master.gain.value = .55;
      musG = ac.createGain(); sfxG = ac.createGain(); musG.connect(master); sfxG.connect(master); musG.gain.value = mOn ? 1 : 0; sfxG.gain.value = sOn ? 1 : 0; cur = sfxG;
      const comp = ac.createDynamicsCompressor(); master.connect(comp); comp.connect(ac.destination);
      const dly = ac.createDelay(1), fb = ac.createGain(), lp = ac.createBiquadFilter();
      dly.delayTime.value = .43; fb.gain.value = .34; lp.type = 'lowpass'; lp.frequency.value = 2200;
      send = ac.createGain(); send.gain.value = .35; send.connect(dly); dly.connect(lp); lp.connect(fb); fb.connect(dly); lp.connect(master);
      padF = ac.createBiquadFilter(); padF.type = 'lowpass'; padF.frequency.value = 400; padF.Q.value = 5;
      padG = ac.createGain(); padG.gain.value = 0; padF.connect(padG); padG.connect(musG);
      [-9, 0, 7].forEach((d, i) => { const o = ac.createOscillator(); o.type = 'sawtooth'; o.detune.value = d; o.frequency.value = mtof(ROOTS[0] + [0, 7, 15][i]); o.connect(padF); o.start(); oscs.push(o); });
      noiseBuf = ac.createBuffer(1, ac.sampleRate * .5, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      setPattern(); nextT = ac.currentTime + .1;
      setInterval(sched, 25);
    } catch (e) { ac = null; }
  }
  function pluck(f, t, dur, g, type = 'triangle', wet = true, slide = 0) {
    const o = ac.createOscillator(), e = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t + dur * .9);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + .006); e.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(e); e.connect(cur); if (wet && ((cur === musG && mOn) || (cur === sfxG && sOn))) e.connect(send); o.start(t); o.stop(t + dur + .05);
  }
  function noise(t, dur, g, freq = 7000) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), e = ac.createGain();
    s.buffer = noiseBuf; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
    e.gain.setValueAtTime(g, t); e.gain.exponentialRampToValueAtTime(.0001, t + dur);
    s.connect(f); f.connect(e); e.connect(cur); s.start(t); s.stop(t + dur + .02);
  }
  function playStep(s, t) {
    cur = musG; try { playStep0(s, t); } finally { cur = sfxG; }
  }
  function playStep0(s, t) {
    const bar = (s / 16 | 0) % 4, root = ROOTS[tier] + key + CH[bar];
    if (s % 16 === 0) oscs.forEach((o, i) => o.frequency.setTargetAtTime(mtof(root + [0, 7, 15][i]), t, .4));
    if (s % 8 === 0) pluck(mtof(root - 12), t, .55, .13 * (.6 + inten * .4), 'sine', false);
    if (pat[s % 16] < .22 + inten * .6) pluck(mtof(root + 12 + SCALE[(s * 3 + bar * 2) % 7]), t, .24, .042, 'triangle');
    if (inten > .3 && s % 4 === 2) noise(t, .05, .028 * inten);
    if (inten > .65 && s % 2 === 1 && pat[(s + 5) % 16] < .5) noise(t, .03, .015, 9000);
    if (danger > .12 && (s % 8 === 0 || s % 8 === 2)) pluck(55, t, .28, .22 * danger, 'sine', false);
  }
  function sched() {
    if (!ac) return;
    if (ac.state !== 'running') return;
    const spb = 60 / 104 / 4;
    // After a stall (background tab, suspended context, a slow frame) the clock has run ahead.
    // Catching up would fire every missed note at once as one loud burst: skip them instead.
    if (nextT < ac.currentTime) nextT = ac.currentTime + .05;
    while (nextT < ac.currentTime + .12) { playStep(step, nextT); nextT += spb; step = (step + 1) % 64; }
    padF.frequency.setTargetAtTime(280 + inten * 2400 * (1 - danger * .6), ac.currentTime, .3);
    padG.gain.setTargetAtTime(.045, ac.currentTime, .5);
  }
  return {
    init, unlock, get on() { return mOn; },
    toggle() { this.setMusic(!mOn); },
    setMusic(v) { mOn = v; if (musG) musG.gain.setTargetAtTime(v ? 1 : 0, ac.currentTime, .05); },
    setSfx(v) { sOn = v; if (sfxG) sfxG.gain.setTargetAtTime(v ? 1 : 0, ac.currentTime, .05); },
    setTier(i) { tier = i % ROOTS.length; key = 0; setPattern(); },
    set(i, d) { inten = i; danger = d; },
    flip() { key = 2; },
    pickup(n) { if (!gate('pickup', 0.04)) return; pluck(mtof(ROOTS[tier] + key + 24 + SCALE[n % SCALE.length]), now(), .3, .07); },
    eat() { if (!gate('eat', 0.06)) return; const t = now(); pluck(mtof(ROOTS[tier] + key + 12), t, .5, .12, 'square'); pluck(mtof(ROOTS[tier] + key + 19), t + .06, .5, .08); noise(t, .2, .05, 1200); },
    build() { if (!gate('build', 0.15)) return; const t = now(), r = ROOTS[tier] + key + 24; [0, 7, 12, 19].forEach((n, i) => pluck(mtof(r + n), t + i * .07, .6, .07)); },
    hit() { if (!gate('hit', 0.12)) return; const t = now(); pluck(90, t, .4, .25, 'sawtooth', false); noise(t, .3, .12, 400); },
    dash() { if (!gate('dash', 0.08)) return; noise(now(), .18, .06, 3000); },
    shot() { if (!gate('shot', 0.05)) return; const t = now(); pluck(mtof(ROOTS[tier] + key + 36), t, .07, .025, 'square', false); },
    weapon(i, strong) {
      if (!gate('weapon', 0.05)) return; const t = now(), r = ROOTS[tier] + key, g = strong ? 1.2 : 1;
      switch (i) {
        case 0: [0, 4, 7].forEach((n, j) => pluck(mtof(r + 36 + n), t + j * .012, .09, .02 * g, 'triangle', false)); break;     // color triplet
        case 1: pluck(1900, t, .07, .03 * g, 'sine', false, .45); break;                                                       // beta stream
        case 2: pluck(900, t, .22, .035 * g, 'sawtooth', true, .2); noise(t, .08, .03, 6000); break;                           // bond lance
        case 3: pluck(mtof(r + 19), t, .16, .045 * g, 'square', true, 1.8); break;                                             // enzyme blob
        case 4: noise(t, .1, .07 * g, 1400); pluck(220, t, .08, .03, 'triangle', false, .6); break;                            // spore shotgun
        case 5: pluck(1300, t, .03, .035 * g, 'square', false); pluck(1700, t + .03, .03, .025 * g, 'square', false); break;   // cilia darts
        case 6: pluck(800, t, .14, .035 * g, 'sine', true, 2.3); break;                                                         // drones
        case 7: pluck(140, t, .22, .12 * g, 'sine', false, .5); noise(t, .12, .04, 700); break;                                // spit
        case 8: pluck(520, t, .16, .06 * g, 'sine', false, .35); noise(t, .06, .03, 2200); break;                               // tongue
        case 9: pluck(1250, t, .9, .05 * g, 'sine', true, .55); break;                                                          // sonar
        case 10: noise(t, .18, .1 * g, 5200); pluck(160, t, .22, .06 * g, 'sawtooth', false, .4); break;                     // lightning
        case 11: pluck(75, t, .35, .16 * g, 'sine', false, .6); noise(t, .3, .08, 300); break;                                 // meteor
        case 12: pluck(380, t, .28, .04 * g, 'sawtooth', true, 4); noise(t, .2, .03, 4000); break;                             // flare
        case 13: [0, 7, 12, 19].forEach((n, j) => pluck(mtof(r + 31 + n), t + j * .02, .3, .018 * g, 'triangle', true)); break; // stellar spiral
      }
    },
    zap() { if (!gate('zap', 0.04)) return; noise(now(), .06, .04, 5000); },
    power() { if (!gate('power', 0.2)) return; const t = now(); [0, 4, 7, 12, 16].forEach((n, i) => pluck(mtof(ROOTS[tier] + 24 + n), t + i * .05, .4, .06, 'square')); },
    bump() { if (!gate('bump', 0.08)) return; noise(now(), .04, .02, 2500); },
    rise() { if (!gate('rise', 0.5)) return; const t = now(); for (let i = 0; i < 8; i++) pluck(mtof(ROOTS[tier] + 12 + i * 2), t + i * .11, .5, .05); },
    warp() { if (!gate('warp', 0.8)) return; const t = now(); for (let i = 0; i < 14; i++) pluck(mtof(40 + i * 3), t + i * .09, .4, .05, 'sawtooth'); },
  };
})();

// OUTRUN studio (2026-12-03; plan: ../plans/sound-overhaul-outrun.md): the room every Outrun part plays in.
//  chords → a live lowpass (opens with the section) → a stereo chorus → the sidechain duck (dips on every kick) → out
//  lead / arp / bell → out, with sends into a ping-pong tape echo (a dotted eighth, its repeats darkening) and a hall
//  drums → out, a touch of hall
//  bass → out, with a driven copy above 300 Hz for a phone speaker
// All nodes, no oscillators per note: the chorus runs on two always-on LFOs.
export function makeStudio(ac, out, o = {}) {
  const G = (v = 1) => { const g = ac.createGain(); g.gain.value = v; return g; };
  const S = { out };
  // the hall: a 2.2 s stereo tail of decaying noise, a short pre-delay, its lows cut
  const sr = ac.sampleRate, ir = ac.createBuffer(2, sr * 2.2 | 0, sr);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) { const t = i / sr; d[i] = t < .015 ? 0 : (Math.random() * 2 - 1) * Math.exp(-(t - .015) * 2.7); } }
  const hall = ac.createConvolver(); hall.normalize = true; hall.buffer = ir;
  S.hall = G(); const hhp = ac.createBiquadFilter(); hhp.type = 'highpass'; hhp.frequency.value = 300; S.hallOut = G(.5);
  S.hall.connect(hhp); hhp.connect(hall); hall.connect(S.hallOut); S.hallOut.connect(out);
  // the tape echo: ping-pong left / right, each repeat a little darker
  S.echo = G(); const lp = ac.createBiquadFilter(), dL = ac.createDelay(2), dR = ac.createDelay(2), fb = G(.36), pL = ac.createStereoPanner(), pR = ac.createStereoPanner();
  lp.type = 'lowpass'; lp.frequency.value = 3000; pL.pan.value = -.75; pR.pan.value = .75; S.echoOut = G(.5);
  S.echo.connect(lp); lp.connect(dL); dL.connect(pL); dL.connect(dR); dR.connect(pR); dR.connect(fb); fb.connect(lp);
  pL.connect(S.echoOut); pR.connect(S.echoOut); S.echoOut.connect(out);
  const eh = G(.25); S.echoOut.connect(eh); eh.connect(S.hall);
  S.setTempo = bpm => { const t = 60 / bpm * .75; dL.delayTime.setTargetAtTime(t, ac.currentTime, .05); dR.delayTime.setTargetAtTime(t, ac.currentTime, .05); };
  S.setTempo(104);
  // chords: live filter, chorus, duck
  S.chords = G(); S.chordF = ac.createBiquadFilter(); S.chordF.type = 'lowpass'; S.chordF.frequency.value = 1200; S.chordF.Q.value = .7;
  S.duckG = G(); const dry = G(.75);
  S.chords.connect(S.chordF); S.chordF.connect(dry); dry.connect(S.duckG);
  [[-.7, .55, .011], [.7, .8, .015]].forEach(([pan, rate, base]) => {
    const d = ac.createDelay(.05), l = ac.createOscillator(), lg = G(.0025), p = ac.createStereoPanner(), w = G(.45);
    d.delayTime.value = base; l.frequency.value = rate; l.connect(lg); lg.connect(d.delayTime); l.start();
    p.pan.value = pan; S.chordF.connect(d); d.connect(w); w.connect(p); p.connect(S.duckG);
  });
  S.duckG.connect(out); const ch = G(.22); S.duckG.connect(ch); ch.connect(S.hall);
  // the sidechain: chords dip by `depth` on a kick and come back over `rel` seconds
  S.duck = (t, depth, rel) => { const p = S.duckG.gain; p.cancelScheduledValues(t); p.setValueAtTime(1 - depth, t); p.linearRampToValueAtTime(1, t + rel); };
  // parts with their sends
  const part = (dry, echo, hallS, dest = out) => { const g = G(dry); g.connect(dest); if (echo) { const e = G(echo); g.connect(e); e.connect(S.echo); } if (hallS) { const h = G(hallS); g.connect(h); h.connect(S.hall); } return g; };
  S.lead = part(1, .45, .3);
  S.arp = part(1, .35, .15);
  S.bell = part(1, .3, .4);
  S.drums = part(1, 0, .06);
  // PLAY parts: the notes the game itself plays (food, shots, eats; see jam() in music.js). The same room, with their own
  // switch (setPlay), so they follow the sound-effects setting. Their dry sound goes to o.playOut, past the music's own
  // switch, so with music off the notes still play (their echo and hall go with the music)
  const sw = [];
  const playPart = (dry, echo, hallS) => { const i = G(), w = G(); sw.push(w); i.connect(w); w.connect(part(dry, echo, hallS, o.playOut || out)); return i; };
  S.pBell = playPart(1, .32, .35); S.pArp = playPart(1, .3, .12); S.pLead = playPart(1, .4, .25); S.pStab = playPart(1, .2, .3); S.pPerc = playPart(1, 0, .05);
  S.setPlay = v => sw.forEach(w => w.gain.setTargetAtTime(v ? 1 : 0, ac.currentTime, .05));
  // the bass: clean, plus a gently driven copy above 300 Hz so a phone speaker hears its notes (o.phone: more of it).
  // Its own channel, not the score's bass drive, which saturates hard and so ignores how loud a note is.
  S.bass = G(); const bdry = G(1), bhp = ac.createBiquadFilter(), bpre = G(o.phone ? 6 : 3), bws = ac.createWaveShaper(), blp = ac.createBiquadFilter(), bout = G(o.phone ? .5 : .18);
  const cv = new Float32Array(1024); for (let i = 0; i < 1024; i++) { const x = i / 511.5 - 1; cv[i] = Math.tanh(x * 2) / Math.tanh(2); } bws.curve = cv;
  bhp.type = 'highpass'; bhp.frequency.value = 300; blp.type = 'lowpass'; blp.frequency.value = 2200;
  S.bass.connect(bdry); bdry.connect(out); S.bass.connect(bhp); bhp.connect(bpre); bpre.connect(bws); bws.connect(blp); blp.connect(bout); bout.connect(out);
  // one vibrato for every lead note (leadNote's o.lfo)
  S.vib = ac.createOscillator(); S.vib.frequency.value = 5.4; S.vib.start();
  return S;
}

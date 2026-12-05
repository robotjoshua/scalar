// Generative score plus every sound effect.
// Each scale has its own tempo, pad, arpeggio, bass, texture and a short THEME (SCALES below).
// The score runs in 8-bar phrases and grows with you in four sections (intensity = how close you
// are to the goal): SPARSE (pad, bass, a hint of the theme) → GROOVE (beat, arp, theme and answer)
// → FULL (theme, sequence, answer, phrase fills) → CLIMAX (theme an octave up with a harmony).
// Changing scale crossfades the pad over a riser and the new beat lands on the bar.
// The apex predator layer builds over the fight (heartbeat → drive → a ratcheting ostinato) and
// turns into a hunt with the theme on top once you outgrow it (the Outrun default: owApex; ?classic: bossStep). Stingers for the flip and the kill,
// and the whole score moves up a whole step (and a little faster) per loop.
// Mixed for a phone speaker: bass and kick go through a saturator so their harmonics carry where the
// speaker can't play the fundamental, pads sit an octave higher, and a limiter brings the level up.
// ------------------------------------------------------------------ generative music
import { renderChords, renderKit, renderNotes, playBuf, bassNote, leadNote, fmNote, bellNote, synthNote } from './synth.js';
import { makeStudio } from './fx.js';
// OUTRUN (2026-12-03, Bob picked the Outrun sound world; plan: ../plans/sound-overhaul-outrun.md). Being built a step at
// a time behind a switch: `?outrun` in the URL (or Mus.outrun(true)) plays a scale row's `ow` score where it has one
// (step 1: CELL); without it the game sounds exactly as before.
// The default since 2026-12-03 (Bob: "Make it default"); ?classic in the address plays the old score and the calm effects.
const OW_URL = (() => { try { return !/[?&]classic\b/.test(location.search); } catch (e) { return true; } })();
export const Mus = (() => {
  let ac = null, offline = false, master, mix, send, musG, sfxG, cur, bossG, bossF, bassBus, voice = null;
  let stalls = 0;   // test hook: how often the beat stalled and its notes were skipped
  const AHEAD = .25;   // how far ahead the beat is queued (see sched)
  let mOn = true, sOn = true, nextT = 0, step = 0, tier = 0, loopN = 1, key = 0, inten = 0, danger = 0;
  let PULSE = null, lfsrL = null, lfsrS = null, chipIn = null, shotN = 0, sfxIn = null, bed = null, sfxWet = false, bedLog = [];
  let noiseBuf = null, windBuf = null, kickBuf = null, hatBuf = null, crashBuf = null, snareBuf = null, patA = [], patB = [], bossOn = false, bossLive = false, lastSet = -9, stingUntil = 0;
  let owOn = OW_URL, studio = null, owKit = null, owPend = [], owPrev = null, apexStage = -1, apexRat = 0, apexBars = 0;
  let trimNodes = {}, pickRun = 0, pickLast = -9, sec = 0, intro = 0, bossT0 = -1, prey = false, welcome = false, arpOn = true, LB = null, mSend = null, sfxL = null, userMix = {};
  const _ = null, SCALE = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22];
  const mtof = m => 440 * 2 ** ((m - 69) / 12);
  const MODE = {
    minPent: [0, 3, 5, 7, 10], majPent: [0, 2, 4, 7, 9], sus: [0, 2, 5, 7, 9], dorian: [0, 2, 3, 5, 7, 9, 10], aeol: [0, 2, 3, 5, 7, 8, 10],
    phryg: [0, 1, 3, 5, 7, 8, 10], harm: [0, 2, 3, 5, 7, 8, 11], lyd: [0, 2, 4, 6, 7, 9, 11], mixo: [0, 2, 4, 5, 7, 9, 10], whole: [0, 2, 4, 6, 8, 10],
  };
  // One row per scale (TIERS order). bpm: tempo. mode: notes the arp, ostinato and theme use. prog: bar roots (4 bars, repeated).
  // pad: 3 oscillators (w types, iv intervals, det detune) into a lowpass (cut + open × intensity, q),
  //      g level, lfo [rate, depth] on the cutoff, wind [freq, Q, gain, rate, depth] adds a swelling noise band.
  //      The pad is lifted by octaves until its lowest note is audible on a phone speaker.
  // arp: w type, oct register, dens/up (chance per step, base and with intensity), dur (in 16th steps), g level,
  //      style (how notes are picked), every (only every n steps), len (polymeter), slide (pitch ratio), att, cut.
  // bass: shape (16 steps, semitones or _ for rest), dur in steps. tex: extra texture. hat: this scale has a beat.
  // vol: level trim in dB so every scale sits at about -21 dBFS on desktop; volPhone: the extra correction on phones and
  // tablets, whose bass is processed differently (both measured 2026-12-02 with test/audio.html).
  // mix: level per layer (pad, lead, arp, bass, beat, tex, apex, room = echo, sfx, master; 1 = as written, 0 = off),
  //      Bob's mixes from the SCORE listening page (2026-12-02). A layer at 0 isn't played at all (no oscillators).
  // theme: 2 bars of 16th steps, one token per step: a mode degree (0 = tonic, mode length = octave up,
  //        negatives go below), '-' holds the note, '.' rests. lead: its voice (w, g, att, rel × length,
  //        slide, cut, reg = the MIDI note the theme centres on). Generated scales past GALAXY copy a row and
  //        get a mutated theme (inverted, reversed, shifted, re-timed) from their name.
  // Oscillators per step stay around the old budget: every voice here is one oscillator per note,
  // and the arp thins out while the theme plays.
  const SCALES = [
    { name: 'QUARK', vol: 0.9, volPhone: 4.6, root: 45, bpm: 140, mode: MODE.minPent, prog: [0, 0, 5, -2], tex: 'click', hat: true,      // fast, clicky triangles
      pad: { w: ['triangle', 'triangle', 'square'], iv: [0, 12, 19], det: [-6, 6, 0], cut: 700, open: 2600, q: 2, g: .55 },
      arp: { w: 'triangle', oct: 2, dens: .3, up: .45, dur: .9, g: .05, style: 'pp' },
      bass: { w: 'triangle', shape: [0, _, _, _, _, _, 12, _, 0, _, _, _, 7, _, _, _], dur: 1.5, g: .13 },
      theme: '5 . . 4 . 3 . . 4 - - . 2 - - .   5 . . 4 . 3 . . 7 - - . 5 - - -',
      lead: { w: 'square', g: .042, rel: .8, cut: 3200 },
      mix: { pad: 0, lead: 0, arp: 0, tex: .66, apex: .93, room: .86, sfx: .86 } },
    { name: 'NUCLEUS', vol: 1.3, volPhone: 3.6, root: 47, bpm: 128, mode: MODE.aeol, prog: [0, -4, 3, -2], tex: _, hat: true,             // pulsing, bound
      pad: { w: ['square', 'square', 'sawtooth'], iv: [0, 7, 12], det: [-10, 10, 0], cut: 420, open: 1800, q: 6, g: .5 },
      arp: { w: 'square', oct: 1, dens: .45, up: .4, dur: 1.2, g: .035, style: 'oct', every: 2, cut: 2600 },
      bass: { w: 'sine', shape: [0, _, 0, _, 0, _, 0, _, 0, _, 0, _, 0, _, 12, _], dur: 1.1, g: .13 },
      theme: '0 . 0 . 2 . 0 . 4 - 3 - 2 - - .   0 . 0 . 2 . 0 . -1 - 0 - - - - .',
      lead: { w: 'square', g: .04, rel: .9, cut: 2400 },
      mix: { pad: 0, lead: .59, arp: .96, tex: .66, apex: .93, room: 0, sfx: .96 } },
    { name: 'ATOM', vol: 13.4, volPhone: -5.2, root: 43, bpm: 118, mode: MODE.lyd, prog: [0, 2, 0, -3], tex: _, hat: false,                 // orbiting sine bells
      pad: { w: ['sine', 'triangle', 'sine'], iv: [0, 7, 16], det: [0, 4, -4], cut: 1200, open: 2400, q: 1, g: .8 },
      arp: { w: 'sine', oct: 2, dens: .45, up: .4, dur: 3, g: .05, style: 'pp' },
      bass: { w: 'sine', shape: [0, _, _, _, _, _, _, _, 7, _, _, _, _, _, _, _], dur: 6, g: .15 },
      theme: '4 - - - 3 - 4 - 6 - - - - - - .   7 - - - 6 - 4 - 3 - - - - - - .',
      lead: { w: 'triangle', g: .07, att: .004, rel: 2.2, cut: 4000 },
      mix: { pad: 0, lead: .3, arp: 0, tex: .66, apex: .93, room: .86, sfx: .86 } },
    { name: 'PROTEIN', vol: 7.5, volPhone: 1.7, root: 48, bpm: 110, mode: MODE.dorian, prog: [0, -2, -4, -2], tex: _, hat: true,           // folding 3-against-4
      pad: { w: ['sawtooth', 'sawtooth', 'triangle'], iv: [0, 10, 15], det: [-8, 8, 0], cut: 500, open: 2000, q: 4, g: .55 },
      arp: { w: 'triangle', oct: 1, dens: .5, up: .4, dur: 1.5, g: .05, style: 'fold', len: 12 },
      bass: { w: 'triangle', shape: [0, _, _, 0, _, _, 7, _, _, 0, _, _, 10, _, _, _], dur: 1.6, g: .13 },
      theme: '0 . 2 3 . 4 3 . 2 0 . 2 - - . .   0 . 2 3 . 4 5 . 6 4 - - - - . .',
      lead: { w: 'triangle', g: .065, rel: 1, cut: 2800 },
      mix: { pad: 0, lead: .44, arp: 0, bass: .73, beat: .63, tex: .66, apex: .84, room: .77, sfx: .77, master: .83 } },
    { name: 'CELL', vol: 12.2, volPhone: -5.1, root: 50, bpm: 96, mode: MODE.sus, prog: [0, 5, -3, 2], tex: 'bubble', hat: false, swing: .18, // wet, bubbly
      pad: { w: ['sine', 'triangle', 'sine'], iv: [0, 7, 14], det: [-5, 5, 12], cut: 600, open: 1600, q: 8, g: .75, lfo: [.35, 300] },
      arp: { w: 'sine', oct: 2, dens: .32, up: .35, dur: 2, g: .05, style: 'rand', slide: 1.5 },
      bass: { w: 'sine', shape: [0, _, _, _, _, _, _, _, 0, _, _, 7, _, _, _, _], dur: 3, g: .16, slide: .8 },
      theme: '2 - . 3 . 4 - - . 3 . 2 - - - .   0 - . 2 . 3 - - . 4 . 6 - - - -',
      lead: { w: 'sine', g: .075, att: .01, rel: 1.3, slide: 1.02, cut: 3000 },
      mix: { pad: 0, lead: .63, arp: 0, tex: .66, apex: .93, room: .86, sfx: .86 } },
    { name: 'XENOBOT', vol: 3.5, volPhone: 2.5, root: 46, bpm: 108, mode: MODE.whole, prog: [0, 0, -2, 2], tex: 'click', hat: true,        // mechanical, 7-step motor
      pad: { w: ['square', 'sawtooth', 'square'], iv: [0, 6, 12], det: [-3, 3, 0], cut: 350, open: 1400, q: 10, g: .5 },
      arp: { w: 'square', oct: 1, dens: .45, up: .35, dur: .8, g: .035, style: 'up', len: 7, cut: 2200 },
      bass: { w: 'sawtooth', shape: [0, _, 0, _, _, _, _, 0, _, _, 0, _, 6, _, _, _], dur: .8, g: .08 },
      theme: '0 . 0 . 3 . . 0 . 0 . 4 . . 2 .   0 . 0 . 3 . . 5 . 4 . 3 . . 1 .',
      lead: { w: 'square', g: .04, rel: .7, cut: 1800 },
      mix: { pad: 0, lead: .68, arp: 0, tex: .66, apex: .93, room: .86, sfx: .86 } },
    { name: 'SWARM', vol: 1.8, volPhone: 4.5, root: 52, bpm: 124, mode: MODE.minPent, prog: [0, -5, -2, -7], tex: _, hat: true,          // buzzing saws
      pad: { w: ['sawtooth', 'sawtooth', 'sawtooth'], iv: [0, 0, 12], det: [-22, 22, 7], cut: 900, open: 2200, q: 3, g: .65, lfo: [6, 120] },
      arp: { w: 'sawtooth', oct: 2, dens: .38, up: .35, dur: .5, g: .032, style: 'rand', cut: 3500 },
      bass: { w: 'triangle', shape: [0, _, _, 0, _, _, 0, _, 0, _, _, 0, _, _, 7, _], dur: 1, g: .12 },
      theme: '0 1 2 3 4 - - . 3 - 2 - 0 - - .   . . 2 3 5 - - . 4 - 6 - 5 - - -',
      lead: { w: 'sawtooth', g: .034, rel: .9, cut: 3000 },
      mix: { pad: 0, lead: .63, arp: 0, tex: .66, apex: .93, room: .86, sfx: .86 } },
    { name: 'ORGANISM', vol: 4.6, volPhone: 1.2, root: 41, bpm: 100, mode: MODE.majPent, prog: [0, 5, -3, -5], tex: _, hat: true, swing: .12, // warm, walking
      pad: { w: ['triangle', 'triangle', 'sine'], iv: [0, 7, 16], det: [-6, 6, 0], cut: 800, open: 1800, q: 2, g: .8 },
      arp: { w: 'triangle', oct: 1, dens: .4, up: .4, dur: 2, g: .05, style: 'walk' },
      bass: { w: 'triangle', shape: [0, _, _, _, 4, _, _, _, 7, _, _, _, 9, _, 7, _], dur: 3, g: .15 },
      theme: '2 - 3 - 4 - - . 3 . 2 . 0 - - .   2 - 3 - 4 - 6 - 5 - - - . . . .',
      lead: { w: 'triangle', g: .07, rel: 1.2, cut: 3000 },
      mix: { pad: 0, lead: .63, arp: 0, bass: .86, beat: .85, tex: .88, apex: .93, room: .86, sfx: .86 } },
    { name: 'LATTICE', vol: 13.7, volPhone: -0.8, root: 44, bpm: 114, mode: MODE.lyd, prog: [0, 0, -5, 2], tex: _, hat: false,              // crystalline pings in 3s
      pad: { w: ['sine', 'sine', 'triangle'], iv: [12, 19, 26], det: [0, 3, -3], cut: 2400, open: 3000, q: 1, g: .5 },
      arp: { w: 'sine', oct: 3, dens: .6, up: .35, dur: 4, g: .035, style: 'up', every: 3 },
      bass: { w: 'triangle', shape: [0, _, _, _, _, _, _, _, _, _, _, _, -5, _, _, _], dur: 6, g: .13 },
      theme: '7 . . 4 . . 6 . . 3 . . 4 - - .   7 . . 4 . . 8 . . 9 . . 7 - - .',
      lead: { w: 'sine', g: .065, att: .003, rel: 3, cut: 5000, reg: 76 },
      mix: { pad: 0, lead: .63, arp: 0, tex: .66, apex: .93, room: .86, sfx: .86 } },
    { name: 'SERPENT', vol: 4.3, volPhone: 3.6, root: 43, bpm: 90, mode: MODE.phryg, prog: [0, 1, 0, -2], tex: _, hat: true,               // slithering minor
      pad: { w: ['sawtooth', 'sawtooth', 'sine'], iv: [0, 3, 7], det: [-12, 12, 0], cut: 380, open: 1500, q: 7, g: .6, lfo: [.15, 200] },
      arp: { w: 'sawtooth', oct: 1, dens: .38, up: .35, dur: 3, g: .032, style: 'snake', slide: .94, cut: 1800 },
      bass: { w: 'triangle', shape: [0, _, _, 1, _, _, 0, _, _, _, -2, _, _, _, _, _], dur: 3, g: .15, slide: .94 },
      theme: '0 - - 1 - - 0 - . . -2 - - . . .   0 - - 1 - - 3 - - 2 - 1 - 0 - .',
      lead: { w: 'sawtooth', g: .04, att: .02, rel: 1, slide: .97, cut: 1500, reg: 68 },
      mix: { pad: 0, lead: 0, arp: 0, tex: .66, apex: .93, room: .86, sfx: .86 } },
    { name: 'VORTEX', vol: 11.5, volPhone: 1.1, root: 38, bpm: 98, mode: MODE.aeol, prog: [0, -2, -4, -5], tex: 'gust', hat: false,         // windy noise swells
      pad: { w: ['sine', 'triangle', 'sine'], iv: [0, 7, 12], det: [0, 5, -5], cut: 500, open: 1400, q: 3, g: .55, wind: [900, 2.5, .5, .07, 700] },
      arp: { w: 'triangle', oct: 2, dens: .22, up: .35, dur: 2, g: .045, style: 'rand', every: 2, slide: 1.12 },
      bass: { w: 'sine', shape: [0, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _], dur: 12, g: .17 },
      theme: '4 - - - - - 3 - 2 - - - - - . .   4 - - - - - 5 - 6 - - - 4 - - -',
      lead: { w: 'triangle', g: .065, att: .08, rel: 1.3, cut: 2600 },
      mix: { pad: 0, lead: .63, arp: 0, tex: .66, apex: .93, room: .86, sfx: .86 } },
    { name: 'PLANET', vol: 4.4, volPhone: 4.4, root: 40, bpm: 84, mode: MODE.aeol, prog: [0, 0, -4, -2], tex: _, hat: true,               // heavy, geological
      pad: { w: ['sawtooth', 'triangle', 'triangle'], iv: [0, 7, 12], det: [-6, 0, 6], cut: 300, open: 1200, q: 4, g: .75 },
      arp: { w: 'sine', oct: 1, dens: .3, up: .4, dur: 3, g: .065, style: 'walk', every: 2 },
      bass: { w: 'triangle', shape: [0, _, _, _, _, _, 0, _, _, _, _, _, -5, _, _, _], dur: 4, g: .18 },
      theme: '0 - - - . . 0 - 2 - - - 1 - - .   0 - - - . . -1 - -3 - - - - - - .',
      lead: { w: 'square', g: .04, att: .02, rel: 1, cut: 1300, reg: 64 },
      mix: { pad: 0, lead: .63, arp: 0, tex: .66, apex: .93, room: .86, sfx: .86 } },
    { name: 'STAR', vol: 14.8, volPhone: -9.7, root: 49, bpm: 74, mode: MODE.mixo, prog: [0, -5, -3, 2], tex: _, hat: false,                 // slow, wide saws
      pad: { w: ['sawtooth', 'sawtooth', 'sawtooth'], iv: [0, 7, 12], det: [-20, 0, 20], cut: 600, open: 3000, q: 1.5, g: .85, glide: .8 },
      arp: { w: 'sawtooth', oct: 1, dens: .3, up: .35, dur: 6, g: .036, style: 'up', every: 2, att: .15, cut: 2400 },
      bass: { w: 'sawtooth', shape: [0, _, _, _, _, _, _, _, 0, _, _, _, _, _, _, _], dur: 7, g: .07, att: .08 },
      theme: '4 - - - - - - - 3 - - - 2 - 4 -   6 - - - - - - - 5 - - - 4 - - -',
      lead: { w: 'sawtooth', g: .04, att: .12, rel: 1.1, cut: 2200 },
      mix: { pad: 0, lead: .63, arp: 0, tex: .66, apex: .93, room: .86, sfx: .86 } },
    { name: 'GALAXY', vol: 8.9, volPhone: -4.8, root: 44, bpm: 62, mode: MODE.lyd, prog: [0, 4, -3, 2], tex: 'sparkle', hat: false,          // very slow, glassy
      pad: { w: ['sine', 'triangle', 'sine'], iv: [12, 19, 28], det: [0, 4, -4], cut: 2000, open: 1500, q: .7, g: .7, lfo: [.1, 600], glide: 1.5, fade: 1.5 },
      arp: { w: 'sine', oct: 3, dens: .25, up: .3, dur: 8, g: .035, style: 'rand', every: 2, att: .02 },
      bass: { w: 'sine', shape: [0, _, _, _, _, _, _, _, _, _, _, _, _, _, _, _], dur: 14, g: .15, att: .3 },
      theme: '7 - - - - - - - 6 - - - 3 - - -   4 - - - - - - - - - - - - - - .',
      lead: { w: 'sine', g: .065, att: .2, rel: 1.4, cut: 3000, reg: 76 },
      mix: { pad: 0, lead: 0, arp: 0, tex: .66, apex: .93, room: .86, sfx: .86 } },   // Bob's default mix
  ];
  // OUTRUN · PLAY, all 14 scales (2026-12-03, Bob: "good beats for each level and the game elements become the notes",
  // then "lets not have the soft chords under. all 14 scales"). One entry per scale: its beat, its bass line and the
  // voices the game plays (see jam()). Patterns are 16ths: 16 long = a bar, 32 = two bars, another length cycles against the bar.
  //  beat.k kick · s snare · h closed hat · o open hat:  x from the groove on · f from full on · c climax only · g a ghost (full on)
  //  beat.b bass: r root · o its octave · h the chord's third · f its fifth · l a long root.  b0 / h0: the sparse section's
  //  bass and hats.  kr / sr: kick and snare pitch.  gun: the FM pluck your weapon plays.  food: the FM bell food plays the
  //  tune on.  riff: the steps held fire sounds on (see jamGun).  bpm: where the Outrun tempo is not the row's own.  theme: where the Outrun tune is not the row's own.  hold: bars per chord (2 for a half-time scale
  //  written at double tempo, so the grid the game's notes snap to stays fine; no row uses it since 2026-12-04).  noteG: the played notes' level, where
  //  a sparse beat's trim would lift them too far.  apexG: the apex fight's beat and bass, where a scale's trim leaves it off the rest.  vol / volPhone: level trims (dB),
  //  measured against today's score by test/outrun.html (autolevel()).  chords / bass: only where written by hand (CELL);
  //  otherwise they come from the row's own mode and bar roots (owHarm), so generated scales get them too.
  // Every bell note the game plays (synth.js bellNote: the glass bell Bob picked 2026-12-03, in place of the FM plink).
  // BELL.kind (2026-12-04, Bob: "can we do something with the glass bells. lead synth?"): 'glass', or a lead-synth voice
  // (synth.js synthNote: 'lead', 'pluck', 'square'), auditioned on test/lead.html (`Mus._bell`). The synth voices go to
  // the lead's part (its echo and hall), the glass to the bell's.
  const BELL = { kind: 'square', every: 4 };   // Bob's pick 2026-12-04: "square and mono"
  const ring = (out, t, m, o) => BELL.kind === 'glass' ? bellNote(ac, out, t, m, o) : synthNote(ac, studio && out === studio.pBell ? studio.pLead : out, t, m, BELL.kind, { ...o, lfo: studio && studio.vib });
  let monoPrev = null, monoT = -9;   // food on the mono lead glides from the last food note (within a phrase)
  // Food can come a 16th apart and a glass bell rings about 2.5 s on four oscillators: at most RING_MAX food notes
  // ring at once, and the oldest is faded out (a fiftieth of a second) when one more starts. About 40 oscillators at
  // the worst, where the old plink's worst was about 30. Only a long bloom of food reaches it.
  const RING_MAX = 10; let ringing = [];
  // The lead (the hunt's tune, the rise, the flip, the recipe runs), one voice for every scale. Darker since 2026-12-04
  // (Bob, after the album: "the lead needs to not be so bright in all of them"). It was a saw and a square through a
  // 3.2 kHz filter, and the hunt played the tune an octave up (`high`), so its notes sat at 1-2 kHz for the whole hunt
  // (STAR's reached B6). Now a saw and a triangle through LEAD_CUT, less vibrato, and no octave lift (lift: octaves the
  // climax raises the tune; the harmony under its second half stays). The lead alone in the hunt, QUARK / NUCLEUS / STAR:
  // energy above 2 kHz -8 / -9 / -7 dB of the whole -> -17 / -18 / -16, above 4 kHz -19 / -21 / -18 -> -33 / -35 / -33,
  // its level the same on QUARK and NUCLEUS (g .06 -> .066 makes up for the filter).
  const OW_LEAD = { w: 'sawtooth', w2: 'triangle', g: .066, cut: 1900, q: .8, det: 6, glide: .05, vib: 10, reg: 74, lift: 0 };
  const OW_DEF = { play: true, lead: OW_LEAD, duck: .5, b0: 'l...l...l...l...', h0: '..x...x...x...x.', gun: { ratio: 2, index: 1.6, len: .12 }, food: { ratio: 3.5, index: 1.5, len: .26 } };
  const OW_RIFF = 'x.x...x.x.x...x.';   // the weapon's riff where a row has none
  const OW_APEX = 1.35, OW_APEX_PHONE = 1.35;   // the apex fight's beat and bass (owApex), on top of the scale's own trim; the second on the phone setting too
  const OW_GEN = { vol: -.9, volPhone: -2.2 };   // generated scales: their template's trims plus this (measured on four; their tempo, mode and chord walk are their own)
  const OW_ROWS = {
    // Night drive: fast, tight, bright
    QUARK: { apexG: 1.2, vol: -2.6, volPhone: 5.6, riff: 'x.....x.x.....x.', beat: { k: 'x...x...x...x...', s: '....x.......x...', h: 'f.fgf.fgf.fgf.fg', o: '..x...x...x...x.', b: 'rrrorrrorrrorrro', kr: 1.15, sr: 1.25 },   // four on the floor, a 16th bass
      gun: { ratio: 1, index: 2.2, len: .07 }, food: { ratio: 2, index: 1.4, len: .2 } },
    NUCLEUS: { vol: -0.6, volPhone: 6.4, riff: 'x..x......x..x..', beat: { k: 'x...x...x...x...', s: '....x.......x...', h: '.f.f.f.f.f.f.f.f', o: '..x...x...x...x.', b: '..r...o...r...o.', sr: 1.1 },   // the bass on the offbeat: it pumps
      gun: { ratio: .5, index: 2, len: .1 }, food: { ratio: 3.5, index: 1.3, len: .24 } },
    ATOM: { vol: -0.9, volPhone: 8.4, riff: 'x..x..x.....x...', beat: { k: 'x..x..x.x..x..x.', s: '....x.......x...', h: 'f.f.f.f.f.f.f.f.', o: '..............x.', b: 'r..r..o.r..r..o.' },   // 3-3-2, the bass with the kick
      gun: { ratio: 3.5, index: 1.4, len: .14 }, food: { ratio: 3.5, index: 1.8, len: .32 } },
    PROTEIN: { vol: 1.5, volPhone: 6.8, riff: 'x..x..x..x..x...', beat: { k: 'x.......x.f.....', s: '....x.......x...', h: 'x..x..x..x..x..x', o: '', b: 'r..r..r..o..r..f' },   // 3 against 4: hats and bass in threes
      gun: { ratio: 1.5, index: 1.8, len: .1 }, food: { ratio: 2, index: 1.5, len: .24 } },
    // Neon city: warmer, groovier
    CELL: { riff: 'x.x...x.x.x.....', bpm: 104, vol: 0, volPhone: 7, tune: { vol: -5, volPhone: 9 },   // D: Dmaj7 · Gmaj7 · Bm7 · A, as semitones over the tonic
      chords: [[12, 16, 19, 23], [12, 16, 17, 21], [12, 16, 19, 21], [14, 19, 23, 26]], bass: [-12, -7, -15, -17],
      beat: { k: 'x.......x.....c.x.....f.x.......', s: '....x.......x...', h: '.f.f.f.f.f.f.f.f', o: '..x...x...x...x.', b: 'r.o.r.o.r.o.r.o.' } },   // octave eighths
    XENOBOT: { apexG: 1.15, vol: -0.9, volPhone: 4.6, riff: 'x....x.', beat: { k: 'x.....x...x.....', s: '....x.......x..g', h: 'xfxfxfxfxfxfxfxf', o: '', b: 'r.or.fo', sr: 1.5 },   // a 7-step bass turning against the bar
      gun: { ratio: 1, index: 3, len: .06 }, food: { ratio: 1.41, index: 1.2, len: .2 } },
    SWARM: { vol: -1.2, volPhone: 5.6, riff: 'x..x..x.x.....x.', beat: { k: 'x..x......x.....', s: '....x.......x...', h: 'xxfxxxfxxxfxxxfx', o: '..........f.....', b: 'r.rr.r.or.rr.rof', kr: 1.08 },   // busy hats, a restless bass
      gun: { ratio: 3, index: 2.5, len: .08 }, food: { ratio: 2, index: 1.8, len: .2 } },
    // ORGANISM (2026-12-04, Bob: "lets make organism different. like our other songs. sounds doppy"). It was the
    // happy one: F major pentatonic over F, Bb, D, C, a bass walking root-third-fifth-third in quarter notes at 100 bpm,
    // two kicks a bar, and a tune going up and down the pentatonic like a nursery rhyme. Now it sits on the relative
    // minor: the same five notes over Dm7 · Bbmaj7 · F · Csus2 (chords and bass by hand, as CELL's), so the tune and
    // everything you play read as D minor pentatonic. 112 bpm; a kick that fills in to four on the floor from the full
    // section on; the bass in driving eighths with an octave lift; a new tune around D (theme). ?classic keeps the old one.
    ORGANISM: { vol: 0, volPhone: 6, bpm: 112, riff: 'x...x.x...x.x...', theme: '4 . 4 5 . 4 . 3 4 - - . 2 - 3 -   4 . 4 5 . 4 . 6 7 - 6 - 5 - 4 -',
      chords: [[12, 16, 19, 21], [12, 16, 17, 21], [12, 14, 16, 19], [14, 19, 21, 26]], bass: [-3, -7, 0, -5],
      beat: { k: 'x...f.x.x...f...', s: '....x.......x...', h: 'x.xgx.xgx.xgx.xg', o: '......f.......f.', b: 'r.r.r.o.r.r.r.o.' },
      gun: { ratio: 1, index: 1, len: .16 }, food: { ratio: 1, index: 1.2, len: .3 } },
    // Highway: heavier, driving (PLANET, STAR and GALAXY: see the note over PLANET)
    LATTICE: { vol: 0, volPhone: 6.8, riff: 'x.x.....x.x.x...', beat: { k: 'x.....x.x.......', s: '....x.......x...', h: 'x.f.x.f.x.f.x.f.', o: '..............f.', b: 'r.r.o.r.r.r.o.r.' },
      gun: { ratio: 4, index: 1.2, len: .15 }, food: { ratio: 5, index: 1, len: .3 } },
    SERPENT: { vol: 1.2, volPhone: 7.4, riff: 'x..x....x..x.x..', beat: { k: 'x..x....x..x....', s: '....x.......x..g', h: 'f.f.f.f.f.f.f.f.', o: '......x.......x.', b: 'r..r..o.r..r..f.', kr: .92 },   // slinky
      gun: { ratio: 2, index: 2.4, len: .12 }, food: { ratio: 3, index: 1.4, len: .28 } },
    VORTEX: { vol: 0.9, volPhone: 5.6, riff: 'x...x.x.x...x.x.', beat: { k: 'x.......x.x.....', s: '....x.......x...', h: 'ffgfffgfffgfffgf', o: '..x...x...x...x.', b: 'r...r.o...r.r.o.', kr: .92 },
      gun: { ratio: .5, index: 3, len: .12 }, food: { ratio: 3.5, index: 1.4, len: .28 } },
    // The last three (2026-12-04, Bob after the album: "i really like quark and its energy. nuleus has good melody.
    // planet star galaxy need to be changed"). They were the half-time ones: 84, 74 and 62 bpm backbeats, a kick or
    // two a bar, long bass roots, and tunes of 7, 7 and 4 long notes. Now each drives like QUARK (a kick on every
    // beat, a bass in 16ths or 8ths, a backbeat snare) at its own tempo, and each has a tune of its own in NUCLEUS's
    // shape: a short figure with a rhythm, said twice, the second time with a different ending (theme: the Outrun
    // set's own; ?classic keeps the row's slow one). Same keys, modes and chords as before. No more hold: 2.
    //  PLANET 120: the heavy one. A galloping bass (1 . & a), a low kick and snare; the tune leaps a fifth and walks down.
    //  STAR 132: the anthem. Straight eighths in the bass, open hats off the beat; the tune climbs the chord to the octave.
    //  GALAXY 126: the finale. The bass bounces root and octave in 16ths; the tune falls like glass through the Lydian fourth.
    // Trims by autolevel() on test/outrun.html, as for the others. The notes you play against the beat (phone band,
    // Roaming / Fight): PLANET -5.9 / -3.1, STAR -3.8 / -0.9, GALAXY -3.4 / +0.2 dB (QUARK -7.4 / -4.2, VORTEX -2.6 / +0.9),
    // so noteG and apexG, which made up for the sparse beats' big trims, are gone from STAR and GALAXY.
    PLANET: { vol: -3.8, volPhone: 6, bpm: 120, riff: 'x.....x.x...x...', theme: '0 . 4 . 4 3 2 . 0 - - . . . 2 .   0 . 4 . 4 6 5 . 4 - - - . . . .',
      beat: { k: 'x...x...x...x.c.', s: '....x.......x...', h: 'f.xff.xff.xff.xf', o: '', b: 'r.rrr.rrr.rrr.ro', kr: .82, sr: .85 },
      gun: { ratio: 1, index: 2.6, len: .14 }, food: { ratio: 2, index: 1.5, len: .3 } },
    STAR: { vol: -0.9, volPhone: 9.2, bpm: 132, riff: 'x...x...x.....x.', theme: '0 . 2 . 4 - - 2 4 . 5 . 4 - - .   0 . 2 . 4 - - 4 7 - 6 - 5 - 4 -',
      beat: { k: 'x...x...x...x...', s: '....x.......x..g', h: 'x.xfx.xfx.xfx.xf', o: '..f...f...f...f.', b: 'r.r.r.r.r.r.f.o.' },
      gun: { ratio: 2, index: 1.2, len: .2 }, food: { ratio: 3.5, index: 1.3, len: .35 } },
    GALAXY: { vol: -2, volPhone: 7, bpm: 126, riff: 'x..x..x...x..x..', theme: '7 . 6 . 4 . 3 . 4 - - . 2 - - .   7 . 6 . 4 . 3 . 4 - 6 - 7 - - -',
      beat: { k: 'x...x...x...x...', s: '....x.......x...', h: 'ffxfffxfffxfffxf', o: '..............f.', b: 'rorororororororo' },
      gun: { ratio: 3.5, index: 1, len: .25 }, food: { ratio: 4, index: 1, len: .4 } },
  };
  SCALES.forEach(r => { if (OW_ROWS[r.name]) r.ow = { ...OW_DEF, ...OW_ROWS[r.name] }; });
  // the bass bus's overtones (see build). A phone or tablet speaker plays almost nothing under ~300 Hz, so there
  // the bass is driven hard into overtones and its sub is turned down; a laptop or headphones get a milder version
  const ON_PHONE = (() => { try { return /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform)); } catch (e) { return false; } })();
  const PH = ON_PHONE ? { phone: true, dry: .25, drive: 9, body: 2.5, bite: .4, out: .44, dbl: 1 } : { phone: false, dry: .5, drive: 5, body: .25, bite: .08, out: .7, dbl: 0 };   // dbl: a clean copy of each bass note two octaves up, where a phone speaker plays   // out: final level, so both land at the same loudness
  const HAND = SCALES.length;   // past this, rows are generated copies (src/gen/scales.js)
  // Generated scales past GALAXY play as a triumph (2026-12-02, Bob: "speed up and make the generated scales more
  // triumphant"): a march tempo, the copied mode turned bright, a heroic chord walk, a brass-like lead carrying the
  // theme up high and a beat. Applied once to each generated row, replacing (never editing) the nested objects it
  // shares with its hand-made template.
  const ION = [0, 2, 4, 5, 7, 9, 11];
  const BRIGHT = new Map([[MODE.minPent, MODE.majPent], [MODE.sus, MODE.majPent], [MODE.aeol, ION], [MODE.harm, ION], [MODE.phryg, MODE.lyd], [MODE.dorian, MODE.mixo], [MODE.whole, MODE.lyd]]);
  const MARCH = [[0, 5, 7, 0], [0, -4, -2, 0], [0, 5, -2, 0], [0, 7, 5, 0], [0, -3, 5, 7]];   // I-IV-V-I, I-bVI-bVII-I, ...
  function triumph(sp) {
    if (!sp || sp._tri) return; sp._tri = true;
    const h = hashStr(sp.name + ':tri');
    sp.bpm = Math.max(120, Math.min(148, Math.round(sp.bpm * 1.3)));
    sp.mode = BRIGHT.get(sp.mode) || sp.mode;
    sp.prog = MARCH[h % MARCH.length];
    sp.hat = true; sp.swing = 0; sp.vol = 0; sp.volPhone = 2.2;   // a level of its own (measured), not its template's
    sp.lead = { w: 'sawtooth', g: .05, att: .025, rel: 1.15, slide: 0, cut: 2800, reg: 76 };
    sp.mix = { ...(sp.mix || {}), lead: Math.max(.85, (sp.mix || {}).lead ?? 1), beat: Math.max(1, (sp.mix || {}).beat ?? 1), bass: Math.max(.9, (sp.mix || {}).bass ?? 1) };
  }
  const DEF_LEAD = { w: 'triangle', g: .06, att: .01, rel: 1, slide: 0, cut: 3000 };
  const DEF_THEME = '0 - . 2 . 4 - - 3 . 2 . 0 - - .   2 - . 4 . 5 - - 4 . 2 . 3 - - .';
  const S = () => SCALES[tier];
  const owRow = sp => owOn && sp && sp.ow ? sp.ow : null;   // a row's Outrun score (the default; off with ?classic or Mus.outrun(false))
  const trim = () => { let r = owRow(S()); if (!r) r = S(); else if (r.tune && !r.play) r = r.tune; else if (tier >= HAND) r = { vol: (r.vol || 0) + OW_GEN.vol, volPhone: (r.volPhone || 0) + OW_GEN.volPhone }; return 10 ** (((r.vol || 0) + (PH.phone ? r.volPhone || 0 : 0)) / 20); };   // volPhone: the phone setting's own correction   // per-scale level (dB), so scales sit at about the same loudness
  const shift = () => ((loopN - 1) * 2) % 12;                                    // one whole step up per loop
  const base = () => S().root + shift() + key;                                   // the tonic right now
  const owBpm = () => { const sp = S(), O = owRow(sp); return (O && O.bpm && tier < HAND ? O.bpm : sp.bpm); };   // a row's Outrun tempo, or its own (generated scales: always their own)
  const spb = () => 60 / (owBpm() * (1 + .04 * Math.min(loopN - 1, 5))) / 4;     // one 16th; loops run a bit faster
  const lcg = s => () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const hashStr = str => { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; };
  // the first half of each phrase uses patA, the second patB, so 8 bars don't repeat one bar's dice
  function setPattern() { const r = lcg(tier * 7919 + 13), r2 = lcg(tier * 104729 + 71); patA = Array.from({ length: 16 }, r); patB = Array.from({ length: 16 }, r2); }
  // ---------------------------------------------------------------- themes
  // '0 . 2 -' → [{ s: step, d: degree, len }] on a 32-step grid
  function parseTheme(str) {
    const tk = String(str).trim().split(/\s+/), out = [];
    tk.slice(0, 32).forEach((t, i) => {
      const last = out[out.length - 1];
      if (t === '-') { if (last && last.s + last.len === i) last.len++; }
      else if (t !== '.' && !isNaN(+t)) out.push({ s: i, d: +t, len: 1 });
    });
    return out.length ? out : parseTheme(DEF_THEME);
  }
  // a generated scale's theme: its template's, put through one or two transformations picked from its name
  function mutate(notes, seed) {
    const r = lcg(seed % 233280), n = notes.map(x => ({ ...x }));
    const ops = {
      invert() { const d0 = n[0].d; n.forEach(x => { x.d = Math.max(-3, Math.min(10, 2 * d0 - x.d)); }); },
      reverse() { const ds = n.map(x => x.d).reverse(); n.forEach((x, i) => { x.d = ds[i]; }); },
      shift() { const k = [1, 2, -1, 3][r() * 4 | 0]; n.forEach(x => { x.d += k; }); },
      retime() { for (let i = 1; i < n.length; i += 2) { const x = n[i], nx = n[i + 1]; if (x.len > 1 && (!nx || x.s + 1 < nx.s)) { x.s++; x.len--; } } },
    };
    const names = Object.keys(ops).sort(() => r() - .5), k = 1 + (r() < .6);
    names.slice(0, k).forEach(o => ops[o]());
    return n;
  }
  const themeCache = new WeakMap();
  function themeOf(sp, i) {
    const O = owRow(sp), str = (O && O.theme) || sp.theme || DEF_THEME;   // ow.theme: the Outrun set's own tune (?classic keeps the row's)
    let C = themeCache.get(sp); if (!C) themeCache.set(sp, C = new Map());
    let T = C.get(str);
    if (!T) {
      let notes = parseTheme(str);
      if (i >= HAND) notes = mutate(notes, hashStr(sp.name + ':' + sp.root + ':' + sp.bpm));
      const slots = Array(32).fill(null); notes.forEach(x => { slots[x.s] = x; });
      T = { notes, slots, last: notes[notes.length - 1], heads: new Set(notes.slice(0, 3)) };
      C.set(str, T);
    }
    return T;
  }
  const deg = (m, d) => { const n = m.length; return m[((d % n) + n) % n] + 12 * Math.floor(d / n); };
  // which variant of the theme plays in phrase bar p (0..7) at section k; null = the theme rests
  //   head: its first three notes; main; seq: one step up the mode; answer: ends on the tonic;
  //   high: an octave up with a harmony under it (the climax); low: the apex's dark echo
  function plan(k, p) {
    if (bossLive) return prey ? ['high', 'seq', 'high', 'answer'][p >> 1] : (p === 0 || p === 1) ? 'low' : null;
    switch (k) {
      case 0: return p === 4 || p === 5 ? 'head' : null;
      case 1: return p < 2 ? 'main' : p === 4 || p === 5 ? 'answer' : null;
      case 2: return ['main', 'seq', 'main', 'answer'][p >> 1];
      default: return ['high', 'seq', 'high', 'answer'][p >> 1];
    }
  }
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
  const lastHit = {}; let viaN = 0;   // viaN: sound effects played (test hook _n)
  function gate(name, gap) { if (!ac || (!offline && ac.state !== 'running')) return false; const t = ac.currentTime; if (t - (lastHit[name] || -9) < gap) return false; lastHit[name] = t; return true; }
  // the bed's budget (2026-12-03, Bob: "too busy"): shots landing, escorts landing and food are skipped once BED_MAX of
  // the always-on sounds have started in the last BED_WIN seconds (a weapon is never skipped: you pressed fire)
  const BED_MAX = 3, BED_WIN = .15;
  function bedGate(name, gap) {
    if (!gate(name, gap)) return false;
    const t = ac.currentTime; bedLog = bedLog.filter(x => t - x < BED_WIN);
    if (bedLog.length >= BED_MAX) return false;
    bedLog.push(t); return true;
  }
  const bedNote = () => { if (ac) { const t = ac.currentTime; bedLog = bedLog.filter(x => t - x < BED_WIN); bedLog.push(t); } };
  // an event steps the bed back by db for about `hold` seconds, so it reads over the chatter
  function duck(db = -7, hold = .18) {
    if (!bed) return; const t = ac.currentTime, g = bed.gain;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.setTargetAtTime(10 ** (db / 20), t, .006); g.setTargetAtTime(1, t + hold, .1);
  }
  // Sound-effect levels (dB). Reset 2026-12-03 (Bob: the sounds were "all over the place": clashing styles, levels
  // jumping, too busy, harsh) to one plan, measured as each sound's loudest 50 ms in the band a phone speaker plays
  // (above 350 Hz, dBFS) by test/sfx.html (measure(), autotrim()); before, they ran from -19 (a recipe piece, a power-up)
  // to -43.5 (METEOR) on a phone, and the flip / kill stingers were mostly a kick a phone can't play. By how often a sound
  // plays: the bed (always on) weapons -39.5, food -40, your shot landing -41, an escort's -44 (2 dB lower since CALM); feedback bump, clank,
  // dash -34, eat -30; events apex attack, recipe piece, rise -28, power-up, species caught, warp -27, hit, weak point
  // breaks -26; stingers flip -22, kill -21 (the music's own loudest 50 ms there is about -15). Each value is the trim
  // that lands its sound on the plan through the shared output stage (see build()); re-run autotrim() after changing a sound.
  const SFX_DB = { pickup: -14.9, eat: -16.3, build: -13.1, hit: -19.1, dash: 10.4, shot: 19, zap: -27.7, zapA: -24.9, power: -9.9, catch: -9.4, bump: 3, rise: -8.9, warp: -7.8, flip: -3.5, kill: -5.7, clank: -2.7, crack: -14.4, boom: -11.4 };
  const WEAPON_DB = [-20.7, -13, -28.3, -17, -16.1, -14.4, -21.3, -21.4, -19.6, -27.3, -20.7, -28.6, -19.3, -21.9];   // each weapon to -39.5 with WEAPON_ALL below
  const WEAPON_ALL = -5;   // every weapon at once, on top of its own trim (2026-12-03, Bob: "tone down the volume on the weapons")
  function via(name, db, f, to = sfxIn) {   // to: bed for the always-on sounds (they duck under events)
    const k = name + ':' + db; let n = trimNodes[k];
    if (!n) { n = trimNodes[k] = ac.createGain(); n.gain.value = 10 ** (db / 20); n.connect(to); }
    viaN++; const prev = cur; cur = n; try { f(); } finally { cur = prev; }
  }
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
    const sr = ac.sampleRate;
    // master: buses → highpass (sub rumble a phone can't play only eats headroom) → limiter → out
    master = ac.createGain(); master.gain.value = .9;
    musG = ac.createGain(); sfxG = ac.createGain(); mix = ac.createGain(); mix.gain.value = trim(); musG.connect(mix); mix.connect(master); sfxL = ac.createGain(); sfxG.connect(sfxL); sfxL.connect(master); musG.gain.value = mOn ? 1 : 0; sfxG.gain.value = sOn ? 1 : 0; cur = sfxG;
    const hp = ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 38; hp.Q.value = .7;
    const comp = ac.createDynamicsCompressor(); comp.threshold.value = -20; comp.knee.value = 8; comp.ratio.value = 6; comp.attack.value = .01; comp.release.value = .25;
    const out = ac.createGain(); out.gain.value = PH.out;   // music around -21 dBFS: comfortable on headphones at half volume
    const lim = ac.createDynamicsCompressor(); lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = .001; lim.release.value = .1;   // a fast safety catch so nothing clips
    master.connect(hp); hp.connect(comp); comp.connect(out); out.connect(lim); lim.connect(ac.destination);
    // echo + a short room. Both are nodes, not oscillators: no cost per note
    const dly = ac.createDelay(1), fb = ac.createGain(), lp = ac.createBiquadFilter();
    dly.delayTime.value = .43; fb.gain.value = .32; lp.type = 'lowpass'; lp.frequency.value = 2200;
    send = ac.createGain(); send.gain.value = .3; send.connect(dly); dly.connect(lp); lp.connect(fb); fb.connect(dly); lp.connect(master);
    mSend = ac.createGain(); mSend.gain.value = mOn ? 1 : 0; mSend.connect(send);   // music's share of the echo, muted with the music
    const rev = ac.createConvolver(), ir = ac.createBuffer(1, sr * 1.6 | 0, sr), rd = ir.getChannelData(0);
    for (let i = 0; i < rd.length; i++) { const t = i / sr; rd[i] = (Math.random() * 2 - 1) * Math.exp(-t * 3.2) * (t < .01 ? t / .01 : 1); }
    rev.normalize = true; rev.buffer = ir; const rg = ac.createGain(); rg.gain.value = .55; send.connect(rev); rev.connect(rg); rg.connect(master);
    // bass bus: dry, plus a saturated copy band-passed to 250-1600 Hz so a phone speaker
    // plays the bass's overtones and the ear fills in the fundamental
    // driven hard first: the bass and kicks are quiet, and a gentle curve at their level makes almost no overtones.
    // Two bands of overtones: a body around 350-900 Hz and a bite around 900-2000 Hz (2026-12-02, after Bob's mixes
    // took the pad and arp out, the bass bus is what carries each scale on a phone)
    bassBus = ac.createGain(); const bd = ac.createGain(); bd.gain.value = PH.dry; bassBus.connect(bd); bd.connect(musG);
    const pre = ac.createGain(), ws = ac.createWaveShaper(), curve = new Float32Array(2048);
    pre.gain.value = PH.drive;
    for (let i = 0; i < curve.length; i++) { const x = i / 1023.5 - 1; curve[i] = Math.tanh(x * 2.5) / Math.tanh(2.5); }
    ws.curve = curve; ws.oversample = '4x';
    const band = (lo, hi, g) => { const h = ac.createBiquadFilter(), l = ac.createBiquadFilter(), o = ac.createGain(); h.type = 'highpass'; h.frequency.value = lo; l.type = 'lowpass'; l.frequency.value = hi; o.gain.value = g; ws.connect(h); h.connect(l); l.connect(o); o.connect(musG); };
    bassBus.connect(pre); pre.connect(ws);
    band(350, 900, PH.body); band(900, 2000, PH.bite);   // both above ~350 Hz, where a phone speaker starts
    // one bus per layer, so a mix can set each one (Mus.mix, and a row's own `mix`). Wet layers feed the
    // echo after their fader, so a muted layer leaves no echo behind
    const bus = (to, wet = 0) => { const g = ac.createGain(); g.connect(to); if (wet) { const w = ac.createGain(); w.gain.value = wet; g.connect(w); w.connect(mSend); } return g; };
    LB = { pad: bus(musG, .25), lead: bus(musG, 1), arp: bus(musG, 1), tex: bus(musG, 1), beatH: bus(musG), beatK: bus(musG), bass: bus(bassBus), bassHi: bus(musG), apexK: bus(bassBus), apexKick: bus(musG), apexH: bus(musG, .5), sfx: sfxL };
    // (kicks, beatK and apexKick, go straight to the music bus: through the bass drive their click clipped into a crackle)
    // apex layer: kick + filtered saw ostinato, faded in and out as one, through the bass bus
    bossG = ac.createGain(); bossG.gain.value = 0; bossG.connect(LB.apexK);
    bossF = ac.createBiquadFilter(); bossF.type = 'lowpass'; bossF.frequency.value = 600; bossF.Q.value = 5; bossF.connect(bossG);
    noiseBuf = ac.createBuffer(1, sr * .5, sr); let d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    windBuf = ac.createBuffer(1, sr * 3, sr); d = windBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // the chip's waves (see chip()): pulses at three duty cycles, and a 15-bit noise register in its two modes, one
    // register step per sample (playbackRate sets its clock). Long mode is a hiss; short mode repeats every 93 steps: a metallic buzz
    PULSE = [.125, .25, .5].map(dc => { const N = 40, re = new Float32Array(N), im = new Float32Array(N); for (let n = 1; n < N; n++) { re[n] = Math.sin(2 * Math.PI * n * dc) / (Math.PI * n); im[n] = (1 - Math.cos(2 * Math.PI * n * dc)) / (Math.PI * n); } return ac.createPeriodicWave(re, im); });
    const lfsr = (tap, len) => { const b = ac.createBuffer(1, len, sr), q = b.getChannelData(0); let r = 1; for (let i = -400; i < len; i++) { r = (r >> 1) | ((((r >> tap) ^ r) & 1) << 14); if (i >= 0) q[i] = r & 1 ? .7 : -.7; } return b; };
    lfsrL = lfsr(1, 32767); lfsrS = lfsr(6, 93 * 96);
    // One output stage for every sound effect (2026-12-03, Bob: the sounds were "all over the place": clashing styles,
    // levels jumping, too busy, harsh). It grew out of the chip's stage: a highpass and a lowpass round everything (the
    // thud a phone can't play, the fizz off squares, clicks and noise), a gentle glue compressor so a pile-up doesn't
    // jump out, then the same short slapback and a touch of the music's own room on every sound, so the soft pops and
    // the chip sound like one set sitting in the music. The always-on sounds (weapons, shots landing, food) come in
    // through `bed`, which steps back for a moment whenever an event plays (duck()), so the events read clearly.
    sfxIn = ac.createGain(); bed = ac.createGain(); bed.connect(sfxIn); chipIn = bed;
    const cH = ac.createBiquadFilter(), cL = ac.createBiquadFilter(), glue = ac.createDynamicsCompressor(), so = ac.createGain();
    const sd = ac.createDelay(.3), sl = ac.createBiquadFilter(), sf = ac.createGain(), sg = ac.createGain(), sr2 = ac.createGain();
    cH.type = 'highpass'; cH.frequency.value = 190; cH.Q.value = .6; cL.type = 'lowpass'; cL.frequency.value = 3800; cL.Q.value = .5;   // 5200 until CALM: the top was where the chatter lived
    glue.threshold.value = -30; glue.knee.value = 10; glue.ratio.value = 2.5; glue.attack.value = .004; glue.release.value = .15;
    sd.delayTime.value = .082; sl.type = 'lowpass'; sl.frequency.value = 2800; sf.gain.value = .1; sg.gain.value = .07; sr2.gain.value = .14;   // CALM: slapback halved (it doubled every sound), a little more room
    sfxIn.connect(cH); cH.connect(cL); cL.connect(glue); glue.connect(so); so.connect(sfxG);
    so.connect(sd); sd.connect(sl); sl.connect(sf); sf.connect(sd); sl.connect(sg); sg.connect(sfxG);
    sfxG.connect(sr2); sr2.connect(rev);   // the room, after the sfx on/off so it mutes with them
    cur = sfxIn;
    // the kick is rendered once into a buffer: no oscillator per beat. A second partial and a click
    // give it a knock a phone can play
    kickBuf = ac.createBuffer(1, sr * .4, sr); d = kickBuf.getChannelData(0);
    for (let i = 0, ph = 0; i < d.length; i++) {
      const t = i / sr; ph += 2 * Math.PI * (50 + 130 * Math.exp(-t * 30)) / sr;
      d[i] = Math.sin(ph) * Math.exp(-t * 8) * .8 + Math.sin(ph * 2.02) * Math.exp(-t * 18) * .25
        + Math.sin(2 * Math.PI * 230 * t) * Math.exp(-t * 30) * .3                              // the knock, ~230 Hz
        + Math.sin(2 * Math.PI * 1380 * t) * Math.exp(-t * 110) * .22 * Math.min(1, t / .0003)   // a clean tonal beater a phone speaker plays (1150 until 2026-12-04: 5× the knock, a major third, wrong in a minor key; 6× is a fifth)
        + (Math.random() * 2 - 1) * Math.exp(-t * 400) * .08 * Math.min(1, t / .0005);         // a soft click, faded in
    }
    { let pk = 0; for (const v of d) pk = Math.max(pk, Math.abs(v)); for (let i = 0; i < d.length; i++) d[i] *= .95 / pk; }
    for (let i = 0, m = 64; i < m; i++) d[d.length - 1 - i] *= i / m;   // no step at the tail
    // the rest of the kit, rendered once like the kick (2026-12-02, Bob: the crackle was the snare and cymbals, which
    // were bare white-noise bursts). Cymbals: six detuned square tones, the classic drum-machine metal, filtered high
    // when played. Snare: a tuned body plus softened noise. Every hit fades in and out, so nothing ticks.
    const fin = (d, a = .0006) => { const n = a * sr | 0; for (let i = 0; i < n && i < d.length; i++) d[i] *= i / n; for (let i = 0, m = 96; i < m; i++) d[d.length - 1 - i] *= i / m; };
    const norm = d => { let pk = 0; for (const v of d) pk = Math.max(pk, Math.abs(v)); for (let i = 0; i < d.length; i++) d[i] *= .95 / (pk || 1); };
    const metal = (len, decay, wash) => {
      const b = ac.createBuffer(1, sr * len | 0, sr), d = b.getChannelData(0), F = [205.3, 304.4, 369.6, 522.7, 540, 800].map(f => f * 1.6), P = F.map(() => Math.random());
      for (let i = 0, lp = 0; i < d.length; i++) {
        const t = i / sr; let v = 0;
        for (let k = 0; k < 6; k++) { const w = 2 * Math.PI * (t * F[k] + P[k]); v += Math.sin(w) + Math.sin(3 * w) / 3 + Math.sin(5 * w) / 5 + Math.sin(7 * w) / 7; }   // squares built from 4 harmonics: no aliasing grit
        lp += .5 * ((Math.random() * 2 - 1) - lp);
        d[i] = (v / 6 * (1 - wash) + lp * wash) * Math.exp(-t * decay);
      }
      fin(d); norm(d); return b;
    };
    hatBuf = metal(.09, 55, .25); crashBuf = metal(1.6, 2.6, .5);
    snareBuf = ac.createBuffer(1, sr * .25 | 0, sr); d = snareBuf.getChannelData(0);
    for (let i = 0, lp = 0; i < d.length; i++) {
      const t = i / sr; lp += .3 * ((Math.random() * 2 - 1) - lp);   // noise softened (a one-pole lowpass takes the fizz off)
      d[i] = (Math.sin(2 * Math.PI * 190 * t) * .55 + Math.sin(2 * Math.PI * 330 * t) * .25) * Math.exp(-t * 28) + lp * 1.6 * Math.exp(-t * 17);
    }
    fin(d, .0004); norm(d);
    studio = null; owKit = null; if (owOn) owStudio();   // the Outrun studio and drum kit, only built while Outrun is on
    setPattern(); voice = makeVoice(tier); nextT = ac.currentTime + .1; sec = 0; intro = 0; welcome = false; bossT0 = -1; prey = false;
    trimNodes = {}; applyMix(.001);
  }
  // the mix: a level per layer (1 = as written), the page's or test's levels x the scale row's own `mix`
  const LAYER = { pad: ['pad'], lead: ['lead'], arp: ['arp'], bass: ['bass', 'bassHi'], beat: ['beatH', 'beatK'], tex: ['tex'], apex: ['apexK', 'apexKick', 'apexH'], sfx: ['sfx'] };
  const level = k => Math.max(0, (userMix[k] ?? 1) * (((SCALES[tier] || {}).mix || {})[k] ?? 1));
  function applyMix(tc = .05) {
    if (!LB) return; const t = ac.currentTime;
    for (const k in LAYER) LAYER[k].forEach(n => LB[n].gain.setTargetAtTime(level(k), t, tc));
    send.gain.setTargetAtTime(.3 * level('room'), t, tc);
    master.gain.setTargetAtTime(.9 * level('master'), t, tc);
  }
  // a voice = one scale's pad (+ wind), the filters its arpeggio and theme play through; each part has its
  // own crossfade gain (vg: pad, arp, lead) into its layer's bus
  function padOct(sp) { const lo = sp.root + shift() + Math.min(...sp.pad.iv); return Math.max(0, Math.ceil((53 - lo) / 12)) * 12; }
  function makeVoice(i) {
    const sp = SCALES[i], P = sp.pad, po = padOct(sp), root = sp.root + shift() + sp.prog[0] + po;
    const vg = [LB.pad, LB.arp, LB.lead].map(b => { const g = ac.createGain(); g.gain.value = 0; g.connect(b); return g; });
    const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = P.cut; f.Q.value = P.q;
    const pg = ac.createGain(); pg.gain.value = P.g * .06; f.connect(pg); pg.connect(vg[0]);
    const arp = ac.createBiquadFilter(); arp.type = 'lowpass'; arp.frequency.value = sp.arp.cut || 8000; arp.Q.value = .7; arp.connect(vg[1]);
    const L = { ...DEF_LEAD, ...(sp.lead || {}) };
    const lf = ac.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = L.cut; lf.Q.value = 1; lf.connect(vg[2]);
    const padOn = ((sp.mix || {}).pad ?? 1) > 0;   // a row mixed to pad 0 starts no pad oscillators at all
    const oscs = !padOn ? [] : P.w.map((w, k) => { const o = ac.createOscillator(); o.type = w; o.detune.value = P.det[k]; o.frequency.value = mtof(root + P.iv[k]); o.connect(f); o.start(); return o; });
    const srcs = oscs.slice();
    const lfo = (rate, depth, param) => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = rate; g.gain.value = depth; o.connect(g); g.connect(param); o.start(); srcs.push(o); };
    if (padOn && P.lfo) lfo(P.lfo[0], P.lfo[1], f.frequency);
    if (padOn && P.wind) {
      const [fr, q, gn, rate, depth] = P.wind, n = ac.createBufferSource(), nf = ac.createBiquadFilter(), ng = ac.createGain();
      n.buffer = windBuf; n.loop = true; nf.type = 'bandpass'; nf.frequency.value = fr; nf.Q.value = q; ng.gain.value = gn * .1;
      n.connect(nf); nf.connect(ng); ng.connect(vg[0]); n.start(); srcs.push(n);
      lfo(rate, depth, nf.frequency); lfo(rate * .7, gn * .08, ng.gain);
    }
    // the theme sits round MIDI 72 (L.reg), where a phone speaker is at its best
    const T = themeOf(sp, i), avg = T.notes.reduce((a, x) => a + deg(sp.mode, x.d), 0) / T.notes.length;
    const lo = Math.round(((L.reg || 72) - (sp.root + shift() + avg)) / 12) * 12;
    const V = { sp, i, vg, f, arp, lf, L, T, lo, po, oscs, srcs };
    const O = owRow(sp);
    if (O) {   // Outrun: this scale's chords, bass notes and weapon plucks, rendered once
      V.ow = O; V.owBase = base(); V.owCh = null; owPrev = null;
      const H = V.owH = owHarm(sp, O, V.owBase), d = spb(), notes = [], seen = new Set(), B = O.beat || {};
      const add = (key, len, play) => { if (!seen.has(key)) { seen.add(key); notes.push({ key, len, play }); } };
      V.owArp = V.owBase + 24 >= 70 ? 0 : 12;   // the octave of the weapon's arp and the runs: the lowest note lands round 62-73
      V.owLo = Math.round((((O.lead || OW_LEAD).reg || 74) - (sp.root + shift() + avg)) / 12) * 12;
      studio.setTempo(owBpm() * (1 + .04 * Math.min(loopN - 1, 5)));
      // the chords: a bar long each where they play as chords; in PLAY only the eat stab uses them, so a third of a second
      owPend.push(renderChords(ac.sampleRate, H.chords.map(c => c.map(x => V.owBase + x)), O.play ? .35 : 16 * d, { g: O.padG ?? .03, cut: 5200 }).then(b => { V.owCh = b; }));
      // the bass and the plucks in one offline pass: each bar's long root and the short notes its pattern uses, an FM
      // pluck on every chord tone in two octaves (the bass's filter and the pluck's decay are baked in; levels at playback)
      const letters = new Set(((B.b || OW_BASS) + (O.b0 || '')).split(''));
      H.bass.forEach((r, i) => {
        const m = V.owBase + r;
        if (letters.has('l')) add('p' + m, d * 3 + .3, (c, out, t) => bassNote(c, out, t, m, d * 3, { g: 1, cut: 420, env: 2.5, q: 3 }));
        [['r', 0], ['o', 12], ['h', H.third[i]], ['f', H.fifth[i]]].forEach(([c, o]) => { if (letters.has(c)) add('e' + (m + o), d * 1.6 + .3, (cx, out, t) => bassNote(cx, out, t, m + o, d * 1.6, { g: 1, cut: 950, env: 3.5, q: 4 })); });
      });
      // the apex fight's ostinato (owApex): each bar's root, octave, fifth and seventh, brighter and harder than the scale's bass
      const oe = owBpm() < 95 ? 1 : 2;
      H.bass.forEach((r, i) => [0, 12, H.fifth[i], H.sev[i]].forEach(o => { const m = V.owBase + r + o; add('x' + m, d * oe + .3, (c, out, t) => bassNote(c, out, t, m, d * oe * .85, { g: 1, cut: 1100, env: 4.5, q: 6, envT: .05 })); }));
      const G = O.gun || OW_DEF.gun;
      new Set(H.chords.flat().flatMap(x => [x + V.owArp, x + V.owArp + 12])).forEach(x => { const m = V.owBase + x; add('a' + m, Math.min(1.4, G.len * 6 + .15), (c, out, t) => fmNote(c, out, t, m, { g: 1, ratio: G.ratio, index: G.index, len: G.len })); });
      owPend.push(renderNotes(ac.sampleRate, notes).then(mp => { V.owN = mp; }));
    }
    return V;
  }
  // The four chords and bass roots of a row, from its own mode and bar roots (so a generated scale has them too): each
  // bar's root with the mode's nearest third, fifth and seventh, voiced inside the octave above the tonic. A root from
  // outside the mode (the generated scales' borrowed chords) gets a plain major chord with a ninth. b0: the tonic (MIDI)
  const OW_BASS = 'r.o.r.o.r.o.r.o.';
  function owHarm(sp, O, b0) {
    const pcs = sp.mode.map(x => ((x % 12) + 12) % 12), dist = (a, x) => Math.abs(((a - x) % 12 + 18) % 12 - 6);
    const near = x => pcs.reduce((a, c) => dist(c, x) < dist(a, x) - 1e-6 ? c : a, pcs[0]);
    const own = SCALES.indexOf(sp) < HAND, hc = own && O.chords, hb = own && O.bass;   // hand-written chords stay with their own scale
    const roots = hb || sp.prog, H = { chords: [], bass: [], third: [], fifth: [], sev: [] };
    for (let i = 0; i < 4; i++) {
      const r = ((roots[i % roots.length] % 12) + 12) % 12, inM = pcs.includes(r);
      const t3 = inM ? near(r + 3.6) : (r + 4) % 12, t5 = inM ? near(r + 7.1) : (r + 7) % 12, t7 = inM ? near(r + 10.4) : (r + 14) % 12;
      H.chords.push(hc ? hc[i] : [...new Set([r, t3, t5, t7])].map(x => 12 + x).sort((a, c) => a - c));
      let m = b0 + r; while (m > 42) m -= 12; while (m < 31) m += 12;   // the bass between G1 and F#2
      H.bass.push(hb ? hb[i] : m - b0); H.third.push((t3 - r + 12) % 12 || 4); H.fifth.push((t5 - r + 12) % 12 || 7); H.sev.push(inM ? (t7 - r + 12) % 12 || 10 : 10);
    }
    return H;
  }
  const owCi = p => (voice.ow.hold === 2 ? p >> 1 : p) % 4;   // which of the four chords a bar is on
  function owStudio() { if (studio || !ac) return; studio = makeStudio(ac, musG, { phone: PH.phone, playOut: mix }); studio.setPlay(sOn); owPend.push(renderKit(ac.sampleRate).then(k => { owKit = k; })); }
  function swapVoice() {   // crossfade: the old pad fades out over ~2 s under a riser; the new beat lands one bar later
    if (!ac) return;
    const t = ac.currentTime, had = !!voice;
    if (voice) {
      const v = voice; v.vg.forEach(g => { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.setTargetAtTime(0, t, .7); });
      v.srcs.forEach(o => { try { o.stop(t + 4); } catch (e) {} }); if (v.srcs[0]) v.srcs[0].onended = () => v.vg.forEach(g => g.disconnect());
    }
    setPattern(); voice = makeVoice(tier); step = had && voice.ow && voice.ow.play ? 112 : 0; welcome = step > 0; sec = 0; bossT0 = -1; prey = false; apexStage = -1; apexRat = 0; applyMix(.8);   // (Outrun: the bridge is the last bar of the eight, so the scale lands on the first bar of its chords)
    if (had) {
      intro = 16;   // pad only for a bar, then everything comes in on the downbeat
      swell(t + .02, 16 * spb() + .1, .07, 400, 3600, .97, LB.tex);
    }
  }
  function pluck(f, t, dur, g, type = 'triangle', wet = true, slide = 0, att = .006, out = cur) {
    const o = ac.createOscillator(), e = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t + dur * .9);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + att); e.gain.exponentialRampToValueAtTime(.0001, t + Math.max(dur, att + .03));
    o.connect(e); e.connect(out); if (wet && sfxWet && cur !== musG && sOn) e.connect(send); o.start(t); o.stop(t + Math.max(dur, att + .03) + .05);   // sound effects stay out of the long echo (it smeared them), except the stingers
  }
  function noise(t, dur, g, freq = 7000, buf = noiseBuf, q = 1.2, out = cur) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), e = ac.createGain();
    s.buffer = buf; s.loop = true; f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;   // loops: long hits used to run off the 0.5 s buffer and stop dead
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + Math.min(.0015, dur / 4)); e.gain.exponentialRampToValueAtTime(.0001, t + dur);   // fade in: a hard start ticks
    s.connect(f); f.connect(e); e.connect(out); s.start(t, Math.random() * .4); s.stop(t + dur + .02);
  }
  // a pop (2026-12-02, Bob: "snappy crisp sounds of pops"): a sine that snaps down from 2.4x its pitch in ~20 ms
  // and is gone in ~60 ms, with a short bright click on top. One oscillator; pitched where a phone speaker is loud
  function pop(t, f, g, dur = .06, click = .5, snap = 2.4, att = .0015) {
    const o = ac.createOscillator(), e = ac.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(f * snap, t); o.frequency.exponentialRampToValueAtTime(f, t + .02);
    e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + att); e.gain.exponentialRampToValueAtTime(.0001, t + dur);
    o.connect(e); e.connect(cur); o.start(t); o.stop(t + dur + .02);
    if (click) noise(t, .012, g * click, 6000, noiseBuf, .7);
  }
  // Hits (2026-12-02, Bob: "hit sounds need to be improved"). The old hit was a 90 Hz saw under a 400 Hz hiss, which a
  // phone speaker barely plays, and it also stood for every boss attack; shots landing were a 60 ms hiss. Now each hit
  // says what happened, pitched in the scale's key and up where a phone is loud. hi(n): that note of the key, lifted
  // into octaves at or above MIDI lo.
  const hi = (n, lo = 64) => { let m = base() + n; while (m < lo) m += 12; return mtof(m); };
  // the scale's own triad in semitones: [root, third, fifth], whatever the mode has (sus and whole-tone modes have no
  // plain third or fifth), so a fanfare never puts a major third over a minor score
  function triad() {
    const m = S().mode;
    return [0, m.includes(4) && !m.includes(3) ? 4 : m.includes(3) ? 3 : m.includes(4) ? 4 : m.includes(5) ? 5 : 2, m.includes(7) ? 7 : m.includes(6) ? 6 : 8];
  }
  const chord = (...k) => { const [r, a, b] = triad(), T = [r, a, b]; return k.map(i => T[((i % 3) + 3) % 3] + 12 * Math.floor(i / 3)); };   // chord(0,1,2,3) = root, 3rd, 5th, octave
  function hurtSnd(t) {   // you were hit: a crack, a thud that falls, and a chip "ouch" stepping down the key (2026-12-03: the
    // old sour tritone in two squares read as harsh; a fall says "hurt" on its own)
    noise(t, .035, .45, 2600, noiseBuf, .9);
    pop(t, hi(0, 55), .6, .16, 0, 3.4, .002);
    chip(t + .012, 2, rep(keyRun(4, -2, 3, 67), 3), .26, .9, 10);
    noise(t + .01, .16, .1, 1100, noiseBuf, 1.3);
  }
  // ---- the chip (2026-12-03, Bob: "the sounds of our weapons are a little off. the escorts hit sounds like a tongue
  // snab, lets get a little retro with them and have our kinda twist"). Weapons and shots landing play on a little sound
  // chip like an old console's: pulse waves (12.5 / 25 / 50% duty) and a noise register, their pitch and volume moving
  // in 60 Hz frame steps, volume in 16 levels, through the chip's own filters and slapback (chipIn, built in build()).
  // The twist: every pitch step lands on a note of this scale's own mode (keyRun), so a shot is a tiny arpeggio in the
  // key, a sweep walks down the mode instead of sliding, and rapid fire plays the key instead of a siren. Volume steps
  // are eased over ~2.5 ms (they zipped at 1 ms) and pitch steps stay sharp.
  const FR = 1 / 60;
  // one chip voice. wave: 0 / 1 / 2 = pulse 12.5 / 25 / 50%, 'n' / 's' = noise long / short. seq: one pitch per frame
  // (MIDI for pulses; for noise the register's clock in Hz), the last held to the end. Volume starts at g and is
  // multiplied by fall every frame, quantised to 16 levels; it ends at `frames` or when it reaches level 0.
  // det: cents for a second pulse a hair sharp underneath at half level, which gives a held note body and a slow beat
  function chip(t, wave, seq, g, fall = .8, frames = seq.length, fr = FR, det = 0) {
    const nz = typeof wave === 'string', src = nz ? ac.createBufferSource() : ac.createOscillator(), e = ac.createGain();
    if (nz) { src.buffer = wave === 's' ? lfsrS : lfsrL; src.loop = true; } else src.setPeriodicWave(PULSE[wave]);
    const p = nz ? src.playbackRate : src.frequency, sr = ac.sampleRate;
    let o2 = null;
    if (det && !nz) { o2 = ac.createOscillator(); o2.setPeriodicWave(PULSE[wave]); o2.detune.value = det; const h = ac.createGain(); h.gain.value = .5; o2.connect(h); h.connect(e); }
    e.gain.setValueAtTime(0, t);
    let v = 1, k = 0;
    for (; k < frames; k++) {
      const tk = t + k * fr, q = Math.round(v * 15) / 15, x = seq[Math.min(k, seq.length - 1)];
      if (!q) break;
      if (k < seq.length) { const f = nz ? Math.min(4, x / sr) : mtof(x); p.setValueAtTime(f, tk); if (o2) o2.frequency.setValueAtTime(f, tk); }
      e.gain.setTargetAtTime(g * q, tk, k ? .004 : .003); v *= fall;   // CALM: softer onsets (were .0025 / .0012)
    }
    const end = t + k * fr; e.gain.setTargetAtTime(0, end, .004);
    src.connect(e); e.connect(cur); src.start(t, nz ? Math.random() * .3 : 0); src.stop(end + .03);
    if (o2) { o2.start(t); o2.stop(end + .03); }
  }
  // notes of the key: n of them from mode degree d0, `step` degrees apart (negative falls), lifted to sit at or above MIDI lo
  const keyRun = (d0, step, n, lo = 72) => { const m = S().mode, b = base(); let o = 0; while (b + deg(m, d0) + o < lo) o += 12; return Array.from({ length: n }, (_, k) => b + deg(m, d0 + k * step) + o); };
  const rep = (a, n) => a.flatMap(x => Array(n).fill(x));   // hold each step n frames
  function zapSnd(t, ally) {   // a shot lands. Yours: a soft noise tick and a two-step blip down to the tonic; an escort's: a
    // light high plink, quieter. Always the same notes (2026-12-03: the start note used to wander round the triad, sharing
    // a counter with the weapons, which read as random pitch)
    if (ally) { chip(t, 2, keyRun(4, 0, 1, 79), .2, .55, 3); return; }   // CALM: one note, and no noise tick on yours
    chip(t, 2, keyRun(4, -4, 2, 72), .32, .62, 4);
  }
  function clankSnd(t) {   // a weak point takes a hit: armour, two bright partials that don't agree, and a click
    const f = hi(0, 79);
    pluck(f, t, .12, .22, 'triangle', false, 0, .001); pluck(f * 2.76, t, .07, .1, 'triangle', false, 0, .001);
    noise(t, .015, .2, 4500, noiseBuf, .8);
  }
  function crackSnd(t) {   // a weak point breaks: a shatter, debris, a pop that falls two octaves, a bright fifth
    noise(t, .09, .6, 3200, noiseBuf, .8); noise(t + .02, .35, .22, 800, noiseBuf, 1);
    pop(t, hi(0, 55), .8, .25, .4, 4, .002);
    pluck(hi(12, 72), t + .05, .3, .2, 'triangle', true); pluck(hi(19, 72), t + .05, .3, .15, 'triangle', true);
  }
  function boomSnd(t) {   // the apex attacks (slams, bursts, fires, spits): deep and wide, nothing sour, not you
    pop(t, hi(0, 52), .7, .32, .3, 3);
    pluck(hi(0, 60), t, .3, .24, 'square', false, .5, .004); pluck(hi(triad()[2], 60), t, .26, .14, 'square', false, .5, .004);
    noise(t, .38, .24, 950, noiseBuf, .8);
  }
  function drum(buf, t, g, hp, out, rate = 1) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), e = ac.createGain();
    s.buffer = buf; s.playbackRate.value = rate; f.type = 'highpass'; f.frequency.value = hp; e.gain.value = g;
    s.connect(f); f.connect(e); e.connect(out); s.start(t);
  }
  const hat = (t, g, out, open = 1) => drum(hatBuf, t, g, 6500, out, open > 1 ? .9 : 1.05);
  const snare = (t, g, out) => drum(snareBuf, t, g, 140, out);
  const crash = (t, g, out) => drum(crashBuf, t, g, 3500, out);
  // The drums in tune (2026-12-04, Bob: "nucleus has an off key instrument in the back"). The kit's tonal parts were at
  // fixed pitches: the kick's knock at 230 Hz (A#, a semitone under NUCLEUS's B, on every beat of its four on the floor),
  // the snare's body settling at 170 Hz, the toms on G, D and A. Against the 14 keys that put the knock off key on 5
  // scales, the snare on 4 and the toms on 5. Now each is played at the rate that lands it in the scale: the knock on the
  // nearest root or fifth, the snare on the nearest root, third or fifth, each tom on the nearest note of the mode
  // (following key changes and the apex ratchet). A row's kr / sr still say where to look (230 × kr, 170 × sr).
  const TUNE = { on: true };   // test hook (Mus._tune): off plays the kit at its old fixed pitches, for a comparison
  function inTune(f, degs) {
    if (!TUNE.on) return 1;
    const r = base() + apexRat, m = 69 + 12 * Math.log2(f / 440); let best = m, bd = 99;
    for (const dg of degs) for (let o = -4; o <= 4; o++) { const x = r + dg + 12 * o; if (Math.abs(x - m) < bd) { bd = Math.abs(x - m); best = x; } }
    return 2 ** ((best - m) / 12);
  }
  const fifthOf = () => S().mode.includes(7) ? [0, 7] : [0];
  const kickRate = (k = 1) => k * inTune(230 * k, fifthOf());
  const snRate = (k = 1) => { const md = S().mode; return k * inTune(170 * k, [0, md[2], ...(md.includes(7) ? [7] : [])]); };
  const TOM_F = [196, 147, 110];
  const tomRate = i => inTune(TOM_F[i], S().mode);
  const tomHit = (i, out, t, g) => playBuf(ac, owKit.toms[i], out, t, g, tomRate(i));
  function kick(t, g = 1, out = LB.apexKick, rate = 1) { const s = ac.createBufferSource(), e = ac.createGain(); s.buffer = kickBuf; s.playbackRate.value = kickRate(rate); e.gain.value = g; s.connect(e); e.connect(out); s.start(t); }
  // a noise band that swells up and back down over dur, filter sweeping with it (wind, risers)
  function swell(t, dur, g, f0, f1, peak = .5, out = cur) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), e = ac.createGain();
    s.buffer = windBuf; s.loop = true; f.type = 'bandpass'; f.Q.value = 2;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur * peak); f.frequency.exponentialRampToValueAtTime(f0, t + dur);
    e.gain.setValueAtTime(.0001, t); e.gain.exponentialRampToValueAtTime(g, t + dur * peak); e.gain.exponentialRampToValueAtTime(.0001, t + dur);
    s.connect(f); f.connect(e); e.connect(out); s.start(t, Math.random() * 2); s.stop(t + dur + .05);
  }
  function pick(style, k, n, s, bar, pat) {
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
    cur = musG; try { playStep0(s, t); } finally { cur = sfxIn; }
  }
  // section from intensity, with a little hysteresis so a hit doesn't flicker the arrangement
  function nextSection() {
    const up = [.2, .48, .78], down = [.12, .4, .7];
    let k = sec;
    while (k < 3 && inten >= up[k]) k++;
    while (k > 0 && inten < down[k - 1]) k--;
    if (welcome) { if (inten >= up[0]) welcome = false; else k = Math.max(k, 1); }   // just arrived over the bridge (owBridge): the scale opens on its groove, not its sparse section
    return k;
  }
  function playStep0(s, t) {
    const sp = S(), d = spb(), q = s % 16, p = (s / 16 | 0) % 8, root = base() + sp.prog[p % sp.prog.length], m = sp.mode, n = m.length;
    const pat = p < 4 ? patA : patB, beat = !!sp.hat;
    if (q === 0) {
      sec = nextSection();
      voice.oscs.forEach((o, k) => o.frequency.setTargetAtTime(mtof(root + voice.po + sp.pad.iv[k]), t, sp.pad.glide || .03));
    }
    if (intro > 0) {   // the bar after a scale change. Classic: pad and riser only. Outrun: the bridge (owBridge)
      intro--;
      if (voice.ow && voice.ow.play && studio) owBridge(15 - intro, t, d);
      else if (intro === 0) { crash(t + d, .09, LB.beatH); kick(t + d, .5, LB.beatK); }
      return;
    }
    // apex layer timing: how long it has been here
    if (bossLive && bossT0 < 0) bossT0 = t;
    if (!bossLive) bossT0 = -1;
    const bt = bossT0 < 0 ? 0 : t - bossT0, stage = !bossLive ? -1 : prey ? 3 : bt < 6 ? 0 : bt < 20 ? 1 : 2;
    if (voice.ow) { if (bossLive) return owApex(s, t, q, p, d, bt); apexStage = -1; apexRat = 0; return owStep(s, t, q, p, d); }   // Outrun, and its apex fight
    // theme
    const on = k => level(k) > 0;
    const v = on('lead') ? plan(sec, p) : null, T = voice.T;
    if (v && t >= stingUntil) {
      const x = T.slots[(p % 2) * 16 + q];
      if (x && (v !== 'head' || T.heads.has(x)) && (v !== 'low' || T.heads.has(x))) {
        const L = voice.L; let dd = x.d, g = L.g, o = voice.lo;
        if (v === 'seq') dd += n > 6 ? 2 : 1;
        if (v === 'answer' && x === T.last) dd = n * Math.round(dd / n);
        if (v === 'head') g *= .75;
        if (v === 'low') { o -= 12; g *= .9; }
        if (v === 'high') o += 12;
        const f0 = mtof(base() + o + deg(m, dd)), len = Math.max(.09, x.len * d * L.rel);
        pluck(f0, t, len, g, L.w, true, L.slide || 0, L.att, voice.lf);
        if (v === 'high' && p >= 4) pluck(mtof(base() + o + deg(m, dd - (n > 6 ? 2 : 1))), t, len, g * .55, L.w, true, L.slide || 0, L.att, voice.lf);   // harmony
      }
    }
    // bass (the apex ostinato takes its place once it has built up)
    const B = sp.bass, bn = B.shape[q];
    if (stage < 1 && bn !== null && on('bass')) {
      const bf = mtof(root + 12 * (B.oct || 0) + bn), bg = B.g * (sec ? .6 + inten * .4 : .6);
      pluck(bf, t, B.dur * d, bg, B.w, false, B.slide || 0, B.att, LB.bass);
      if (PH.dbl) pluck(bf * 4, t, Math.min(B.dur, 3) * d, bg * PH.dbl, 'triangle', false, B.slide || 0, Math.max(.004, B.att || 0), LB.bassHi);
    }
    else if (stage < 1 && sec && p === 7 && q === 14 && on('bass')) pluck(mtof(base() + sp.prog[0] - 1), t, 1.5 * d, B.g * .7, B.w, false, 0, B.att, LB.bass);   // walk into the next phrase
    // arpeggio, quiet while a stinger plays, thinner under the theme and the apex layer
    const A = sp.arp, ev = A.every || 1, thin = (v ? Math.max(.25, .7 - 1.2 * T.notes.length / 32) : 1) * (sec === 0 ? .6 : 1) * (stage === 0 ? 0 : stage > 0 && stage < 3 ? .4 : 1);
    if (arpOn && on('arp') && t >= stingUntil && s % ev === 0 && pat[q] < (A.dens + inten * A.up) * thin) {
      const idx = pick(A.style, A.len ? s % A.len : s / ev | 0, n, s, p, pat);
      pluck(mtof(root + 12 * A.oct + m[idx % n] + 12 * Math.floor(idx / n)), t, A.dur * d, A.g, A.w, true, A.slide || 0, A.att, voice.arp);
    }
    // texture
    if (on('tex')) switch (sp.tex) {
      case 'click': if (pat[(q + 3) % 16] < .55) noise(t, .014, .03 + inten * .025, 7000 + pat[q] * 5000, noiseBuf, 1.2, LB.tex); break;
      case 'bubble': if (q % 2 && pat[(q + 9) % 16] < .16 + inten * .2) pluck(mtof(root + 24 + m[(s * 7) % n]), t, .14, .03, 'sine', true, 2.4, .004, LB.tex); break;
      case 'gust': if (s % 32 === 8) swell(t, 20 * d, .05 + inten * .05, 300, 1800 + inten * 2000, .45, LB.tex); break;
      case 'sparkle': if (q % 4 === 3 && pat[(q + 5) % 16] < .2 + inten * .25 + (sec === 3) * .2) pluck(mtof(root + 48 + m[(s * 3) % n]), t, 1.4, .012, 'sine', true, 0, .004, LB.tex); break;
    }
    if (bossLive) { if (on('apex')) bossStep(s, t, q, p, root, bt, stage, m, n, d); }
    else if (beat && on('beat')) {
      // the beat grows with the section: a kick a bar → two with a push → four on the floor
      if (sec >= 1 && (q === 0 || (sec >= 2 && q === 8) || (sec >= 2 && q === 10 && p % 2) || (sec === 3 && q % 4 === 0))) kick(t, sec === 1 ? .35 : .45, LB.beatK);
      if (sec >= 1 && q % 4 === 2) hat(t, .04 + .03 * inten, LB.beatH);
      if (sec >= 2 && q % 2 === 1 && pat[(s + 5) % 16] < (sec === 3 ? .8 : .45)) hat(t, .02, LB.beatH);
      if (sec >= 2 && (sp.bpm >= 100 ? q % 8 === 4 : q === 8)) snare(t, .09, LB.beatH);   // the snare on the backbeat
      if (sec >= 1 && p === 7 && q >= 12) snare(t, .025 + (q - 12) * .015, LB.beatH);   // a snare roll into the next phrase
    } else if (sec >= 2 && on('beat')) {
      if (q % 8 === 6 && pat[(q + 2) % 16] < .7) noise(t, .04, .014, 1400, noiseBuf, 6, LB.beatH);   // a soft wooden tick
      if (p === 7 && q === 0) swell(t, 16 * d, .035, 500, 3000, .95, LB.tex);                       // breathe into the next phrase
    }
    if (sec >= 2 && p === 0 && q === 0 && !bossLive && on('beat')) crash(t, .045, LB.beatH);   // a crash on the phrase's downbeat
    // danger: a heartbeat through the bass bus, so it's felt on a phone too
    if (danger > .12 && !bossLive && (s % 16 === 0 || s % 16 === 3)) kick(t, (.35 + .4 * danger) * (s % 16 ? .7 : 1), LB.beatK, .85);
  }
  // ---- OUTRUN score, one 16th step (plan ../plans/sound-overhaul-outrun.md). The same sections as the old score:
  // SPARSE filtered chords, a bass pulse, the theme's head on an FM bell; GROOVE kick, gated snare, octave bass, an FM
  // arp, the chords pumping on the kick; FULL the theme on the gliding saw lead with its echo, 16th hats, a crash a phrase,
  // toms into the next; CLIMAX the lead an octave up with a harmony. Chords are buffers rendered in makeVoice and
  // played at the right pitch (playbackRate follows key and loop changes); only bass, lead and plucks are live.
  // The bridge between scales, OUTRUN · PLAY (2026-12-03, Bob: "everything sounds great but the transitions between
  // level abruptly end"). The old scale's beat stopped dead where the zoom starts, then came a bar of nothing, a crash
  // and the new scale at its sparsest (and the rise that opens the zoom played as the old calm plucks, because the new
  // scale's notes were still rendering). Now that bar is a bridge at the new tempo with no pitches of its own, under
  // the rise's run up the new mode: kick on the beat, hats in 8ths then 16ths, toms falling through the last two beats,
  // a riser the whole way; then the new scale lands on its downbeat: crash, kick and its first chord on bells (the
  // chord stab under them went with the rest, see the note over jamCrack).
  // And it opens on its groove (`welcome`, in nextSection) until the level's own intensity reaches it: straight into
  // the sparse section the level fell 10 dB after the landing (PLANET into STAR, 25), which still read as the music
  // ending. The sparse section is now only the start of a run and the start of a scale you were sent back to.
  // Levels in STING (bridge, land).
  function owBridge(i, t, d) {
    const st = studio, K = STING.bridge;
    if (i % 4 === 0) { kick(t, .3 * K, st.drums); if (owKit) playBuf(ac, owKit.click, st.drums, t, .4 * K); }
    if (i >= 8 || i % 2 === 0) hat(t, (.05 + .003 * i) * K, st.drums);
    if (i >= 8 && owKit) { const tom = [0, -1, 0, -1, 1, 1, 2, 2][i - 8]; if (tom >= 0) tomHit(tom, st.drums, t, (.26 + .025 * (i - 8)) * K); }
    if (i === 0) swell(t, 16 * d, .03 * K, 500, 5000, .97, st.drums);
    if (i === 15) owLand(t + d);
  }
  function owLand(t) {
    const V = voice, K = STING.land, k = (V.ow.noteG ?? 1) * K, ch = V.owH.chords[0], b = base() + V.owArp + 12;
    crash(t, .1 * K, studio.pPerc); kick(t, .4 * K, studio.pPerc); if (owKit) playBuf(ac, owKit.click, studio.pPerc, t, .5 * K);
    ch.forEach((x, i) => { let m = b + x; while (m > 96) m -= 12; ring(studio.pBell, t + i * .012, m, { g: .055 * k, ratio: 3.5, index: 1.6, len: .8, pan: ch.length > 1 ? i / (ch.length - 1) * 1.2 - .6 : 0 }); });
  }
  function owStep(s, t, q, p, d, hunt, fk) {   // hunt: the apex fight's last stage (owApex), the climax with the tune on the lead; fk: a section the fight asks for
    const sp = S(), O = sp.ow, V = voice, st = studio, H = V.owH, bar = owCi(p), b = base() + apexRat, k = hunt ? 3 : fk ?? sec, m = sp.mode, n = m.length, P = O.parts || {}, B = O.beat || {};
    // PLAY (O.play): a beat and a bass only (Bob, 2026-12-03: "lets not have the soft chords under"); the game plays the
    // rest (jam below). A part can still be forced on or off (parts: 1 / 0)
    const play = !!O.play, on = x => P[x] != null ? P[x] !== 0 : !(play && (x === 'chords' || (x === 'lead' && !hunt) || x === 'arp'));
    const at = str => str ? str[(p * 16 + q) % str.length] : '.';   // this step of a pattern
    const lv = c => c === 'x' ? 1 : c === 'f' ? (k >= 2 ? 1 : 0) : c === 'c' ? (k === 3 ? 1 : 0) : c === 'g' ? (k >= 2 ? .35 : 0) : 0;
    if (q === 0 && V.owCh && on('chords') && (O.hold !== 2 || p % 2 === 0)) playBuf(ac, V.owCh[bar], st.chords, t, [.75, .9, 1, 1][k], 2 ** ((b - V.owBase) / 12));
    // bass: long roots while the scale is sparse, then its own line
    const rate = 2 ** ((b - V.owBase) / 12), N = V.owN, br = V.owBase + H.bass[bar], bc = at(k === 0 ? O.b0 || OW_DEF.b0 : B.b || OW_BASS);
    if (bc !== '.' && on('bass') && N) playBuf(ac, N.get(bc === 'l' ? 'p' + br : 'e' + (br + (bc === 'o' ? 12 : bc === 'h' ? H.third[bar] : bc === 'f' ? H.fifth[bar] : 0))), st.bass, t, (O.bassG ?? .065) * (k ? .9 + inten * .2 : 1), rate);
    // drums: the scale's own patterns
    if (on('drums')) {
      const kc = at(B.k || 'x.......x.......'), kr = B.kr || 1;
      if (k === 0) {   // PLAY: never without a beat, even at the start of a scale
        if (play && kc === 'x' && q % 8 === 0) { kick(t, .22, st.drums, kr); if (owKit) playBuf(ac, owKit.click, st.drums, t, .3); }
        if (play && at(O.h0 || OW_DEF.h0) === 'x') hat(t, .05, st.drums);
      } else {
        let g = lv(kc);
        if (g) { kick(t, (k === 1 ? .28 : .34) * g, st.drums, kr); if (owKit) playBuf(ac, owKit.click, st.drums, t, (O.clickG ?? .5) * g); st.duck(t, O.duck ?? .5, d * 3); }
        g = lv(at(B.s || '....x.......x...')); if (g && owKit) playBuf(ac, owKit.snare, st.drums, t, (O.snareG ?? .85) * (k === 1 ? .8 : 1) * g, snRate(B.sr || 1));
        g = lv(at(B.o)); if (g) hat(t, (.08 + .04 * inten) * g, st.drums, 2);
        g = lv(at(B.h)); if (g) hat(t, .04 * g, st.drums);
        if (k >= 2 && p === 0 && q === 0) crash(t, .07, st.drums);
        if (p === 7 && q >= 12 && owKit) { if (k >= 2) tomHit([0, 1, 1, 2][q - 12], st.drums, t, .28); else if (q === 14) playBuf(ac, owKit.snare, st.drums, t, .05, snRate()); }
        if (k >= 2 && p === 7 && q === 0) swell(t, 16 * d, .025, 500, 4000, .95, st.drums);
      }
    }
    // the theme
    const v = hunt ? (p >= 6 ? 'answer' : 'main') : plan(k, p), T = V.T;   // the hunt: the tune as written, then its answer (see A CALMER END)
    if (v && t >= stingUntil && on('lead')) {
      const x = T.slots[(p % 2) * 16 + q];
      if (x && (v !== 'head' || T.heads.has(x))) {
        let dd = x.d, o = V.owLo;
        if (v === 'seq') dd += n > 6 ? 2 : 1;
        if (v === 'answer' && x === T.last) dd = n * Math.round(dd / n);
        if (v === 'high') o += 12 * (O.lead.lift ?? 1);
        const mm = b + o + deg(m, dd), len = Math.max(.1, x.len * d * .95);
        if (v === 'head') ring(st.bell, t, mm + 12, { g: O.bellG ?? .035, ratio: 3.5, index: 2.2, len: .35 });
        else {
          leadNote(ac, st.lead, t, mm, len, { ...O.lead, g: O.lead.g * (hunt ? .75 : 1), lfo: st.vib }, owPrev); owPrev = mm;
          if (v === 'high' && p >= 4) leadNote(ac, st.lead, t, b + o + deg(m, dd - (n > 6 ? 2 : 1)), len, { ...O.lead, g: O.lead.g * (hunt ? .38 : .5), glide: 0, lfo: st.vib });
        }
      }
    }
    // the arp: FM plucks on the chord, eighths in the groove, sixteenths after; thinner under the theme
    const ch = H.chords[bar];
    if (k >= 1 && on('arp') && t >= stingUntil && (k >= 2 || q % 2 === 0) && (p < 4 ? patA : patB)[q] < (.6 + inten * .35) * (v ? .55 : 1)) {
      const i = k >= 2 ? q : q >> 1;
      if (N) playBuf(ac, N.get('a' + (V.owBase + ch[i % ch.length] + V.owArp + (k >= 2 && i % 8 >= 4 ? 12 : 0))), st.arp, t, O.arpG ?? .14, rate, i % 2 ? .35 : -.35);
    }
    if (danger > .12 && !hunt && fk == null && (s % 16 === 0 || s % 16 === 3)) kick(t, (.35 + .4 * danger) * (s % 16 ? .7 : 1), st.drums, .85);
  }
  // ---- the apex fight, OUTRUN · PLAY (2026-12-03, Bob: "now do the apex fight in this style"). The scale's own beat
  // stops and the apex brings its own; you still play the notes (jam). (That was v50-v52: see THE SCALE'S BEAT STAYS below.)
  //  0 arrival (6 s): a heartbeat kick over a low held root, nothing else
  //  1 the drive (to 20 s): four on the floor, an ostinato bass on the bar's root (root, octave, fifth, seventh), offbeat hats
  //  2 the ratchet: 16th hats and the gated snare; the bass and every note you play step up a semitone every 4 bars
  //    (to +3), each step under a riser
  //  3 the hunt (you outgrew it): back in key, the scale's own beat at its climax, and the tune plays itself on the lead
  // A stage starts on a bar line (the hunt on a beat), after a tom fill. Levels: OW_APEX on top of the scale's own trim.
  // THE SCALE'S BEAT STAYS (APEX.own; 2026-12-03, Bob: "the boss music really fucks with our new music"). The apex no
  // longer brings a beat of its own: the scale's beat and bass never stop, and the fight is that beat's own arc.
  //  0 arrival: the scale's sparse section (soft kick, hats, long bass roots) with a heartbeat's second thump
  //  1 the drive: the scale's beat at its fullest, in on a crash after a tom fill
  //  2 the ratchet: the same, with extra hats; the bass and every played note still step up a semitone every 4 bars
  //  3 the hunt: as before (the tune on the lead)
  // A CALMER END (2026-12-04, Bob, after the album: "lets also tone the the complexicty of the songs. seems to get to
  // crazy towards the end"). A scale's end is the fight, and it piled up: the beat at its fullest, then the ratchet's
  // extra 16th hats and three key changes (a semitone on entering it, another every 4 bars, each under a riser and a
  // crash), then the hunt with the tune on the lead in three shapes (the tune, the tune a step up, the tune with a
  // harmony under it) while your weapon and the food bells keep playing. Now:
  //  the ratchet is ONE step up, held (APEX.steps; it was up to 3), with no risers and no extra hats (APEX.hats)
  //  the hunt plays the tune as written, three times, then its answer: no step up, no harmony (owStep)
  const APEX = { own: true, steps: 1, hats: false };   // test hook (Mus._apex): own off plays the apex's own beat, as v50-v52 did; steps: semitones the ratchet climbs; hats: its extra 16th hats
  const apexAt = bt => prey ? 3 : bt < 6 ? 0 : bt < 20 ? 1 : 2;
  function owApex(s, t, q, p, d, bt) {
    const V = voice, O = V.ow, st = studio, H = V.owH, B = O.beat || {}, bar = owCi(p), G = OW_APEX * (PH.phone ? OW_APEX_PHONE : 1) * (O.apexG ?? 1), want = apexAt(bt);
    if (want !== apexStage && (apexStage < 0 || q === 0 || (want === 3 && q % 4 === 0))) {
      if (apexStage >= 0 && want >= 1) crash(t, .08 * G, st.drums);
      if (want === 2) apexBars = 0;
      apexStage = want;
    }
    if (apexStage === 3) { apexRat = 0; return owStep(s, t, q, p, d, true); }
    const own = APEX.own;
    if (q >= 12 && owKit && !prey && apexAt(bt + (16 - q) * d) > apexStage && !(own && apexStage >= 1 && p === 7)) tomHit([0, 1, 1, 2][q - 12], st.drums, t, .3 * G);   // a fill into the next stage (the scale's beat has its own at the end of a phrase)
    if (apexStage === 0) {
      apexRat = 0;
      if (own) {
        owStep(s, t, q, p, d, false, 0);
        if (q === 3 || q === 11) { kick(t, .26 * G, st.drums, .85); if (owKit) playBuf(ac, owKit.click, st.drums, t, .3 * G); }
        return;
      }
      if (q === 0 || q === 3 || q === 8 || q === 11) { kick(t, (q % 8 ? .32 : .48) * G, st.drums, .85); if (owKit) playBuf(ac, owKit.click, st.drums, t, (q % 8 ? .35 : .6) * G); }
      if (q === 0) bassNote(ac, st.bass, t, base() + H.bass[bar], 15 * d, { g: .042 * G, cut: 320, env: 2, q: 2, envT: .3 });
      return;
    }
    const hard = apexStage === 2;
    if (hard && q === 0) {   // the ratchet: up a semitone every 4 bars
      const r = Math.min(APEX.steps, 1 + (apexBars >> 2));
      if (r !== apexRat && apexBars) crash(t, .07 * G, st.drums);
      apexRat = r;
      if (apexBars % 4 === 0 && r < APEX.steps) swell(t, 64 * d, .03 * G, 400, 5000, .98, st.drums);
      apexBars++;
    }
    if (!hard) apexRat = 0;
    if (own) {
      owStep(s, t, q, p, d, false, 3);
      if (hard && APEX.hats && (O.hold === 2 ? q % 4 === 2 : q % 2 === 1)) hat(t, .035 * G, st.drums);
      return;
    }
    if (q % 4 === 0) { kick(t, (hard ? .36 : .3) * G, st.drums, B.kr || 1); if (owKit) playBuf(ac, owKit.click, st.drums, t, .5 * G); }
    if (q % 4 === 2) hat(t, (hard ? .09 : .07) * G, st.drums, 2);
    if (hard && q % 2 === 1) hat(t, .035 * G, st.drums);
    if (hard && q % 8 === 4 && owKit) playBuf(ac, owKit.snare, st.drums, t, .8 * G, snRate(B.sr || 1));
    const oe = owBpm() < 95 ? 1 : 2;
    if (s % oe === 0 && V.owN) {
      const o = [0, 0, 12, 0, H.fifth[bar], 0, H.sev[bar], 12][(s / oe | 0) % 8];
      playBuf(ac, V.owN.get('x' + (V.owBase + H.bass[bar] + o)), st.bass, t, (hard ? .08 : .065) * G, 2 ** ((base() - V.owBase + apexRat) / 12));
    }
  }
  // PLAY (2026-12-03, Bob: "can we just have good beats for each level and the game elements become the notes?").
  // A row with ow.play has a beat and a bass and nothing else: the game plays the rest, on the beat's grid.
  //  food = the scale's tune, one note a food, on an FM bell. Food lies in trails, one phrase of the tune each, and a
  //  trail's food plays its own note; loose food carries on from there (a pause starts the tune again)
  //  your weapon = the scale's riff up the bar's chord; held fire sounds only on the riff's steps (jamGun)
  //  a shot landing = a hi-hat tick (an escort's a little louder, a weak point hit a harder tick with a click) · eating makes no sound (see below)
  //  recipe piece / power-up / species caught = a run up the bar's chord, in 16ths
  //  the apex fight (owApex) is the scale's own beat. The apex itself makes no sound (Bob, 2026-12-03: "lets just remove
  //  them. don't think we need them"): a hit on a weak point ticks like any shot landing, a weak point breaking is jamCrack
  //  stingers: jamModeRun (rise, warp), jamFlip, jamKill · your dash: jamDash · being hit makes no sound (see below)
  const JAM = { snap: true };   // test hook (Mus._jam): snap off plays every note the moment it happens
  let jamLast = {};
  // jamV: the Outrun voice even while its notes are still rendering (the moment after a scale change): enough for the
  // sounds that need none of them, the lead and the bells (rise, warp). jam: once its notes are there.
  const jamV = () => voice && voice.ow && voice.ow.play && studio && (offline || ac.state === 'running') ? voice : null;
  const jam = () => { const v = jamV(); return v && v.owN ? v : null; };
  // the first place on the grid (32nds: at most ~70 ms away) at or after now. One `name` sound per `per` 16ths: if its
  // place is taken it moves to the next free 16th, and is dropped (null) if that is more than a 16th and a half away
  function slot(name, per = 1) {
    const d = spb(), g = d / 2, t = now(), ok = JAM.snap && nextT > t - .5;
    let ts = ok ? nextT - Math.floor((nextT - t) / g) * g : t;
    const min = (jamLast[name] ?? -9) + d * per - .002;
    if (ts < min) { ts = ok ? nextT - Math.floor((nextT - min) / d) * d : min + .002; if (ts - t > d * 1.5) return null; }
    jamLast[name] = ts; viaN++; return ts;
  }
  // the bar and 16th a moment falls in
  function where(ts) { const back = Math.ceil((nextT - ts) / spb() - 1e-3), s = ((step - back) % 128 + 128) % 128; return { q: s % 16, p: (s / 16 | 0) % 8 }; }
  const jamRate = J => 2 ** ((base() - J.owBase + apexRat) / 12);   // apexRat: the apex fight's ratchet lifts every played note with it
  function jamFood(J, note) {   // note: the place in the tune a trail's food carries (game.js foodTrail); loose food carries on from the last one
    // a synth voice plays food at most every BELL.every 16ths (4 = once a beat, Bob's pick after "too many notes"); the rest are silent
    const ts = slot('food', BELL.kind === 'glass' ? 1 : BELL.every); if (ts == null) return;
    if (note != null) pickRun = note; else if (ts - pickLast > 2.2) pickRun = 0;
    pickLast = ts;
    const T = J.T, x = T.notes[pickRun++ % T.notes.length];
    const F = J.ow.food || OW_DEF.food;
    const m = base() + apexRat + J.owLo + deg(J.sp.mode, x.d), mono = BELL.kind === 'lead' || BELL.kind === 'square';
    ringing = ringing.filter(v => v.end > ts);
    if (mono) { for (const v of ringing) v.cut(ts); ringing = []; } else if (ringing.length >= RING_MAX) ringing.shift().cut(ts);   // the mono lead: one note at a time
    const prev = mono && ts - monoT < .9 ? monoPrev : null; monoPrev = m; monoT = ts;
    ringing.push(ring(studio.pBell, ts, m, { g: (J.ow.foodG ?? .05) * (J.ow.noteG ?? 1), ratio: F.ratio, index: F.index, len: F.len, pan: mono ? 0 : pickRun % 2 ? -.25 : .25, prev }));
  }
  // Your weapon (2026-12-03, Bob: the weapons need to be "less constant"): held fire no longer sounds every shot. It plays
  // the scale's riff (ow.riff, 16ths like the beat's patterns): a shot sounds on the next step the riff marks, if that is
  // within two 16ths and free; the rest are silent. A first shot after a pause, and a charged shot, always sound at once.
  // The notes climb the bar's chord in the order the riff's steps come, so each scale's riff is the same little figure.
  function jamGun(J, strong) {
    const O = J.ow, d = spb(), t = now(), pat = O.riff || OW_RIFF, fresh = strong || t - (jamLast.gunTry ?? -9) > .4;
    jamLast.gunTry = t; let ts;
    if (fresh || !JAM.snap || !(nextT > t - .5)) { ts = slot('gun'); if (ts == null) return; }
    else {
      const t16 = nextT - Math.floor((nextT - t) / d) * d, w0 = where(t16), i = w0.p * 16 + w0.q; let k = 0;
      while (k < 3 && pat[(i + k) % pat.length] !== 'x') k++;
      if (k === 3) return; ts = t16 + k * d; if (ts <= (jamLast.gun ?? -9) + .002) return;
      jamLast.gun = ts; viaN++;
    }
    const w = where(ts), ch = J.owH.chords[owCi(w.p)], pos = (w.p * 16 + w.q) % pat.length, L = ch.length; let ord = 0;
    for (let j = 0; j < pos; j++) if (pat[j] === 'x') ord++;
    playBuf(ac, J.owN.get('a' + (J.owBase + ch[ord % L] + J.owArp + (ord % (L * 2) >= L ? 12 : 0))), studio.pArp, ts, (O.gunG ?? .125) * (O.noteG ?? 1) * (strong ? 1.3 : 1), jamRate(J) * (strong ? 2 : 1), ord % 2 ? .3 : -.3);
  }
  // Turned up 2026-12-03 (Bob: "turn up weak point and escort hits"): an escort's shot landing was a hat at .03 (alone,
  // -54 dBFS in the band a phone plays; yours -49), and a weak point hit was the same tick as any shot of yours.
  function jamZap(J, ally) { const ts = slot(ally ? 'zapA' : 'zap', ally ? 2 : 1); if (ts != null) hat(ts, ally ? TICK.ally : TICK.zap, studio.pPerc); }
  function jamWeak(J) { const ts = slot('clank', 1); if (ts == null) return; hat(ts, TICK.weak, studio.pPerc); if (owKit) playBuf(ac, owKit.click, studio.pPerc, ts, TICK.click, 1.5); }   // a weak point is hit: a harder tick, with the kit's click
  const TICK = { zap: .055, ally: .07, weak: .16, click: .06 };   // hat levels, and the click under a weak point hit
  // No chord stab (2026-12-03, Bob: "you need to change eat ... weak point breaks. its this chord the is eveything ..
  // anothying. sounds like steve winwoods"). The bar's chord on gated saws, cut dead after a fifth of a second (jamStab),
  // was the eat, the weak point breaking, the end of the flip, the kill and the landing after a scale change: one
  // synth-brass stab on everything. It is gone, and each of the five has its own shape:
  //  eat: (was a gulp: a thump, the low tom bent down, two quick plucks up the bar's chord. Removed, see below)
  //  a weak point breaks: a crash and a kick, bells falling down the bar's chord like shards, and the toms falling away
  //  flip: the lead's run up the chord ends on its next note, held (jamFlip) · kill and landing: the bells alone (jamKill, owLand)
  // No eat and no hit sound (2026-12-03, Bob, after hearing the album: "lets take out the hit sounds", "and eat", "there
  // is a thud i keep hear on nucleaus at 0:19", which was the eat's kick and low tom; then "take them out of the game
  // too"). Both were a thud (a kick and the low tom) with a few notes on top, at once or on the next 16th, over a beat
  // that already has a kick. In the Outrun set Mus.eat() and Mus.hit() are silent, from the first moment (jamV, not jam:
  // the calm pop-pop must not sound while a scale's notes are still rendering). ?classic keeps its own. The kill keeps
  // its bells, crash and toms (jamKill); only the eat that sounded with it is gone.
  function jamCrack(J) {
    const ts = slot('crack', 4) ?? now(), d = spb(), ch = J.owH.chords[owCi(where(ts).p)], k = (J.ow.noteG ?? 1) * STING.crack, b = base() + apexRat + J.owArp + 12;
    crash(ts, .12, studio.pPerc); kick(ts, .35, studio.pPerc);
    [...ch].reverse().forEach((x, i) => { let m = b + x; while (m > 96) m -= 12; ring(studio.pBell, ts + i * d / 2, m, { g: .05 * k, ratio: 3.5, index: 2.2, len: .3, pan: i % 2 ? .4 : -.4 }); });
    if (owKit) [0, 1, 2].forEach(i => tomHit(i, studio.pPerc, ts + (i + 1) * d, .32 - i * .04));
  }
  function jamRun(J, name, n, bell) {
    const ts = slot(name, 4); if (ts == null) return;
    const O = J.ow, d = spb(), ch = J.owH.chords[owCi(where(ts).p)], b = base() + apexRat, L = O.lead || OW_LEAD;
    for (let i = 0; i < n; i++) {
      const m = b + ch[i % ch.length] + 12 * (i / ch.length | 0) + J.owArp, t = ts + i * d;
      if (bell) ring(studio.pBell, t, m, { g: .05 * (O.noteG ?? 1), ratio: 3.5, index: 2, len: .3, pan: i % 2 ? .3 : -.3 });
      else leadNote(ac, studio.pLead, t, m, d * .9, { ...L, g: L.g * .9 * (O.noteG ?? 1), glide: 0, lfo: studio.vib });
    }
  }
  // Hits and stingers, OUTRUN · PLAY (2026-12-03, Bob: "now do the hits and stingers in this style"). The studio's own
  // voices, in the bar's chord or the scale's mode, on the beat's grid.
  //  you were hit: no sound (removed, see the note over jamCrack)
  //  rise (the apex arrives, a banner, a level event): a run up the mode on the lead in 16ths over a riser, the top note held
  //  warp (the loop wraps): two octaves of the mode on bells over a riser
  //  flip (you are the bigger one now): kick and crash, six notes up the bar's chord, two toms, then the run's next
  //    note held, a crash and a kick two beats on
  //  kill (the apex is eaten; the recipe run sounds with it): crash, kick and the toms falling, then the
  //    bar's chord on bells with a crash and a kick a beat on
  const STING = { rise: 1, warp: 2.2, flip: 1.2, kill: 1.6, dash: 1.1, bridge: 1, land: 1.5, crack: 1, gulp: 1, ouch: 1 };   // each one's level (Mus._sting): set so each sits 3-6 dB over the beat in the band a phone plays (test/outrun.html, Hits and stingers)
  function jamModeRun(J, name, n, bell) {
    const ts = slot(name, 4) ?? now(), d = spb(), m = J.sp.mode, L = J.ow.lead || OW_LEAD, k = (J.ow.noteG ?? 1) * (bell ? STING.warp : STING.rise), b = base() + apexRat + J.owLo;
    for (let i = 0; i < n; i++) {
      const last = i === n - 1, t = ts + i * d; let mm = b + deg(m, i); while (mm > 98) mm -= 12;
      if (bell) ring(studio.pBell, t, mm, { g: .045 * k, ratio: 3.5, index: 1.8, len: last ? .5 : .22, pan: i % 2 ? .3 : -.3 });
      else leadNote(ac, studio.pLead, t, mm, last ? d * 4 : d * .9, { ...L, g: L.g * .9 * k, glide: 0, lfo: studio.vib });
    }
    swell(ts, n * d + .1, .03 * (bell ? STING.warp : STING.rise), 500, 4500, .95, studio.pPerc);
  }
  function jamFlip(J) {
    const d = spb(), ts = slot('flip', 8) ?? now(), ch = J.owH.chords[owCi(where(ts).p)], L = J.ow.lead || OW_LEAD, F = STING.flip, k = (J.ow.noteG ?? 1) * F, b = base() + apexRat + J.owArp, tc = ts + 8 * d;
    kick(ts, .4 * F, studio.pPerc); crash(ts, .1 * F, studio.pPerc);
    for (let i = 0; i < 6; i++) leadNote(ac, studio.pLead, ts + i * d, b + ch[i % ch.length] + 12 * (i / ch.length | 0), d * .9, { ...L, g: L.g * k, glide: 0, lfo: studio.vib });
    swell(ts, 7.5 * d, .035 * F, 700, 4000, .93, studio.pPerc);
    if (owKit) [0, 1].forEach(i => tomHit(i, studio.pPerc, ts + (6 + i) * d, .3 * F));
    leadNote(ac, studio.pLead, tc, b + ch[6 % ch.length] + 12 * (6 / ch.length | 0), d * 4, { ...L, g: L.g * k * 1.1, glide: 0, lfo: studio.vib });   // the run's next note, held (it was the chord stab)
    crash(tc, .14 * F, studio.pPerc); kick(tc, .45 * F, studio.pPerc);
    stingUntil = tc + .5;
  }
  function jamKill(J) {
    const d = spb(), ts = slot('kill', 8) ?? now(), ch = J.owH.chords[owCi(where(ts).p)], K = STING.kill, k = (J.ow.noteG ?? 1) * K, b = base() + apexRat + J.owArp + 12, tc = ts + 4 * d;
    crash(ts, .16 * K, studio.pPerc); kick(ts, .5 * K, studio.pPerc);
    if (owKit) [0, 1, 2].forEach(i => tomHit(i, studio.pPerc, ts + (i + 1) * d, .3 * K));
    crash(tc, .1 * K, studio.pPerc); kick(tc, .3 * K, studio.pPerc);
    ch.forEach((x, i) => { let m = b + x; while (m > 96) m -= 12; ring(studio.pBell, tc + i * .012, m, { g: .055 * k, ratio: 3.5, index: 1.6, len: .8, pan: ch.length > 1 ? i / (ch.length - 1) * 1.2 - .6 : 0 }); });
    stingUntil = tc + .6;
  }
  // Your dash, OUTRUN · PLAY (2026-12-03, Bob: "now do dash and bump in this style", then "sounds good"). At once, never
  // moved to the beat (a dash is felt in the hand): the high tom bent up an octave and a pluck that zips up to the top
  // note of the bar's chord, under a breath of air. The apex locking its lane (bump) and lunging (dash(true)) had sounds
  // here too (two ticks and a riser; toms bent down and falling air): removed with the rest of the apex's own sounds.
  function bend(buf, out, t, g, r0, r1, dur, pan = 0) {   // a rendered sound played with its pitch sliding from r0 to r1
    if (!buf) return;
    const s = ac.createBufferSource(), e = ac.createGain(); s.buffer = buf; e.gain.value = g;
    s.playbackRate.setValueAtTime(r0, t); s.playbackRate.exponentialRampToValueAtTime(r1, t + dur);
    s.connect(e); if (pan) { const p = ac.createStereoPanner(); p.pan.value = pan; e.connect(p); p.connect(out); } else e.connect(out);
    s.start(t);
  }
  // Eat and hit, back in the Outrun set (2026-12-05, gameplay critique: eating, the core verb, and being hit made no
  // sound at all, so neither landed). Not the thud Bob took out in v57 (a kick and the low tom over a beat that already
  // has a kick): no drum body at all. At once, never moved to the beat, like the dash.
  //  eat (jamGulp): a pluck zipping up to the top of the bar's chord and a short bell a chord note above, bigger and
  //    longer for a bigger bite (k 0..1); the bell walks round the chord, so a feast plays the chord
  //  hit (jamOuch): the same pluck falling an octave, a dry hat crack and a breath of air closing down
  // FEEL (Mus._feel) switches each off for a comparison.
  const FEEL = { eat: true, hit: true };
  function jamGulp(J, k) {
    const t = now(), ch = J.owH.chords[owCi(where(t).p)], r = jamRate(J), g = (J.ow.noteG ?? 1) * STING.gulp;
    bend(J.owN.get('a' + (J.owBase + ch[ch.length - 1] + J.owArp)), studio.pArp, t, .18 * g * (.75 + .35 * k), r * (k > .5 ? .5 : .7), r, .05 + .06 * k);
    jamLast.gulpN = ((jamLast.gulpN || 0) + 1) % ch.length;
    let m = base() + apexRat + J.owArp + 12 + ch[jamLast.gulpN]; while (m > 96) m -= 12;
    ring(studio.pBell, t + .035, m, { g: .042 * g * (.8 + .4 * k), ratio: 3.5, index: 1.5, len: .22 + .3 * k, pan: jamLast.gulpN % 2 ? .25 : -.25 });
  }
  function jamOuch(J) {
    const t = now(), ch = J.owH.chords[owCi(where(t).p)], r = jamRate(J), g = (J.ow.noteG ?? 1) * STING.ouch;
    bend(J.owN.get('a' + (J.owBase + ch[ch.length - 1] + J.owArp)), studio.pArp, t, .22 * g, r, r * .5, .18);
    hat(t, .15 * g, studio.pPerc);
    swell(t, .2, .05 * g, 3200, 500, .25, studio.pPerc);
  }
  function jamDash(J) {
    const t = now(), K = STING.dash, ch = J.owH.chords[owCi(where(t).p)], r = jamRate(J);
    if (owKit) bend(owKit.toms[0], studio.pPerc, t, .34 * K, 1, 2, .09);
    bend(J.owN.get('a' + (J.owBase + ch[ch.length - 1] + J.owArp)), studio.pArp, t, .16 * K * (J.ow.noteG ?? 1), r * .5, r, .07, (jamLast.dashN = !jamLast.dashN) ? .3 : -.3);
    swell(t, .22, .06 * K, 1200, 6000, .55, studio.pPerc);
  }
  // the apex predator: 0 heartbeat and a low drone, 1 the drive comes in, 2 the ostinato ratchets up a
  // semitone every 4 bars, 3 (you outgrew it) a hunt: back to the tonic, everything open, the theme on top
  function bossStep(s, t, q, p, root, bt, stage, m, n, d) {
    if (stage === 0) {
      if (q === 0 || q === 3 || q === 8 || q === 11) kick(t, q % 8 ? .45 : .7);
      if (q === 0 && p % 2 === 0) pluck(mtof(root + 12), t, 32 * d, .07, 'sawtooth', false, 0, .4, bossF);
      return;
    }
    const hard = stage >= 2;
    if (q % 4 === 0) kick(t, hard ? .7 : .55);
    if (q % 4 === 2) hat(t, hard ? .1 : .07, LB.apexH);
    if (hard && q % 2 === 1 && patB[q] < .8) hat(t, .04, LB.apexH);
    if (hard && q % 8 === 4) snare(t, .15, LB.apexH);                                                         // the snare on the backbeat
    if (stage === 2 && q === 0 && p % 4 === 0) swell(t, 64 * d, .05, 400, 5000, .98, LB.apexH);            // a riser into each ratchet
    const rat = stage === 2 ? Math.min(3, 1 + ((bt - 20) / (64 * d) | 0)) : 0;   // a semitone up every 4 bars, up to +3
    const oe = S().bpm < 95 ? 1 : 2;
    if (s % oe === 0) {
      const f5 = m.includes(7) ? 7 : m[3], o = [0, 0, 12, 0, f5, 0, m[n - 1], 12][(s / oe | 0) % 8];
      pluck(mtof(root + 12 + rat + o), t, oe * d * .9, hard ? .085 : .06, 'sawtooth', false, 0, .004, bossF);
    }
    if (stage === 2 && q === 0 && p % 2 === 0) pluck(mtof(base() + 30 + rat), t, 32 * d, .03, 'triangle', false, 0, .6, LB.apexH);   // a thin high tension note (a tritone up)
  }
  function sched() {
    if (!ac || !voice) return;
    if (!offline && ac.state !== 'running') return;
    const t = ac.currentTime, d = spb(), P = voice.sp.pad;
    // the apex layer plays only while the game keeps reporting in (Mus.set each frame), so pausing
    // or quitting to the title mid-fight lets it fade without any extra calls from the game
    bossLive = bossOn && t - lastSet < .6;
    // After a stall (background tab, suspended context, a slow frame) the clock has run ahead.
    // Catching up would fire every missed note at once as one loud burst: skip them instead, but count the skipped
    // 16ths into `step`, so the beat comes back on its own place in the bar (2026-12-04, Bob: the music on the late and
    // generated scales was "choppy, cutting out parts"; it used to pick up wherever it was, out of step with the bar).
    if (nextT < t) { stalls++; const miss = Math.ceil((t + .02 - nextT) / d); nextT += miss * d; step = (step + miss) % 128; }
    // AHEAD: how far ahead notes are queued. It was .12 s: at the generated scales' march tempo (up to ~150 bpm, a
    // 16th is ~.1 s) any frame longer than about a tenth of a second on a phone dropped notes.
    while (nextT < t + AHEAD) { playStep(step, nextT + (step % 2 && !voice.ow ? (voice.sp.swing || 0) * d : 0)); nextT += d; step = (step + 1) % 128; }
    voice.f.frequency.setTargetAtTime(P.cut + inten * P.open * (1 - danger * .6), t, .3);
    voice.lf.frequency.setTargetAtTime(voice.L.cut * (.7 + .15 * sec), t, .5);
    // the level grows with the section too (the limiter would otherwise flatten the build), trimmed per scale
    mix.gain.setTargetAtTime(trim() * (bossLive ? 1 : [.6, .75, .9, 1][sec]), t, 1.2);
    if (voice.ow) studio.chordF.frequency.setTargetAtTime([900, 1700, 2800, 4200][sec] * (1 + inten * .3) * (1 - danger * .5), t, .4);   // Outrun chords open with the section
    const bt = bossT0 < 0 ? 0 : t - bossT0;
    // the scale steps back while the apex is here: hushed on arrival, half under the drive, full again for the hunt
    const vv = !bossLive || prey ? 1 : bt < 6 ? .35 : bt < 20 ? .6 : .5;
    voice.vg.forEach(g => g.gain.setTargetAtTime(vv, t, bossLive ? .5 : (P.fade || .6)));
    bossG.gain.setTargetAtTime(bossLive && !voice.ow ? .75 : 0, t, bossLive ? .4 : .5);   // the old apex layer (Outrun has its own: owApex)
    bossF.frequency.setTargetAtTime(!bossLive ? 400 : prey ? 3600 : bt < 6 ? 380 : Math.min(3200, 500 + (bt - 6) * 100 + inten * 400), t, .3);
  }
  // stingers play on the sfx bus (they are feedback, audible with music off) and quiet the arp meanwhile
  // (2026-12-03) their chords are the scale's own triad (they were major over every score), and the kick sits lower
  // under the notes: on a phone the old ones were mostly a kick the speaker can't play (12-21% of them reached it)
  function flipSting() {
    const sp = S(), d = Math.min(spb() * 2, .24), t0 = nextT > ac.currentTime ? nextT : now(), r = base() + 12, w = sp.arp.w === 'sine' ? 'triangle' : sp.arp.w;
    sfxWet = true;
    kick(t0, .5, cur);
    chord(0, 1, 2, 3, 4, 5, 6).forEach((n, i) => pluck(mtof(r + n), t0 + i * d, d * 2.5, .05, w, true));
    swell(t0, d * 7.5, .045, 700, 3200, .93);
    const tc = t0 + d * 7; chord(3, 4, 5).forEach(n => pluck(mtof(r + n), tc, 1.6, .035, 'triangle', true, 0, .01));
    crash(tc, .2, cur); kick(tc, .45, cur);
    sfxWet = false; stingUntil = tc + .6;
  }
  function killSting() {
    const t0 = now(), d = Math.min(spb() * 2, .2), r = base();
    sfxWet = true;
    kick(t0, .6, cur); crash(t0, .26, cur);
    chord(0, 2, 3, 4).forEach(n => pluck(mtof(r + 12 + n), t0, .5, .04, 'sawtooth', true));
    chord(3, 5, 6).forEach(n => pluck(mtof(r + 12 + n), t0 + d, 1.2, .04, 'triangle', true, 0, .01));
    sfxWet = false; stingUntil = t0 + d + .8;
  }
  return {
    init, unlock, get on() { return mOn; },
    // the scale generator (src/gen/scales.js) appends a retuned copy of a row per generated scale
    scales: SCALES, modes: MODE,
    toggle() { this.setMusic(!mOn); },
    setMusic(v) { mOn = v; if (musG) { musG.gain.setTargetAtTime(v ? 1 : 0, ac.currentTime, .05); mSend.gain.setTargetAtTime(v ? 1 : 0, ac.currentTime, .05); } },
    setSfx(v) { sOn = v; if (sfxG) sfxG.gain.setTargetAtTime(v ? 1 : 0, ac.currentTime, .05); if (studio) studio.setPlay(v); },
    // new scale (and loop): crossfade to its voice. Same scale again (a reset after dying) keeps playing.
    setTier(i, lp = loopN) { const nt = i < SCALES.length ? i : i % HAND; if (nt >= HAND) triumph(SCALES[nt]); const change = nt !== tier || lp !== loopN; tier = nt; loopN = Math.max(1, lp); key = 0; bossOn = false; prey = false; if (change) swapVoice(); },
    setLoop(n) { if (n !== loopN) { loopN = Math.max(1, n); swapVoice(); } },
    set(i, d) { inten = i; danger = d; if (ac) lastSet = ac.currentTime; },
    arp(v) { arpOn = !!v; },   // the arpeggio layer on or off (test/listening pages; the game leaves it on)
    // levels per layer, 1 = as written: { pad, lead, arp, bass, beat, tex, apex, room, sfx, master }. Multiplies a
    // scale row's own `mix` (same keys), which is where a mix gets baked in for the game
    mix(m) { userMix = { ...(m || {}) }; if (ac) applyMix(); },
    // a flip while the apex is here means you outgrew it (game.js calls flip for its EAT IT banner): the hunt begins
    flip() { key = 2; if (bossOn) prey = true; if (!gate('flip', 1)) return; const J = jam(); if (J) return jamFlip(J); duck(-10, .8); via('flip', SFX_DB.flip, flipSting); },
    boss(v, quiet) { v = !!v; if (v === bossOn) return; bossOn = v; prey = false; if (v || quiet || !gate('kill', 1)) return; const J = jam(); if (J) return jamKill(J); duck(-10, .8); via('kill', SFX_DB.kill, killSting); },   // quiet: the apex left without dying (you lost a life)
    // test hooks (test/audio.html): run the score on an OfflineAudioContext, ticking sched by hand
    _attach(ctx, t = 0, lp = 1) { offline = true; ac = ctx; ringing = []; tier = t < SCALES.length ? t : t % HAND; if (tier >= HAND) triumph(SCALES[tier]); loopN = lp; key = 0; bossOn = bossLive = false; lastSet = -9; stingUntil = 0; step = 0; pickRun = 0; pickLast = -9; shotN = 0; bedLog = []; jamLast = {}; apexStage = -1; apexRat = 0; sfxWet = false; for (const k in lastHit) delete lastHit[k]; build(); },
    _tick: () => sched(), _n: () => viaN, _stalls: () => stalls,
    _ready: () => Promise.all(owPend.splice(0)),   // test hook: wait for the Outrun chords and kit to finish rendering
    outrun(v) { v = !!v; if (v === owOn) return; owOn = v; if (v) owStudio(); if (ac) swapVoice(); },   // the Outrun switch (on by default; ?classic turns it off)
    get outrunOn() { return owOn; },
    _jam: JAM,   // test hook: { snap } (see jam())
    _bell: BELL,   // test hook: { kind } the voice of every bell note (test/lead.html)
    _tune: TUNE,   // test hook: { on } the drums in tune with the scale (off: the old fixed pitches)
    _apex: APEX,   // test hook: { own } (see owApex)
    _sting: STING, _ticks: TICK,   //  test hook: the hits' and stingers' levels
    _feel: FEEL,   // test hook: { eat, hit } the Outrun eat and hit sounds on or off
    _gen: OW_GEN,   // test hook: the generated scales' Outrun trims
    _sfx: SFX_DB, _weapon: WEAPON_DB,   // test hooks: sound-effect trims (dB), read when a sound plays
    _ph: PH,   // test hook: the bass bus's phone settings, read at build
    _triumph: triumph,   // test hook: dress a generated row now (setTier does it on arrival)
    _state: () => ({ tier, sec, step, intro, bossLive, prey, apexStage, apexRat, theme: voice && voice.T.notes.map(x => x.d).join(' ') }),
    // The scale's tune cut into phrases for the game's food trails (game.js foodTrail): [first note, how many] each. A bar
    // of the tune is a phrase; a bar of more than 8 notes is cut in two, and a tune with a bar under 3 notes stays whole.
    phrases() {
      const T = themeOf(S(), tier), N = T.notes.length, a = T.notes.filter(x => x.s < 16).length;
      return (a >= 3 && N - a >= 3 ? [[0, a], [a, N - a]] : [[0, N]]).flatMap(([i, n]) => n > 8 ? [[i, n >> 1], [i + (n >> 1), n - (n >> 1)]] : [[i, n]]);
    },
    // food (2026-12-02, Bob: eating food sounded annoying; it climbed nearly two octaves to a ~3 kHz ping with a click,
    // dozens at a time in a bloom): a soft round blip in the scale's own key. The combo walks up the mode and wraps within
    // one octave, there is no click, and a run of pickups gets quieter instead of piling up
    pickup(n, note) {
      const J = jam(); if (J) return jamFood(J, note);
      if (!bedGate('pickup', 0.15)) return;   // CALM: the combo climbs the triad and wraps (it walked the whole mode), runs fade faster
      const t = now(), k = chord(n % 4)[0];
      pickRun = t - pickLast < .5 ? Math.min(pickRun + 1, 10) : 0; pickLast = t;
      via('pickup', SFX_DB.pickup, () => pop(t, mtof(base() + 24 + k), .38 / (1 + pickRun * .9), .08, 0, 1.2, .008), bed);
    },
    eat(k = .5) { const J = jam(); if (J) { if (k >= 0 && FEEL.eat && gate('eat', 0.06)) jamGulp(J, Math.min(1, Math.max(0, k))); return; } if (jamV() || !gate('eat', 0.06)) return; duck(-6, .15); via('eat', SFX_DB.eat, () => { const t = now(); pop(t, mtof(base() + 12), .8, .09, .35); pop(t + .04, mtof(base() + 19), .5, .07, .15); }); },   // pop-pop (its clicks softened 2026-12-03): ?classic only, silent in the Outrun set
    build() { const J = jam(); if (J) return jamRun(J, 'build', 4); if (!gate('build', 0.15)) return; duck(-6, .25); via('build', SFX_DB.build, () => { const t = now(), r = base() + 24; chord(0, 2, 3, 5).forEach((n, i) => pluck(mtof(r + n), t + i * .07, .6, .07)); }); },
    hit() { const J = jam(); if (J) { if (FEEL.hit && gate('hit', 0.12)) jamOuch(J); return; } if (jamV() || !gate('hit', 0.12)) return; duck(-10, .3); via('hit', SFX_DB.hit, () => hurtSnd(now())); },   // you were hit: ?classic only, silent in the Outrun set
    boom() { if (jam() || !gate('boom', 0.15)) return; duck(-6, .2); via('boom', SFX_DB.boom, () => boomSnd(now())); },   // the apex attacks: silent in the Outrun set, ?classic only
    clank() { const J = jam(); if (J) return jamWeak(J); if (!gate('clank', 0.12)) return; via('clank', SFX_DB.clank, () => clankSnd(now())); },   // a weak point is hit: in the Outrun set a harder tick than a shot landing (jamWeak)
    crack() { if (!gate('crack', 0.2)) return; const J = jam(); if (J) return jamCrack(J); duck(-9, .3); via('crack', SFX_DB.crack, () => crackSnd(now())); },   // a weak point breaks
    dash(apex) { if (!gate(apex ? 'lunge' : 'dash', 0.08)) return; const J = jam(); if (J) return apex ? undefined : jamDash(J); via('dash', SFX_DB.dash, () => { noise(now(), .22, .06, 1600, noiseBuf, .8); }); },   // you dash; apex: the apex lunges (boss.js), silent in the Outrun set. ?classic: a soft whoosh for both
    shot() { if (!gate('shot', 0.05)) return; via('shot', SFX_DB.shot, () => { const t = now(); pluck(mtof(base() + 36), t, .07, .025, 'square', false); }); },
    // weapon shots on the chip (see chip()): short, dry, every step in the key. i: the hand-made weapon (a generated
    // scale passes the one its weapon was made from). strong: a charged shot, a little louder and one step higher
    weapon(i, strong) {
      const J = jam(); if (J) return jamGun(J, strong);
      if (!gate('weapon', 0.13)) return; bedNote(); const t = now(), g = strong ? 1.25 : 1, s = strong ? 1 : 0, w = shotN++;
      i = ((i % 14) + 14) % 14;
      via('weapon', (WEAPON_DB[i] || 0) + WEAPON_ALL, () => { switch (i) {
        // CALM (2026-12-03, Bob: "just sounds so chaotic. lets make it calmer"): each figure cut to two or three notes, no
        // 12.5% pulse (the thinnest, most nasal), the extra glints, buzzes and second blips gone, a weapon voiced at most
        // ~7 times a second (gate below); same key and same character per weapon
        case 0: chip(t, 1, keyRun(s, 2, 3, 76), .3 * g, .78, 5); break;                                                              // COLOR TRIPLET: the triad up, one frame a note
        case 1: chip(t, 1, keyRun(4 + s, 0, 1, 84), .22 * g, .55, 3); break;                                                         // BETA STREAM: one soft tick
        case 2: chip(t, 2, rep(keyRun(4 + s, -1, 3, 72), 2), .3 * g, .84, undefined, FR, 9); break;                                 // BOND LANCE: a held square stepping down
        case 3: chip(t, 1, keyRun(s, 1, 3, 64), .34 * g, .8); break;                                                                 // ENZYME: a bloop that climbs
        case 4: chip(t, 'n', [6000, 4200, 3000, 2200], .18 * g, .7, 5); chip(t, 2, keyRun(s, -1, 2, 60), .3 * g, .6); break;       // SPORE BURST: a soft puff over a thump
        case 5: chip(t, 1, keyRun(7 + s, -3, 2, 79), .28 * g, .6, 3); break;                                                         // CILIA DARTS: one blip, a step down
        case 6: { const [a, , c] = keyRun(s, 1, 3, 67); chip(t, 1, [a, c, a, c], .26 * g, .82, 6, FR, 7); break; }                  // DRONES: a little warble
        case 7: chip(t, 2, keyRun(2 + s, -2, 3, 62), .38 * g, .74); break;                                                           // SPIT: a plop falling
        case 8: chip(t, 1, keyRun(s, 2, 4, 76), .24 * g, .84); break;                                                                // PRISM BEAM: the arpeggio rippling up
        case 9: { const n = keyRun(4 + s, -1, 2, 74); [0, 9].forEach((d, j) => chip(t + d * FR, 2, [n[j]], .3 * g * [1, .35][j], .76, 5, FR, 8)); break; }   // PULSE RINGS: a ping and one echo
        case 10: chip(t, 's', [5000, 2200, 3600], .14 * g, .7); chip(t, 2, [0, 7].map(d => keyRun(d + s, 0, 1, 60)[0] + (d ? 12 : 0)), .2 * g, .78, 4); break;   // LIGHTNING: a short buzz, a jump up
        case 11: chip(t, 'n', [4600, 3200, 2400, 1800, 1400, 1100], .3 * g, .84, 9); chip(t, 2, rep(keyRun(s, -1, 3, 57), 2), .34 * g, .84, undefined, FR, 11); break;   // METEOR: a rumble falling, the square under it walking down
        case 12: chip(t, 'n', [1600, 2600, 4000], .14 * g, .8); chip(t, 1, keyRun(s, 1, 4, 70), .24 * g, .82); break;              // FLARE: a whoosh up with the scale climbing
        case 13: [0, 4].forEach((d, j) => chip(t + j * 3 * FR, 1, keyRun(d + s, -7, 2, 79), .22 * g * (1 - j * .2), .72, 4)); break;   // STELLAR SPIRAL: two sparks round the chord, each falling an octave
      } }, bed);
    },
    zap(ally) { const J = jam(); if (J) return jamZap(J, ally); if (!bedGate(ally ? 'zapA' : 'zap', ally ? .45 : .2)) return;   // CALM: at most 5 a second of yours, 2 of the escorts'
      via(ally ? 'zapA' : 'zap', ally ? SFX_DB.zapA : SFX_DB.zap, () => zapSnd(now(), ally), bed); },   // a shot lands on something (ally: an escort's)
    power() { const J = jam(); if (J) return jamRun(J, 'power', 6); if (!gate('power', 0.2)) return; duck(-6, .25); via('power', SFX_DB.power, () => { const t = now(); chord(0, 1, 2, 3, 4).forEach((n, i) => pluck(mtof(base() + 24 + n), t + i * .05, .4, .06, 'triangle')); }); },   // triangles since CALM (they were squares)
    // a species caught: a glassy rising arpeggio; a rare one adds a high sparkle
    catch(rare) { const J = jam(); if (J) return jamRun(J, 'catch', rare ? 8 : 6, true); if (!gate('catch', 0.3)) return; duck(-6, .4); via('catch', SFX_DB.catch, () => { const t = now(), r = base() + 24; chord(0, 2, 3, 4, 5, 6).forEach((n, i) => pluck(mtof(r + n), t + i * .055, .6, .045, 'triangle')); if (rare) chord(7, 8, 9, 10).forEach((n, i) => pluck(mtof(r + n), t + .36 + i * .07, .8, .035, 'sine')); }); },
    bump() { if (jam() || !gate('bump', 0.08)) return; via('bump', SFX_DB.bump, () => { pop(now(), mtof(base() + 19), .3, .04, .2); }); },   // the apex locks its lane: silent in the Outrun set. ?classic: a pop (an octave up since 2026-12-03: it sat round 200 Hz, under a phone)
    // a rising run up this scale's own mode (apex arrival, its charge, level events)
    rise() { if (!gate('rise', 0.5)) return; const J = jamV(); if (J) return jamModeRun(J, 'rise', 8); duck(-5, .5); via('rise', SFX_DB.rise, () => { const t = now(), m = S().mode, n = m.length; for (let i = 0; i < 8; i++) pluck(mtof(base() + 12 + deg(m, i + 1)), t + i * .11, .5, .05); }); },
    // the loop wraps: a long run up two octaves of the mode (2026-12-03: it was sawtooths in minor thirds from 82 Hz, in no key)
    warp() { if (!gate('warp', 0.8)) return; const J = jam(); if (J) return jamModeRun(J, 'warp', 2 * J.sp.mode.length + 1, true); duck(-5, .6); via('warp', SFX_DB.warp, () => { const t = now(), m = S().mode; for (let i = 0; i <= 2 * m.length; i++) pluck(mtof(base() + 12 + deg(m, i)), t + i * .07, .4, .05, 'triangle'); }); },
  };
})();

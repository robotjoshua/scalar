// Palette, the 14 scales, what you look like at each one, and the pieces you collect.

export const COL = {
  red: [255, 74, 58], grn: [77, 255, 122], blu: [90, 140, 255], wht: [244, 244, 244], amb: [255, 160, 64], stl: [154, 176, 216],
  cyn: [90, 224, 255], org: [255, 150, 40], cream: [255, 230, 176], coral: [255, 95, 80], tan: [240, 190, 130], yel: [255, 230, 70],
  mag: [255, 80, 230], vio: [138, 138, 255], gold: [255, 200, 80], pale: [205, 230, 255], ice: [154, 208, 255], danger: [255, 50, 50],
  olive: [160, 230, 120], lattice: [120, 255, 215], serpent: [215, 120, 255], frog: [120, 235, 95], heron: [215, 228, 245], whale: [80, 150, 240], storm: [205, 238, 255], pad: [90, 210, 120], algae: [120, 255, 170], ocean: [90, 170, 255], sun: [255, 205, 90], nebula: [190, 160, 255], hole: [255, 140, 70]
};

// ------------------------------------------------------------------ catalog
export const PIECE = {
  qr: { mesh: 'tri', col: COL.red }, qg: { mesh: 'tri', col: COL.grn }, qb: { mesh: 'tri', col: COL.blu },
  p: { mesh: 'ico2', col: COL.amb }, n: { mesh: 'ico2', col: COL.stl }, e: { mesh: 'electron', col: COL.cyn },
  C: { mesh: 'atom4', col: COL.org, k: .6 }, N: { mesh: 'atom3', col: COL.blu, k: .6 }, O: { mesh: 'atom2', col: COL.coral, k: .6 }, H: { mesh: 'atom1', col: COL.cream, k: .55 },
  a0: { mesh: 'aa0', col: COL.yel, k: 1.05 }, a1: { mesh: 'aa1', col: COL.grn, k: 1.05 }, a2: { mesh: 'aa2', col: COL.blu, k: 1.05 }, a3: { mesh: 'aa3', col: COL.coral, k: 1.05 },
  chan: { mesh: 'channel', col: COL.yel, k: .85 }, pump: { mesh: 'pump', col: COL.cyn, k: .9 }, motor: { mesh: 'motor', col: COL.mag, k: .95 },
  skin: { mesh: 'skin', col: COL.tan, k: .75 }, musc: { mesh: 'muscle', col: COL.coral, k: .85 },
  bot: { mesh: 'torusS', col: COL.tan, head: true },
  egg: { mesh: 'egg', col: COL.cream }, leaf: { mesh: 'leaf', col: COL.algae, head: true },
  fly: { mesh: 'fly', col: [200, 200, 160] }, pad: { mesh: 'pad', col: COL.pad, k: .9 },
  krill: { mesh: 'krill', col: [255, 140, 120], k: .8 }, squid: { mesh: 'squid', col: [255, 190, 230], k: .85 },
  shard: { mesh: 'shard', col: [150, 255, 225], k: .9 }, node: { mesh: 'node', col: [255, 230, 150], k: .9 },
  coil: { mesh: 'coil', col: [235, 150, 255] }, glyph: { mesh: 'glyph', col: [150, 200, 255], k: .9 },
  cloud: { mesh: 'cloud', col: COL.storm }, bolt: { mesh: 'bolt', col: [255, 240, 120], k: .9 },
  rock: { mesh: 'rock', col: COL.tan }, crys: { mesh: 'crystal', col: COL.ice },
  gas: { mesh: 'gas', col: COL.nebula }, sunlet: { mesh: 'sunlet', col: COL.sun, k: .7 },
};
// "you" at each tier; enemy of tier i is FORMS[i+1] (with specials)
export const FORMS = [
  [{ custom: 'strings' }],
  [{ mesh: 'clusA', col: COL.amb }, { mesh: 'clusB', col: COL.stl }, { mesh: 'orbits', col: COL.cyn, k: .9, fill: 0 }],
  [{ mesh: 'atom4', col: COL.org, k: .6 }],
  [{ custom: 'amoeba' }],
  [{ mesh: 'membrane', col: COL.grn, fill: .1 }, { mesh: 'nucIn', col: COL.blu, k: .36 }],
  [{ mesh: 'torusC', col: COL.tan, mode: 'head' }],
  [{ mesh: 'torusC', col: COL.amb, mode: 'head' }, { mesh: 'torusS', col: COL.tan, mode: 'head', k: .38, ox: -1.05, oy: .55 }, { mesh: 'torusS', col: COL.tan, mode: 'head', k: .32, ox: -1.0, oy: -.6 }],
  [{ custom: 'polyp' }],
  [{ custom: 'basketstar' }],
  [{ custom: 'serpent' }],
  [{ custom: 'cyclone' }],
  [{ mesh: 'planet', col: COL.ocean, k: .62, mode: 'tilt' }, { mesh: 'atmo', col: COL.pale, k: .7, mode: 'tilt', fill: .06, a: .22 }],
  [{ custom: 'corona' }, { mesh: 'star', col: COL.sun, k: .72 }],
  [{ mesh: 'galaxy', col: COL.nebula, mode: 'disk', k: .95, extra: 'satellite' }],
];
export const SPECIAL_ENEMY = {
  6: [{ custom: 'flytrap' }],
  13: [{ mesh: 'blackhole', col: COL.hole, mode: 'disk', fill: .05, extra: 'jets' }],
};
export const enemyForm = ti => SPECIAL_ENEMY[ti] || FORMS[ti + 1];

export const TIERS = [
  { name: 'QUARK', boss: 'chaser', bossK: .6, scale: '10⁻¹⁸ m', col: COL.red, food: COL.cream, pieces: ['qr', 'qg', 'qb'], recipe: () => ['qr', 'qg', 'qb'] },
  { name: 'NUCLEUS', boss: 'turret', scale: '10⁻¹⁵ m', col: COL.amb, food: COL.cyn, pieces: ['p', 'n', 'e'], recipe: () => ['p', 'p', 'n', 'n', 'e'] },
  { name: 'ATOM', boss: 'devourer', scale: '10⁻¹⁰ m', col: COL.org, food: COL.cream, pieces: ['C', 'N', 'O', 'H'], recipe: () => ['N', 'C', 'C', 'O', 'O'] },
  { name: 'PROTEIN', boss: 'spawner', scale: '10⁻⁹ m', col: COL.vio, food: COL.gold, pieces: ['a0', 'a1', 'a2', 'a3'], ordered: true, recipe: L => Array.from({ length: 4 + (L > 1 ? 1 : 0) }, () => 'a' + (Math.random() * 4 | 0)) },
  { name: 'CELL', boss: 'chaser', scale: '10⁻⁵ m', col: COL.grn, food: COL.mag, pieces: ['chan', 'pump', 'motor'], recipe: () => ['chan', 'pump', 'motor'] },
  { name: 'XENOBOT', boss: 'spawner', scale: '10⁻³ m', col: COL.tan, food: COL.cream, pieces: ['skin', 'musc'], recipe: () => ['skin', 'skin', 'skin', 'musc', 'musc'] },
  { name: 'SWARM', boss: 'devourer', scale: '10⁻² m', col: COL.amb, food: COL.ice, pieces: ['bot'], recipe: L => Array(3 + L).fill('bot') },
  { name: 'ORGANISM', boss: 'turret', scale: '10⁻¹ m', col: COL.olive, food: COL.algae, pieces: ['egg', 'leaf'], recipe: () => ['egg', 'egg', 'leaf', 'leaf'] },
  { name: 'LATTICE', boss: 'chaser', scale: '10⁰ m', col: COL.lattice, food: [190, 255, 235], pieces: ['shard', 'node'], recipe: () => ['shard', 'shard', 'shard', 'node', 'node'] },
  { name: 'SERPENT', boss: 'turret', scale: '10¹ m', col: COL.serpent, food: [240, 200, 255], pieces: ['coil', 'glyph'], recipe: () => ['coil', 'coil', 'coil', 'glyph', 'glyph'] },
  { name: 'VORTEX', boss: 'devourer', scale: '10⁵ m', col: COL.storm, food: [220, 240, 255], pieces: ['cloud', 'bolt'], recipe: () => ['cloud', 'cloud', 'cloud', 'bolt', 'bolt'] },
  { name: 'PLANET', boss: 'spawner', scale: '10⁷ m', col: COL.ocean, food: COL.pale, pieces: ['rock', 'crys'], recipe: () => ['rock', 'rock', 'rock', 'crys', 'crys'], gravity: true },
  { name: 'STAR', boss: 'turret', scale: '10⁹ m', col: COL.sun, food: COL.cream, pieces: ['gas', 'rock'], recipe: () => ['gas', 'gas', 'gas', 'gas'], gravity: true },
  { name: 'GALAXY', boss: 'devourer', scale: '10²¹ m', col: COL.nebula, food: COL.wht, pieces: ['sunlet', 'gas'], recipe: () => ['sunlet', 'sunlet', 'sunlet', 'sunlet', 'sunlet'], gravity: true },
];
export const NT = TIERS.length;

// Difficulty curve, one row per scale (same order as TIERS). Tune here.
//   goal   mass to reach before the boss (+6 per loop)
//   ne     hunters at the start (+1 per loop)
//   lo/hi  hunter sizes at the start, as multiples of your starting mass (spread evenly from lo to hi)
//   spd    enemy speed multiplier
//   lunge  speed multiplier during a lunge; cd = seconds between lunges (gravity scales don't lunge)
//   grav   pull strength of big bodies on the gravity scales
//   prey   small edible enemies spawned close to you at the start
//   hz     terrain pieces (overrides HZ[i].n)
// Three peaks (CELL, VORTEX, GALAXY), each followed by a breather (XENOBOT, PLANET, and the loop back to QUARK).
// Goals evened out 2026-12-04 (Bob: "level tempo problem"; bot lengths ran 68-226 s): ATOM 25 → 29, SWARM 32 → 38,
// PLANET 38 → 46, STAR 48 → 42, GALAXY 55 → 41.
// Difficulty (2026-12-03, Bob: "we need to increase our difficulty, it was too easy", everywhere, "noticeably": about a
// third harder). Applied on top of the CURVE rows below (and the generated ones, src/gen/scales.js) by harden():
// hunters a little faster, lunging more often, one more on the field from ATOM on (NUCLEUS until 2026-12-04), and they notice you from further;
// a hit takes more of you and spills less back; the bottom of a scale is a wider danger zone; the apex has more health,
// keeps more hunters round it, its shots fly faster, and a hit at its floor now costs a life.
// HARDER (2026-12-10, Bob: "we need to increase the difficulty of the game", then "all 5" of what was proposed, "and
// make sure the boss is just a little bit stronger"): smaller cushions here (a hit spills 3 food back, was 5; you are
// safe for `safe` 1.1 s after one, was 1.5; the apex has a little more health, 1.3 -> 1.4, and its shots are a little
// faster, 1.12 -> 1.18). The rest is in game.js (HUNT_MIN, BOLD, EVO, GRACE, BITE_K, spitters) and acts.js (K).
// FASTER, AND HARDER BOSSES (2026-12-10, Bob, the same day: "think movement and bosses need to be harder. movement faster
// bosses harder"; read as the hunters' movement, since they chased at a third to two thirds of your speed). Hunters
// swim `spd` 1.08 -> 1.25 (`spdPeak` 1.16 on the peaks CELL, VORTEX, GALAXY, which were already the fastest). The apex:
// health 1.4 -> 1.55, and `apexPace` 1: every apex fights one loop-level up (boss.js b.L: it moves 15% faster, winds up,
// recovers, gestates and inhales sooner, turrets sweep faster, shots 12% faster, one more shot a ring, one more brood).
export const HARD = { spd: 1.25, spdPeak: 1.16, cd: .82, ne: 1, range: 540, hitK: .28, spill: 3, safe: 1.1, lifeAt: 1.4, floorLife: true, apexHp: 1.55, apexPace: 1, bullet: 1.18 };
// k: how much of it (generated scales take half: they already run on loop 2's faster, fuller field, and at full
// strength their peak scales stalled the bot for 300 s; their peaks also skip the extra hunter)
export const harden = (c, i, k = 1) => Object.assign(c, { spd: c.spd * (1 + ((c.peak ? HARD.spdPeak : HARD.spd) - 1) * k), cd: c.cd * (1 - (1 - HARD.cd) * k), ne: c.ne + (i > 1 && !(k < 1 && c.peak) ? HARD.ne : 0) });
export const CURVE = [
  { goal: 20, ne: 4,  lo: 2.5, hi: 8,  spd: .85, lunge: 1.7, cd: 4.6, grav: 1,   prey: 2, hz: 3 },  // QUARK     onboarding
  { goal: 20, ne: 5,  lo: 3,   hi: 10, spd: .92, lunge: 1.9, cd: 4.2, grav: 1,   prey: 1, hz: 4 },  // NUCLEUS
  { goal: 29, ne: 5,  lo: 3.5, hi: 12, spd: .97, lunge: 2.0, cd: 4.0, grav: 1,   prey: 0 },         // ATOM
  { goal: 30, ne: 6,  lo: 4,   hi: 14, spd: 1,   lunge: 2.1, cd: 3.8, grav: 1,   prey: 0 },         // PROTEIN
  { goal: 35, ne: 6,  lo: 4.5, hi: 18, spd: 1.12, lunge: 2.6, cd: 2.6, grav: 1,  prey: 0, peak: 1 }, // CELL      peak 1 (ne 9 until 2026-12-11, Bob: "the amount of enemies on cell is CRAZY": 10-12 on the field, all bigger than you)
  { goal: 28, ne: 5,  lo: 4,   hi: 12, spd: .92, lunge: 1.9, cd: 4.2, grav: 1,   prey: 1 },         // XENOBOT   breather
  { goal: 38, ne: 6,  lo: 4,   hi: 14, spd: 1,   lunge: 2.1, cd: 3.8, grav: 1,   prey: 0 },         // SWARM
  { goal: 35, ne: 7,  lo: 4.5, hi: 15, spd: 1.02, lunge: 2.2, cd: 3.6, grav: 1,  prey: 0 },         // ORGANISM
  { goal: 38, ne: 7,  lo: 4.5, hi: 17, spd: 1.04, lunge: 2.2, cd: 3.5, grav: 1,  prey: 0 },         // LATTICE
  { goal: 40, ne: 8,  lo: 4.5, hi: 18, spd: 1.05, lunge: 2.3, cd: 3.4, grav: 1,  prey: 0 },         // SERPENT
  { goal: 50, ne: 11, lo: 6,   hi: 26, spd: 1.2, lunge: 2.8, cd: 2.3, grav: 1,   prey: 0, peak: 1 }, // VORTEX    peak 2
  { goal: 46, ne: 6,  lo: 4.5, hi: 15, spd: .9,  lunge: 2.1, cd: 3.8, grav: .75, prey: 2, hz: 6 }, // PLANET    breather
  { goal: 42, ne: 8,  lo: 5,   hi: 20, spd: 1.05, lunge: 2.1, cd: 3.6, grav: 1,  prey: 0 },         // STAR
  { goal: 41, ne: 10, lo: 6,   hi: 26, spd: 1.2, lunge: 2.1, cd: 3.6, grav: 1.15, prey: 0, peak: 1 },  // GALAXY    peak 3 (eased 2026-12-03, Bob: "way too hard": ne 12, spd 1.3, grav 1.6)
];
CURVE.forEach((c, i) => harden(c, i));   // (not forEach(harden): its third argument, the array, landed in k and made every speed NaN in v44)
// (HARD above: hand-made rows here, generated ones in src/gen/scales.js)

// stored power-ups: the middle button
export const BOOSTS = {
  bloom:   { col: [110, 255, 150], mesh: 'skin',  from: 0, life: 18, name: 'SURGE' },   // fire power for 10 s, shots glow green (it was a food fountain until 2026-12-11, Bob: "the green power up needs to be stronger fire power ... making you bigger skips sizes too")
  magnet:  { col: [255, 200, 80],  mesh: 'octa',  from: 0, life: 18 },   // pull all food in
  blaster: { col: [255, 90, 90],   mesh: 'tetra', from: 1, life: 16 },   // auto-fire; kills shatter into food
  mines:   { col: [255, 170, 60],  mesh: 'cube',  from: 2, life: 16 },   // drop 5 mines; enemies detonate them into food
  nova:    { col: [235, 235, 255], mesh: 'ico2',  from: 3, life: 14 },   // charge, then detonate a shockwave
};

// mutations offered between levels
export const MUTS = {
  swift:  ['SWIFT', 'move 12% faster'],
  maw:    ['WIDE MAW', 'pull food from farther away'],
  skin:   ['THICK SKIN', 'hits cost 30% less mass'],
  trig:   ['HAIR TRIGGER', 'fire 20% faster'],
  split:  ['SPLIT SHOT', '+1 projectile per shot'],
  dense:  ['DENSE CORE', 'shots hit 20% harder'],
  forage: ['FORAGER', 'food is worth 20% more'],
  cell:   ['BOOST CELL', 'hold +1 boost; start each level with one'],
  reflex: ['REFLEX', 'dash recharges 30% faster'],
  escort: ['ESCORT', '+1 ally follows and fights'],
};

// boss archetype per scale is TIERS[i].boss (spawner / chaser / turret / devourer, see src/boss.js)
export const BOSS_NAMES = ['GIANT NUCLEUS', 'HEAVY ATOM', 'THE AMOEBA', 'MOTHER CELL', 'ALPHA XENOBOT', 'THE HIVE', 'THE PIPETTE', 'THE LATTICE', 'WORLD SERPENT', 'THE MAELSTROM', 'WORLD-EATER', 'RED GIANT', 'GALACTIC CORE', 'THE SINGULARITY'];

// each scale has its own terrain
export const HZ = [
  { kind: 'zap', n: 5, col: [255, 90, 200] },              // quark: gluon flux tubes
  { kind: 'drain', n: 5, col: [190, 255, 80] },            // nucleus: decay zones
  { kind: 'slow', n: 5, col: [110, 190, 255] },            // atom: static clouds
  { kind: 'drain', n: 4, col: [255, 140, 60], pulse: 1 },  // protein: heat pockets
  { kind: 'wall', n: 6, col: [90, 255, 140] },             // cell: membrane walls
  { kind: 'drain', n: 6, col: [210, 255, 120], move: 1 },  // xenobot: acid droplets
  { kind: 'pull', n: 3, col: [200, 230, 255] },            // swarm: suction currents
  { kind: 'wall', n: 6, col: [190, 160, 110] },            // organism: stones
  { kind: 'slow', n: 6, col: [110, 240, 200] },            // lattice: crystal fields
  { kind: 'pull', n: 3, col: [210, 130, 255] },            // serpent: gravity knots
  { kind: 'zap', n: 3, col: [255, 245, 150] },             // vortex: lightning walls (6 until 2026-12-04: TIDES shoved you into them, 7-13 hits a scale)
  { kind: 'rock', n: 10, col: [220, 190, 150] },           // planet: asteroids
  { kind: 'drain', n: 4, col: [255, 200, 80], pulse: 1 },  // star: flare zones
  { kind: 'pull', n: 3, col: [255, 140, 70], core: 1 },    // galaxy: black-hole storms
];

// each scale has its own weapon
export const WEAPONS = [
  { name: 'COLOR TRIPLET', rate: .26, sp: 880, dmg: .14, n: 3, spread: .12, life: .7, style: 'bolt', cols: [COL.red, COL.grn, COL.blu] },
  { name: 'BETA STREAM',   rate: .085, sp: 1150, dmg: .1, n: 1, spread: .06, life: .55, style: 'dot', cols: [COL.cyn] },
  // ATOM (2026-12-11, Bob: "the atom needs a weapon change. don't like the lazer"; it was BOND LANCE, a beam: rate .5, beam 560, dmg .5)
  { name: 'ELECTRON PAIR', rate: .2, sp: 900, dmg: .13, n: 2, weave: 12, life: .75, style: 'electron', cols: [COL.org, [120, 220, 255]] },
  { name: 'ENZYME',        rate: .36, sp: 520, dmg: .45, n: 1, life: 1.5, style: 'orb', homing: 4, cols: [COL.vio, COL.gold] },
  { name: 'SPORE BURST',   rate: .5, sp: 760, dmg: .13, n: 6, spread: .55, life: .42, style: 'orb', cols: [COL.grn, COL.mag] },
  { name: 'CILIA DARTS',   rate: .2, sp: 1150, dmg: .2, n: 2, twin: 9, life: .6, style: 'dart', cols: [COL.cream] },
  { name: 'DRONES',        rate: .42, sp: 480, dmg: .4, n: 1, life: 2.2, style: 'drone', homing: 6, cols: [COL.tan] },
  { name: 'SPIT',          rate: .55, sp: 620, dmg: .9, n: 1, life: .8, style: 'blob', drag: .985, cols: [COL.olive] },
  // LATTICE and VORTEX (2026-12-11, Bob: "change the other lazers too"; they were PRISM BEAM, rate .42 beam 360 dmg .75, and LIGHTNING, rate .4 beam 500 dmg .6, zigzag)
  { name: 'PRISM SHARDS',  rate: .32, sp: 980, dmg: .24, n: 3, spread: .1, life: .6, style: 'shard', pierce: true, cols: [[120, 255, 215], [200, 255, 245]] },
  { name: 'PULSE RINGS',   rate: .7, sp: 520, dmg: .55, n: 1, life: 1.1, style: 'sonar', pierce: true, cols: [COL.serpent] },
  { name: 'BALL LIGHTNING', rate: .26, sp: 780, dmg: .55, n: 1, life: 1.1, style: 'spark', homing: 5, cols: [[255, 245, 150]] },
  { name: 'METEOR',        rate: .8, sp: 560, dmg: 1.6, n: 1, life: 1.3, style: 'rock', cols: [COL.tan] },
  { name: 'FLARE',         rate: .6, sp: 900, dmg: .7, n: 1, life: .9, style: 'flare', pierce: true, cols: [COL.sun] },
  { name: 'STELLAR SPIRAL', rate: .32, sp: 700, dmg: .3, n: 4, spiral: true, life: .9, style: 'star', cols: [COL.wht, COL.nebula] },
];

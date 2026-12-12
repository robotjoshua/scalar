// SCALAR: game state, rules, input, and the frame. Rendering goes through ./engine/gl.js.
import { TAU, PI, MONO, SANS, ARENA, R0, rnd, clamp, lerp, ease, angDiff, rgba, mix, setCmap, heroMap } from './util.js';
import { COL, PIECE, FORMS, SPECIAL_ENEMY, enemyForm, TIERS, NT, CURVE, BOOSTS, MUTS, BOSS_NAMES, HZ, WEAPONS, HARD } from './data.js';
import { resetGen, ensureScale, LAWS } from './gen/scales.js';
import { EVENTS, newEvents, updateEvents, startEvent, fishHeading, eventMark, drawEvents } from './events.js';
import { MESH, mat } from './geom/meshes.js';
import { R, drawMesh, drawForm, drawPiece, drawFood, motionMat } from './render/forms.js';
import { Mus } from './audio/music.js';
import { createGfx, PXO } from './engine/gl.js';
import { initTune, show as showTune } from './tune.js';
import { createPad, BTN } from './input/pad.js';
import * as BS from './boss.js';
import { speciesFor, drawSpecies, makeSpecies, hash, drawTraits, lineageName, apexBody } from './render/species.js';
import { ruleReset, ruleDash, ruleSteer, ruleInput, ruleUpdate, ruleDraw, ruleHeld, ruleAlpha, ruleFire, ruleShot, ruleMouth, ruleSeen, ruleAte, lawOf, ruleLaws, LOOT, KEEP_MAX } from './rules.js';
import { newLineage, gainTrait, packLineage, unpackLineage } from './lineage.js';
import { loadBook, record, entryOf, isCaught, sorted as bookList, stats as bookStats } from './book.js';
import { today, dailyStats, markPlayed, saveDailyBest, saveDailyRun, loadDailyRun, clearDailyRun, drawShareCard, shareText } from './daily.js';
import * as AX from './access.js';
import { FIN, textAt, zoomAt, makeWeb, finLayout, drawCosmos, drawQuark, markSeen, seen as finaleSeen } from './finale.js';
import * as ACTS from './acts.js';
import { drawHero, drawDust, heroText, heroScale } from './title.js';

const cv = document.getElementById('c'), uiCv = document.getElementById('ui');
const gfx = createGfx(cv, uiCv);
let ctx = gfx.V; R.ctx = ctx;

// ------------------------------------------------------------------ layout
let LAND = false, UIS = 1, HS = 1;   // HS: the in-play HUD's size on a big window (hud())
let W, H, DPR, K, JR, JX, JY, LX, RX, DX, DY, DR, BX, BY, FX, FY, VS = 1, A = 1, ms = null, as = null;
// iPhone always plays sideways. iOS ignores orientation locks from web pages, so when the phone
// is held upright the game turns itself a quarter-turn (CSS on both canvases) and plays landscape,
// even with Portrait Orientation Lock on. Touches are turned back with X()/Y().
const PHONE = /iPhone|iPod/.test(navigator.userAgent) || /[?&]forceland/.test(location.search);
let ROT = false;
const X = e => ROT ? e.clientY : e.clientX, Y = e => ROT ? H - e.clientX : e.clientY;
function resize() {
  DPR = Math.min(2, devicePixelRatio || 1);
  const vw = innerWidth, vh = (window.visualViewport && visualViewport.height) || innerHeight;
  ROT = PHONE && vh > vw;
  W = ROT ? vh : vw; H = ROT ? vw : vh;
  const root = document.documentElement; root.classList.toggle('rot', ROT);
  root.style.setProperty('--gw', W + 'px'); root.style.setProperty('--gh', H + 'px'); root.style.setProperty('--vw', vw + 'px');
  gfx.resize(W, H, DPR);
  LAND = W > H * 1.15;
  UIS = LAND && H < 560 ? .74 : 1;
  HS = clamp(Math.min(W / 1.5, H) / 700, 1, 1.75);   // a phone 1, an iPad sideways 1.1, a 1080p window 1.5
  if (LAND) {
    // sideways: sticks on the left and right edges at thumb height, boost at the bottom centre
    JR = clamp(H * .13, 40, 64);   // a bit smaller (2026-12-01): ~50 px on an iPhone held sideways
    LX = JR + 34; RX = W - JR - 34; JX = W / 2; JY = H * .66;
    DR = JR * .6; FX = RX; FY = JY;   // the buttons keep about their old size
    K = Math.min(W * .78, H) / 430;
  } else {
    JR = clamp(Math.min(W, H) * 0.09, 38, 58);
    LX = JR + 28; RX = W - JR - 28; JX = W / 2; JY = H - JR - 28;
    DR = JR * .66; FX = RX; FY = JY;
    K = Math.min(W, H - JR * 2) / 520;
  }
  if (ms) { ms.cx = SET.swap ? RX : LX; ms.cy = JY; } if (as) { as.cx = SET.swap ? LX : RX; as.cy = JY; }
  if (ms) placeBtns();   // (the first resize runs before the sticks exist; drawing and input place them too)
}
try { screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {}); } catch (e) {}
addEventListener('resize', resize); if (window.visualViewport) visualViewport.addEventListener('resize', resize); resize();

// ------------------------------------------------------------------ state
let state = 'title', tier = 0, loop = 1, score = 0, best = 0, levelScore = 0, unlocked = 0;
// mutation generator: from loop 2 on, each scale grows new species (seeded by the run, so Continue brings the same ones back)
// gulps: eaten enemies being drawn into you (absorb animation)
let gulps = [];
let LIN = newLineage();   // lineage: the traits you wear from what you ate (src/lineage.js)
let species = [], runSeed = 1, seenSp = new Set(), spCard = null, book = loadBook(), bookPage = 0, specimen = 0;
// loop 1: one species per scale, mixed in with the scale's own creature; loop 2 on: three, and most enemies are them
const SPECIES_PER_SCALE = 3, MUTANT_SHARE = .8, FIRST_LOOP_SHARE = .4;
const SET = { music: true, sfx: true, shake: true, swap: false, glow: true, thumb: false, marks: true, assist: 0, pixel: false };   // pixel: crisp pixels (render); off by default since the magic pass (2026-12-11, Bob: "the game has lost its magic")   // thumb, marks, assist: src/access.js
try { Object.assign(SET, JSON.parse(localStorage.getItem('scalar_settings') || '{}')); unlocked = +localStorage.getItem('scalar_unlock') || 0; } catch (e) {}
if (SET.pixV !== 1) { SET.pixel = false; SET.pixV = 1; }   // the magic pass: devices that saved PIXELS on while it was the default go back to the glow (the setting stays)
const AS = () => AX.assistOf(SET.assist);   // the assist level in force (src/access.js)
let runAssist = 0;   // the highest assist used this run: the run card says so
// Crisp pixels (2026-12-11, Bob: "crisp pixels", P2 of test/pixel.html): in play the world is drawn at one pixel per
// PXO.pix screen points and snapped to hard pixels (src/engine/gl.js snapPixels); lines are drawn ~one art pixel wide (R.LW),
// which also sets the detail level by art pixels. Menus, the HUD and text stay sharp. ?smooth turns it off for a session.
const PIX_OFF = /[?&]smooth\b/.test(location.search);   // (pixel size, line width and the rest: PXO in gl.js, edited live by the LOOK tool, src/tune.js)
let pixOn = false, pixUi = false;
gfx.pixelMode(SET.pixel && !PIX_OFF);
function saveSet() { try { localStorage.setItem('scalar_settings', JSON.stringify(SET)); } catch (e) {} }
// TWO STICKS is the default again (2026-12-05, Bob after v62: "one thumb feels weird because of the firing"). v62 turned
// ONE THUMB on once per touch device and marked it thumbV 1; thumbV 2 turns that back off once. ONE THUMB stays in SETTINGS.
if ((SET.thumbV || 0) < 2) { if (SET.thumbV === 1) SET.thumb = false; SET.thumbV = 2; saveSet(); }
const mH = () => SET.swap ? RX : LX, aH = () => SET.swap ? LX : RX;   // stick home positions (swap for left-handed)
// DASH and BOOST sit in a small arc around the aim stick, opening toward the middle of the screen,
// so the move thumb never has to leave its stick: the aim thumb rolls over to them.
function placeBtns() {
  if (!sticksOn()) {   // no sticks on screen (keyboard, mouse, controller): the two buttons dock in the bottom corner
    const m = DR + 30, s = SET.swap ? -1 : 1, x0 = SET.swap ? m : W - m;
    BX = x0; BY = H - m - 6; DX = SET.thumb ? -1e4 : x0 - s * (DR * 2 + 26); DY = SET.thumb ? -1e4 : BY; return;
  }
  if (SET.thumb) { thumbBtns(); return; }
  const ax = aH(), d = JR + DR + (LAND ? 16 : 12), flip = SET.swap;
  const at = a => flip ? -PI - a : a;   // mirror the arc when the aim stick is on the left
  const a1 = at(LAND ? -2.75 : -2.6), a2 = at(LAND ? -1.95 : -1.85);   // dash lower and further in, boost above the stick
  DX = ax + Math.cos(a1) * d; DY = JY + Math.sin(a1) * d; BX = ax + Math.cos(a2) * d; BY = JY + Math.sin(a2) * d;
}
// ONE THUMB (src/access.js): no aim stick and no DASH button. BOOST sits just above the move stick, toward the
// middle; a quick tap anywhere (or a second finger) dashes.
function thumbBtns() {
  const a = SET.swap ? -PI + .95 : -.95, d = JR + DR + (LAND ? 18 : 14);
  BX = mH() + Math.cos(a) * d; BY = JY + Math.sin(a) * d; DX = DY = -1e4;
}
const TAP_MS = 220;   // one thumb: a touch shorter than this is a dash
let autoT = null;     // one thumb: what the auto-aim is on (drawn as a lock)
let P = null, foods = [], pieces = [], enemies = [], parts = [], rings = [], held = [], recipe = [], streaks = [], power = null;
let wsI = 0, wsCap = 0, wsAcc = 0, wsN = 0, wsGood = 0, wsUpAt = -1e9;   // adaptive world resolution (adaptRes)
let arriveT = 0, arriveW = 0;   // the apex's arrival shot (spawnBoss): time left · how far the camera is over to the apex (0..1)
let bossCam = 0, cam = { x: 0, y: 0 }, trans = null, shake = 0, hurt = 0, T = 0, freeze = 0, slow = 0, flipped = false;
let combo = 0, comboT = 0, dust = [], vort = [], bgCol = [0, 0, 0], powerT = 0, magnet = 0;
let inv = [], usePulse = 0;
let EV = newEvents();   // level events (src/events.js): bloom, migration, shadow
let boss = null, capT = 0, capCool = 0, wasPrey = false, bossDead = 0, bBullets = [], chunks = [], apexStat = null, hazards = [], allies = [], muts = {}, mutChoices = [];
// SURGE (the green boost, key 'bloom'; 2026-12-11, Bob: "the green power up needs to be stronger fire power. a green glow
// added for a duration to the bullets. making you bigger skips sizes too"): it used to pour 60 food on you at once, which
// jumped you up the bar. Now for SURGE_T seconds your shots hit x1.8, fire x1.6 as often, two more fly out at the sides,
// firing costs no mass, and every shot (and beam) glows green.
const SURGE_T = 10;
let surgeT = 0;
let boosts = [], mines = [], blasterT = 0, novaT = 0, introduced = new Set(), bannerT = 0, banner = null;
let tierT = 0, earlyPrey = false, noSave = false;
// FEAST (2026-12-05, gameplay critique: "you never get to feel big": the apex used to arrive the instant the bar was full,
// 5x your size, and cap your growth, so the fantasy of outgrowing what hunts you lasted a few seconds a scale). When the bar
// is full and every key is forged, FEAST_T seconds of feast come first: every hunter withers below you and panics, a fresh
// shoal of prey spills in, what is lost is replaced by prey, you may grow past the bar (to FEAST_CAP of it), the music goes
// to its climax and each bite scores double. Then the apex arrives.
const FEAST_T = 10, FEAST_CAP = 1.35, FEAST_PREY = 6;
let feast = 0, feastDone = false, feastN = 0;
// style (2026-12-05, gameplay critique: the score only measured how far you got): per scale, the hits you took and the
// bites you landed on the apex; eating the apex pays NO HIT, UNDER PAR, FEAST and BITES on top (styleScore)
let sHits = 0, sBites = 0;
let zoom = null, speck = null, orbs = [], banDue = false, banT = 0;
let kept = [];   // laws kept from scales you have cleared (laws as loot, src/rules.js LOOT)   // the zoom between scales, the old world as a speck, mutation orbs (scale zoom, below)
let ripples = [], fxKick = 0, fxDt = 0, fxPrev = null;   // screen effects (GPU only, fxFrame below)
// first-run tutorial: three in-world labels (EAT, AVOID, COLLECT), each shown once ever
let tutSeen = {}, tutL = null;
try { tutSeen = JSON.parse(localStorage.getItem('scalar_tut') || '{}') || {}; } catch (e) {}
let fx = [], ghosts = [], ghostT = 0, morph = null, shots = [], fireCD = 0, armed = false, firing = false, fireId = null, target = null;
// stakes: a run has 3 lives; LEVELS starts a practice run (no lives lost, no best, no saved run)
const LIVES = 3;
let lives = LIVES, practice = false, runT = 0, runBest0 = 0, scaleT0 = 0, lifeFlash = 0, overT = 0, clearT = 0, clearCard = null, runCard = null;
try { best = +localStorage.getItem('scalar_best3') || 0; } catch (e) {}
function saveBest() {
  if (sprint) return saveSprintBest(sprint, score);
  if (daily) return !practice && saveDailyBest(daily, score);   // a daily run keeps its own best for the day
  if (practice || score <= best) return false;
  best = score; try { localStorage.setItem('scalar_best3', String(best)); } catch (e) {}
  return true;
}

// daily universe (src/daily.js): the day this run belongs to, and a share asked for on the card
let daily = null, shareWant = false, shareMsg = null;
// DAILY SPRINT (2026-12-05, gameplay critique: a run is 40-60 minutes, a campaign rather than a session for a phone).
// SPRINT_N hand-made scales in a row from today's seed (it picks where they start, NUCLEUS to LATTICE), 1 life, no
// Continue and no saved run; it ends on the last apex with SPRINT CLEAR. Its own best for the day (`scalar_sprint`);
// the all-time BEST, the regular save and the daily's streak are untouched.
const SPRINT_N = 4;
let sprint = null, sprintClear = false;
const sprintOf = d => { const from = 1 + d.seed % 8; return { key: d.key, n: d.n, long: d.long, from, to: from + SPRINT_N }; };
function sprintBest(key) { try { const o = JSON.parse(localStorage.getItem('scalar_sprint') || '{}'); return o.key === key ? o.best || 0 : 0; } catch (e) { return 0; } }
function saveSprintBest(sp, sc) { if (sc <= sprintBest(sp.key)) return false; try { localStorage.setItem('scalar_sprint', JSON.stringify({ key: sp.key, best: Math.round(sc) })); } catch (e) {} return true; }
function startSprint() { const d = today(), sp = sprintOf(d); start(sp.from, 1, 0, [], {}, { sprint: sp, lives: 1, seed: d.seed, playtest: true }); }
// CLIMB (prototype, 2026-12-11, branch `climb`; Bob: "the gameplay is kind of boring", then "prototype A" of three
// directions: one continuous zoom). One unbroken run, no resets, no keys, no feast, no orbs between scales:
//   - reach the goal and you burst straight into the next scale (levelUp's seamless swap: your size on screen
//     carries over, the old world fades out as ghosts round you, the new one fades in). ~45-60 s a scale.
//   - hits shrink you, and below DROP_AT you FALL BACK a scale, landing DROP_TO of the way up its bar. At QUARK a
//     fall costs a life. Your size is the stake.
//   - the apex is a GATE: it turns up at GATE_AT of the bar. Eat it and you burst up at once and KEEP that scale's
//     law for the run (2 at most). Or ignore it, keep feeding and outgrow it: you climb without the law.
// `?scales` plays the old scale-by-scale game.
const CLIMB = !/[?&]scales\b/.test(location.search);
// ROOM TO ROAM (same day, Bob after playing the meal: "there is no sense of exploration now. you get to green things and
// you're already at the boss fight"): the climb's speed-ups are gone (goal x.75 -> 1, growth x1.45 -> 1), the gate is at
// .8 of the bar (was .55), and the keys are back: the first stretches of a scale end at locks whose recipe pieces you
// go out and find (an arrow points at the nearest needed one), and the last lock is the gate: its key calls the apex.
// (same day, Bob: "think we are growing way to fast": growth x1 -> .7 (the apex's chunks and bites stay x1), one swallow at most .08 -> .05 of the bar)
// (same day, Bob: "think the length on the levels are a little long now. i just want the first one to feel like the
// player is getting to know the game": growth .7 -> .9, the goal x.85, one key a scale (the gate's; QUARK none); and QUARK in the first loop is the EASY scale: growth x1.1, its goal
// x.7 more, the hunters drowsy for 12 s, one real hunter kept, and dying there costs no life)
const CLIMB_GOAL = .85, CLIMB_GROW = .9, GATE_AT = .8, DROP_AT = 1.05, DROP_TO = .45;
// THE APEX IS THE MEAL (2026-12-11, Bob, after playing the gate: "i got bigger and left the boss fight. we need to
// rethink this and look how games have already figured this out"; he picked flOw's answer: its boss is the food, you
// eat its appendages first). Past the gate nothing but the apex makes you bigger: food and prey only heal you back
// up to the gate (`apexFood` marks what may grow you: its chunks, your own torn-off chunks, bites). Breaking a weak
// point tears off a chunk to eat; once all three are gone it shrinks into prey, and eating its core climbs you.
// Swimming away gets you nothing. One swallow is worth at most BITE_CAP of the bar (SWARM's narrow creatures carry
// ~3x the mass for their size: the bot cleared it in 15 s on two swallows).
const BITE_CAP = .08;   // (.05 until the magic pass: a big meal barely showed)
let apexFood = false;
const EASY = () => CLIMB && tier === 0 && loop === 1;   // the first scale: getting to know the game
// (same day, Bob: "first level need to be longer": QUARK's shorter goal and faster growth are gone; it keeps the sleepy
// hunters, the single hunter and the free deaths)
// THE OMEN (same day, Bob: "the boss appears out of nowhere too. need a better introduction"). From OMEN_AT of the way
// to the gate the apex is seen before it comes: its own body, dim and cooled like the SHADOW event, swims past on a lane
// across your view, at the size it will arrive, each pass nearer than the last (OMEN_NEAR), a few seconds apart. It
// can't hurt you. The first pass says SOMETHING IS WATCHING, the edge arrow shows where it is, the screen trembles
// as it goes by; at the gate it comes in for real (spawnBoss, the arrival shot).
const OMEN_AT = .4, OMEN_NEAR = .72, OMEN_GAP = [3.5, 6];
let omen = null;   // { n passes so far, wait, pass: { x0, y0, dir, len, t, dur, R, seed } | null, body }
let gateDone = false, climbT = 0;   // the apex came this scale · seconds until you burst up after eating it
const GOAL = () => (CURVE[tier].goal + (loop - 1) * 6) * (CLIMB ? CLIMB_GOAL : 1);
// (2026-12-05, Bob: "you have to earn to get bigger ... you have to get full growth before the boss appears": .6 -> 1,
// so the whole growth bar is the way to the apex, and the three keys are spread over all of it)
const APEX_AT = 1, APEX = () => GOAL() * (CLIMB ? GATE_AT : APEX_AT);   // the apex predator arrives at this mass (you finish the scale by eating it)
const rOf = m => R0 * Math.sqrt(m);
// your swimming speed at the start of a scale (it climbs ~16% as you grow). 340 until 2026-12-10, Bob: "movement faster",
// then "i meant my own movement faster too": the hunters went up 16% (data.js HARD.spd) and so do you.
const SWIM = 395;
// A SAFE START (2026-12-05, gameplay critique: every scale opened in a death zone: you began at mass 1 and any hit
// under HARD.lifeAt 1.4 cost a life, so standing still on QUARK lost one in ~16 s, and the moment after a triumphant
// zoom was the most punishing one in the game). You start a scale at START_M, over the life line, so the first hit
// is a warning; and for GRACE seconds the hunters are drowsy: they don't chase or lunge unless you swim right up to them.
// (2026-12-10, Bob: "we need to increase the difficulty": the drowsy start 7 s -> 4)
const START_M = CLIMB ? 2.2 : 1.5, GRACE = 7;   // (GRACE 4 until the magic pass)
   // (CLIMB: two hits from the fall line, not one)
const drowsy = () => tierT < (EASY() ? 12 : GRACE) && !boss;
// KEYS (2026-12-03, Bob: "after a the frist level, scale up is super fast. can we slow that down a bit ... make the game
// levels feels longer. like make keys that open up the leveling"; he picked "Recipes forge keys" and "about 1.5x").
// After QUARK's first pass a scale has LOCKS() locks on the way to the apex's arrival. Your growth stops at a lock until
// you hold its key, and a recipe completed AT the lock forges it (before the lock a recipe is what it always was: score
// and a little growth; pieces you already hold when you reach the lock count, so it pays to arrive with some). Keys
// forged ahead were tried first and cost the test bot no time at all. The last lock is the arrival itself: the apex
// comes once you are big enough and hold every key. The score follows (musicAt): each stretch
// between locks is a part of the music, so a key moves it on: sparse then groove up to the first lock, full after the
// first key, the climax after the second, and the third calls the apex (the fight has its own arc, music.js owApex).
// Measured with test/bot.cjs against no locks (6 tiers, 6 runs each): 2 locks x1.23 to the end of the scale, 3 locks
// x1.29 (x1.40 to the apex arriving). The bot collects a recipe in about 10 s; a person will take longer at a lock.
let forged = 0, keyT = 0, lockSeen = 0, keyRec = null, keyHold = false;   // (keyRec: the recipe that was forged, for the header's animation)   // keys forged this scale · the caption's timer · locks you have reached (a hit that shrinks you does not take a lock back)
// locks come in one a scale (2026-12-04, Bob: "it kinda jumps when you first scale up"): QUARK 0, NUCLEUS 1, ATOM 2, then 3
// (2026-12-05, gameplay critique: 3 → 2. A lock stops the eating to send you hunting for pieces; two keep the shape
// of a scale with less of that)
const LOCKS = () => CLIMB ? (tier ? 1 : 0) : loop === 1 && tier < 2 ? tier : 2;
const lockAt = i => i >= LOCKS() ? APEX() : 1 + (APEX() - 1) * i / LOCKS();   // the mass at lock i (1..LOCKS()); lockAt(0) is where you start
const lockOn = () => !boss && !bossDead && forged < LOCKS();   // a lock is still ahead
const locked = () => lockOn() && lockSeen > forged;   // you have reached it and its key is not forged yet
// (2026-12-05, Bob: "lets have the intensity of the level music calmer down a bit": roaming stays sparse and groove, full
// comes in only on the last stretch before the apex, and the climax is saved for the fight; it was full after the first
// key and the climax after the second)
const KEY_MUSIC = { 1: [[0, .52]], 2: [[0, .34], [.34, .52]], 3: [[0, .3], [.3, .42], [.42, .54]] };   // the score's intensity over each stretch (music.js nextSection: groove from .2, full from .48, climax from .78)
const ROAM_MUSIC = .54;   // the most the score reaches before the apex (QUARK, which has no locks)
function musicAt() {
  const K = LOCKS();
  if (boss || bossDead || feast > 0) return 1;   // the fight (and the feast before it): the climax (music.js owApex has its own arc on top)
  if (!K) return ROAM_MUSIC * clamp((P.mass - 1) / ((CLIMB ? GOAL() : APEX()) - 1), 0, 1);
  const all = forged >= K, [i0, i1] = KEY_MUSIC[K][Math.min(forged, K - 1)], a = all ? 1 : lockAt(forged), b = all ? APEX() : lockAt(forged + 1);
  return i0 + (i1 - i0) * clamp((P.mass - a) / (b - a), 0, 1);
}
const eR = (ti, m) => ti === 6 ? rOf(m) * .55 : rOf(m);

function setupTier(fade = false) {
  fxPrev = null; ripples = [];   // a new or restarted scale: no trail or ripple carries over from the old layout
  ensureScale(tier + 2);   // past GALAXY: this scale and the next two (what hunts you here is what you become next)
  wsCap = 0;   // a new scale may draw lighter: let the resolution climb back
  P = { x: 0, y: 0, vx: 0, vy: 0, mass: START_M, r: rOf(START_M), h: -PI / 2, inv: 1.6, dash: 0 }; bossCam = 0; arriveT = arriveW = 0;
  cam.x = cam.y = 0;
  held = []; recipe = TIERS[tier].recipe(loop); omen = null; forged = 0; gateDone = false; climbT = 0; keyT = 0; lockSeen = 0; flipped = false; combo = 0; power = null; powerT = 6; magnet = 0; boosts = []; mines = []; blasterT = 0; surgeT = 0; novaT = 0;
  foods = []; pieces = []; enemies = []; parts = []; rings = [];
  species = speciesFor(runSeed, tier, loop, loop > 1 ? SPECIES_PER_SCALE : 1);
  const C = CURVE[tier], ne = C.ne + (loop - 1);
  for (let i = 0; i < ne && popNow() < ne; i++) spawnEnemy(lerp(C.lo, C.hi, i / Math.max(1, ne - 1)) * (1 + .12 * (loop - 1)));   // (a pack's mates take places)
  for (let i = 0; i < C.prey; i++) spawnPrey(i * PI + rnd(-.6, .6));
  tierT = 0; earlyPrey = false; tutL = null; EV = newEvents(); feast = 0; feastDone = false; feastN = 0; sHits = 0; sBites = 0;
  topUp(true);
  if (fade) { for (const f of foods) f.born = 0; for (const p of pieces) p.born = 0; for (const e of enemies) e.born = 0; }
  if (boss) Mus.boss(false, true);   // restarting mid-fight: drop the boss layer without the kill sting
  shots = []; fx = []; gulps = []; boss = null; wasPrey = false; bossDead = 0; bBullets = []; chunks = []; apexStat = null; ACTS.reset();
  makeHazards(); makeAllies(); ruleReset(RG);
  if (mu('cell') && inv.length < 3 + mu('cell')) inv.push(Object.keys(BOOSTS)[Math.random() * Object.keys(BOOSTS).length | 0]);
  dust = Array.from({ length: 240 }, () => ({ x: rnd(-ARENA, ARENA), y: rnd(-ARENA, ARENA), z: Math.random(), s: rnd(.6, 2) }));
  // currents: a few slow vortices per tier
  let s = tier * 131 + loop * 17 + 7; const r = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const tide = TIERS[tier].law === 'tide' ? 2.6 : 1;   // law TIDES: the currents are much stronger
  vort = Array.from({ length: 4 }, () => ({ x: (r() * 2 - 1) * ARENA * .6, y: (r() * 2 - 1) * ARENA * .6, s: (r() < .5 ? -1 : 1) * (60 + r() * 60) * tide, w: (260 + r() * 200) * (tide > 1 ? 1.3 : 1) }));
  streaks = Array.from({ length: 140 }, () => ({ x: rnd(-ARENA, ARENA), y: rnd(-ARENA, ARENA), life: rnd(0, 3) }));
  Mus.setTier(tier, loop);
}
function flow(x, y) {
  let fx = 0, fy = 0;
  for (const v of vort) {
    const dx = x - v.x, dy = y - v.y, d2 = dx * dx + dy * dy, k = v.s * Math.exp(-d2 / (2 * v.w * v.w)) / v.w;
    fx += -dy * k; fy += dx * k;
  }
  return [fx, fy];
}
function farPoint(min) {
  let x, y, i = 0;
  do { const a = rnd(0, TAU), d = Math.sqrt(Math.random()) * (ARENA - 80); x = Math.cos(a) * d; y = Math.sin(a) * d; i++; }
  while (Math.hypot(x - P.x, y - P.y) < min && i < 30);
  return [x, y];
}
function spawnEnemy(mass, at) {
  const [x, y] = at || farPoint(520);
  const e = { hunter: mass > (P ? P.mass : 1) * 1.17, x, y, vx: 0, vy: 0, mass, mass0: mass, r: eR(tier, mass), h: rnd(0, TAU), wander: rnd(0, TAU), seed: rnd(0, 9), lunge: 0, cd: rnd(1, 4), chase: false, flee: false, born: 1, hitT: 0, orbit: Math.random() < .35 ? (Math.random() < .5 ? 1 : -1) : 0, sp: species.length && Math.random() < (loop > 1 ? MUTANT_SHARE : FIRST_LOOP_SHARE) ? species[Math.random() * species.length | 0] : null, act: undefined };
  enemies.push(e);   // (e.act, what its body does, is settled on its first update: src/acts.js)
  if (!at && e.sp && !ACTS.OFF && ACTS.ACT_OF[e.sp.plan] === 'pack') {   // a pack: one or two mates alongside, while there is room (one over at most)
    e.pack = { m: [e], cd: 0 };
    for (let k = 0, n = Math.random() < .5 ? 1 : 2; k < n && popNow() <= popWant(); k++) {
      const a = rnd(0, TAU); spawnEnemy(mass * rnd(.85, 1), [x + Math.cos(a) * e.r * 3, y + Math.sin(a) * e.r * 3]);
      const m = enemies[enemies.length - 1]; m.sp = e.sp; m.pack = e.pack; m.h = m.wander = e.h; e.pack.m.push(m);
    }
  }
}
// Population (2026-12-02, Bob: "too many enemies are spawning during boss fight", "the keep growing on boss level is
// breaking the game"). Every enemy that goes is replaced only while the field is under the scale's count (CURVE ne,
// plus one per loop); during the apex fight that count is FIGHT_POP of it, so the arena thins out round the apex.
// Brood and school fish never earn a replacement, and in the fight replacements are sized from your mass when the
// apex arrived (boss.a0), not your current mass, so growing can't feed itself.
const FIGHT_POP = .75;   // (.6 until 2026-12-03, Bob: "we need to increase our difficulty, it was too easy")
const popWant = () => { const n = CURVE[tier].ne + (loop - 1); return boss ? Math.ceil(n * FIGHT_POP) : n; };
const popNow = () => { let n = 0; for (const e of enemies) if (!e.dead && !e.brood && !e.school) n++; return n; };
function refill(k) { if (bossDead || popNow() >= popWant()) return; if (feast > 0) k = rnd(.4, .75); spawnEnemy((boss ? boss.a0 : P.mass) * k); }   // (a feast is refilled with prey)
// HARDER (2026-12-10, Bob: "we need to increase the difficulty of the game", then "all 5" of what was proposed).
// 1. SOMETHING BIGGER ALL SCALE LONG. You outgrew every starting hunter, what replaced one you ate was a hunter only
//    6 times in 10, and in the last quarter of the bar (and the whole apex fight) always prey. Now the field keeps
//    HUNT_MIN() real hunters (1.3-1.8x you) until the feast: eating something brings a hunter while it is short
//    (eatEnemy), and every HUNT_T seconds keepHunters() makes one if you outgrew them without eating them: an edible
//    one out of sight grows up, or a new one fades in (one over the scale's count at most). Two in the apex fight (one until Bob's "bosses harder", the same day).
//    And they get bolder as the bar fills (BOLD, × bold() 0..1): they notice you from further, lunge more often, and
//    chase a little faster.
// 3. THE FIELD EVOLVES WHEN YOU DO. Every orb you take (a mutation or a kept law, evo(), EVO.max at most) gives the
//    hunters a little too: chase speed, lunge rate, how far they notice you. Half of it on generated scales, which
//    already run on loop 2's faster field. The HUD says so under the lives (HUNTERS +n), bright for a moment after a pick.
const HUNT_T = 2.5, BOLD = { range: .2, cd: .2, spd: .06 }, EVO = { max: 12, spd: .015, cd: .02, range: 8 };
const HUNT_MIN = () => boss ? (TIERS[tier].gen ? 1 : 2) : EASY() ? 1 : loop === 1 && !TIERS[tier].gen ? (CURVE[tier].peak ? 2 : 1) :   // (the magic pass: the first loop keeps one real hunter about, two on the peaks, so there is room to graze; it kept three)
   Math.min((loop === 1 && tier < 2) || TIERS[tier].gen ? 2 : 3, popWant() - 2);   // (generated scales: one fewer, and half the boldness; at full strength one in four bot runs never reached the apex)
const biggerNow = () => { let n = 0; for (const e of enemies) if (!e.dead && !e.school && !e.brood && !e.minion && e.r > P.r * 1.05) n++; return n; };
const bold = () => (loop === 1 ? .5 : 1) * (boss ? .5 : feast > 0 || bossDead ? 0 : clamp((P.mass - START_M) / (APEX() - START_M), 0, 1)) * (TIERS[tier].gen ? .5 : 1);
const evo = () => Math.min(EVO.max, Object.values(muts).reduce((a, b) => a + b, 0) + kept.length);
const evoK = () => evo() * (TIERS[tier].gen ? .5 : 1);
// a real hunter's mass, × yours: 1.3-1.8 by width (SWARM's creatures are drawn at .55 of their mass's width, eR, so there it takes 4.3-6x)
const hunterK = () => rnd(1.3, 1.8) / (eR(tier, 1) / rOf(1)) ** 2;
let huntT = HUNT_T, evoT = 0;   // the keeper's clock · seconds the HUNTERS +n tag stays bright after a pick
function keepHunters(dt) {
  if ((huntT -= dt) > 0) return; huntT = HUNT_T;
  if (feast > 0 || bossDead || zoom || trans || drowsy() || biggerNow() >= HUNT_MIN()) return;
  const m = (boss ? boss.a0 : P.mass) * hunterK(), r = eR(tier, m);
  let far = null, fd = Math.hypot(W, H) / 2 / VS + r;   // out of sight: past the screen's corner
  for (const e of enemies) { if (e.dead || e.school || e.brood || e.minion || e.pack || e.r > P.r * 1.05) continue; const d = Math.hypot(e.x - P.x, e.y - P.y); if (d > fd) { fd = d; far = e; } }
  if (far) { far.mass = far.mass0 = m; far.r = r; far.hunter = true; far.cd = rnd(1, 3); }
  else if (popNow() <= popWant()) { spawnEnemy(m, farPoint(700)); enemies[enemies.length - 1].born = 0; }
}
// a small edible enemy close by, so the first kill comes early
function spawnPrey(a = rnd(0, TAU), d = rnd(230, 320)) {
  const x = clamp(P.x + Math.cos(a) * d, -ARENA * .7, ARENA * .7), y = clamp(P.y + Math.sin(a) * d, -ARENA * .7, ARENA * .7);
  spawnEnemy(P.mass * rnd(.45, .62), [x, y]);
}
// FOOD IN PHRASES (2026-12-03, Bob: "now do the food in phrases for longer levels"). A scale keeps FOOD_K as much food
// as it did (it kept 90, scattered at random, each replaced the moment it was eaten), laid out in trails. A trail is one
// phrase of the scale's tune (Mus.phrases()): its foods a stride apart along a gentle curve, the first one bigger, each
// carrying its note, so swimming a trail from its head plays the phrase (Mus.pickup(combo, note)). A trail comes back
// whole, away from you, writing itself in note by note, once at least 4 foods are missing. Less food is slower growth:
// scales run about a fifth longer (measured with test/bot.cjs; see CLAUDE.md). Loose food (kills, blooms, bursts) is as before.
const FOOD_K = .55, TRAIL_GAP = 58;
let trailN = 0;
function foodTrail(max, initial, near) {   // near: start beside you (a scale's first trail, so there is a phrase to swim at once)
  const PH = Mus.phrases(), [n0, len] = PH[trailN++ % PH.length], n = Math.min(len, max), bend = rnd(-.3, .3);
  let a = rnd(0, TAU), [x, y] = near ? [P.x + Math.cos(a) * 110, P.y + Math.sin(a) * 110] : farPoint(initial ? 160 : 380);
  for (let i = 0; i < n; i++) {
    foods.push({ x, y, vx: 0, vy: 0, r: i ? 7.5 : 10, seed: rnd(0, 9), born: initial ? 1 : -i * .12, note: n0 + i, tr: 1 });
    a += bend; let nx = x + Math.cos(a) * TRAIL_GAP, ny = y + Math.sin(a) * TRAIL_GAP;
    if (Math.hypot(nx, ny) > ARENA - 90) { a = Math.atan2(-y, -x) + rnd(-.5, .5); nx = x + Math.cos(a) * TRAIL_GAP; ny = y + Math.sin(a) * TRAIL_GAP; }   // turn back in from the wall
    x = nx; y = ny;
  }
}
function topUp(initial = false) {
  const TI = TIERS[tier];
  const wantFood = Math.round(Math.max(45, 90 - (loop - 1) * 10) * FOOD_K);
  while (wantFood - foods.length >= 4) foodTrail(wantFood - foods.length, initial, initial && !foods.length);
  const need = {}; for (const ty of recipe) need[ty] = (need[ty] || 0) + 1;
  for (const ty in need) { let have = pieces.filter(p => p.type === ty).length; while (have++ < 2) addPiece(ty, initial); }
  while (pieces.length < 12 + loop * 2) addPiece(TI.pieces[Math.random() * TI.pieces.length | 0], initial);
}
function addPiece(type, initial) { const [x, y] = farPoint(initial ? 160 : 380); pieces.push({ type, x, y, vx: rnd(-14, 14), vy: rnd(-14, 14), r: 20, seed: rnd(0, 9), born: initial ? 1 : 0 }); }

// run: { lives, time } to resume · { practice } from LEVELS · { practice, playtest } from ?tier=n (also leaves unlocks alone)
function start(from = 0, lp = 1, sc = 0, keep = [], mm = {}, run = {}) {
  sprint = run.sprint || null; sprintClear = false;
  muts = Object.assign({}, mm); kept = (run.laws || []).filter(k => LOOT.includes(k)).slice(-KEEP_MAX); noSave = !!run.playtest; daily = run.daily || null; seenSp = new Set(); spCard = null; LIN = unpackLineage(run.lin);
  runSeed = daily ? daily.seed : run.seed || (1 + Math.random() * 2e9 | 0);
  if (daily) markPlayed(daily);
  resetGen(runSeed); ensureScale(from + 2);   // the scales past GALAXY grow from the run's seed
  Mus.init(); Mus.setMusic(SET.music); Mus.setSfx(SET.sfx);
  tier = from; loop = lp; score = sc; levelScore = sc; state = 'play'; introduced = new Set(); inv = keep.slice(0, 3 + (mm.cell || 0));
  practice = !!run.practice; lives = clamp(Math.round(run.lives) || LIVES, 1, LIVES); runT = scaleT0 = run.time || 0;
  overT = clearT = lifeFlash = 0; clearCard = runCard = null; inGameMenu = false; runBest0 = sprint ? sprintBest(sprint.key) : daily ? dailyStats(daily).best : best; runAssist = Math.max(SET.assist, run.assist | 0); AX.resetAuto();
  setupTier(true); trans = null; zoom = speck = null; orbs = []; armed = false; VS = K; banner = 'w:' + tier; bannerT = 2.4;
  saveRun();
}
// practice and playtest runs never touch the saved run, so Continue keeps the real one
function saveRun() {
  if (practice || noSave) return;
  const r = { tier, loop, score: levelScore, inv, muts, laws: kept, lives, time: Math.round(runT), seed: runSeed, assist: runAssist, lin: packLineage(LIN) };
  if (daily) return saveDailyRun(daily, r);   // a daily run never touches the regular save
  try { localStorage.setItem('scalar_run', JSON.stringify(r)); } catch (e) {}
}
function loadRun() { try { const r = JSON.parse(localStorage.getItem('scalar_run') || 'null'); return r && r.tier >= 0 && r.tier < 1000 ? r : null; } catch (e) { return null; } }
// old saves have no lives: they load with a full set
// CONTINUE from the run card: the spent run again from the scale it ended on
function continueSpent() {
  const r = runCard && runCard.resume; if (!r) return start(0);
  start(r.tier, r.loop, 0, r.inv, r.muts, { lives: LIVES, time: r.time, seed: r.seed, assist: r.assist, lin: r.lin, laws: r.laws, practice: r.practice, playtest: r.playtest });
}
function continueRun() { const r = loadRun(); if (r) start(r.tier, r.loop || 1, r.score || 0, r.inv || [], r.muts || {}, { lives: r.lives > 0 ? r.lives : LIVES, time: r.time || 0, seed: r.seed, assist: r.assist, lin: r.lin, laws: r.laws }); else start(0); }
// DAILY on the title: today's run in progress, or a new one from today's seed
function startDaily() {
  const d = today(), r = loadDailyRun(d);
  if (r) start(r.tier, r.loop || 1, r.score || 0, r.inv || [], r.muts || {}, { lives: r.lives > 0 ? r.lives : LIVES, time: r.time || 0, daily: d, assist: r.assist, lin: r.lin, laws: r.laws });
  else start(0, 1, 0, [], {}, { daily: d });
}
function restartLevel() { score = levelScore; setupTier(true); VS = K; state = 'play'; banner = 'w:' + tier; bannerT = 2.4; }
function isNeeded(type) {
  if (TIERS[tier].ordered) return recipe[held.length] === type;
  return held.filter(h => h.type === type).length < recipe.filter(r => r === type).length;
}
const GROW = .9;   // what eating is worth (2026-12-02, Bob: "make our growth slightly slower, let's not rush": .85; 2026-12-05, "make the growth slower too. just a little bit": .77; then the gameplay critique, same day: back up to .9, since a scale is long for its content and FEAST adds a stretch before the apex); feed() applies it
function feed(dm) { grow(dm * GROW * (CLIMB && !apexFood ? CLIMB_GROW : 1)); }   // (what the apex gives is not slowed)
function feedApex(dm) { apexFood = true; try { feed(dm); } finally { apexFood = false; } }   // the climb: growth only the apex gives
function grow(dm) {
  let m = P.mass + dm;
  if (dm > 0 && CLIMB && boss) {   // the climb: past the gate only the apex feeds you, and only its core takes you up
    const lid = apexFood || boss.prey ? GOAL() * .97 : APEX();
    if (m > lid) { m = Math.max(P.mass, lid); if (!apexFood && capCool <= 0) { capT = 1.6; capCool = 6; } }
  }
  if (dm > 0 && boss && !CLIMB && m > boss.ceil) { m = Math.max(P.mass, boss.ceil); if (capCool <= 0) { capT = 1.6; capCool = 8; } }   // the apex's growth limit (boss.js CAP_K): shoot it down, don't outgrow it
  if (dm > 0 && feast > 0 && m > APEX() * FEAST_CAP) m = Math.max(P.mass, APEX() * FEAST_CAP);
  if (dm > 0 && feast > 0 && CLIMB && m > GOAL() * .95) m = Math.max(P.mass, GOAL() * .95);   // (the climb: the feast stops short of the goal; the apex is still the way up)   // a feast: past the bar, up to a point
  if (dm > 0 && lockOn() && m > lockAt(forged + 1)) m = Math.max(P.mass, lockAt(forged + 1));   // a lock: no bigger until its key is forged (KEYS, above)
  P.mass = Math.max(.6, m); P.r = rOf(P.mass);
  if (lockOn() && P.mass >= lockAt(forged + 1) - .011) lockSeen = forged + 1;
}
// losing mass: while the apex is alive you never drop below its floor (set when it arrives)
function shrink(dm) { const room = P.mass - Math.max(.6, boss && !CLIMB ? boss.floor : 0); if (room > 0) grow(-Math.min(dm, room)); }
const comboMult = () => 1 + .25 * Math.min(combo - 1, 12);
function bumpCombo() { combo = comboT > 0 ? combo + 1 : 1; comboT = 1.4; return comboMult(); }
function burst(x, y, col, n, sp, life = .6) {
  if (!gfx.gl) { n = Math.ceil(n * .45); if (parts.length > 160) return; }   // phones: fewer sparks
  for (let i = 0; i < n; i++) { const a = rnd(0, TAU), s = rnd(.3, 1) * sp; parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life, col }); } }

// ------------------------------------------------------------------ input
const ptr = { x: 0, y: 0, on: false }, keys = {};
ms = { id: null, cx: LX, cy: JY, dx: 0, dy: 0 }; as = { id: null, cx: RX, cy: JY, dx: 0, dy: 0 };
let wantDash = false, wantBoost = false, dbgB = -1, mouseFire = false;
const pad = createPad();
let padToast = 0, padWas = false, navDir = 0, navT = 0;
const pauseHit = (x, y) => x > W - 56 * HS && y > 26 * HS && y < 66 * HS;
// The on-screen sticks are for fingers (2026-12-10): a device with no touch screen never shows them (they used to sit on a
// desktop window until a controller was used), and the mouse fires from anywhere. Any touch brings them in. ?touch forces them.
let touchUI = (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window || /[?&]touch/.test(location.search);
const sticksOn = () => touchUI && !pad.active;
function setStick(st, e) { let dx = X(e) - st.cx, dy = Y(e) - st.cy; const d = Math.hypot(dx, dy); if (d > JR) { const over = d - JR; st.cx += dx / d * over * .6; st.cy += dy / d * over * .6; dx = X(e) - st.cx; dy = Y(e) - st.cy; const d2 = Math.hypot(dx, dy); if (d2 > JR) { dx *= JR / d2; dy *= JR / d2; } } st.dx = dx; st.dy = dy; }
function grab(st, hx, e) {
  st.id = e.pointerId;
  const near = Math.hypot(X(e) - hx, Y(e) - JY) < JR * 1.9;
  st.cx = near ? hx : X(e); st.cy = near ? JY : Y(e);   // floating stick: appears under your thumb
  setStick(st, e);
  try { uiCv.setPointerCapture(e.pointerId); } catch (_) {}
}
uiCv.addEventListener('pointerdown', e => {
  pad.touched(); if (e.pointerType === 'touch') touchUI = true;
  if (state !== 'play') { uiTap(X(e), Y(e)); return; }
  if (pauseHit(X(e), Y(e))) { pause(); return; }
  placeBtns();
  { const dd = Math.hypot(X(e) - DX, Y(e) - DY), db = Math.hypot(X(e) - BX, Y(e) - BY);   // the nearer of the two action buttons
    if (Math.min(dd, db) < DR * 1.3) { if (dd <= db) wantDash = true; else wantBoost = true; return; } }
  const inL = Math.hypot(X(e) - LX, Y(e) - JY) < JR * 1.9, inR = Math.hypot(X(e) - RX, Y(e) - JY) < JR * 1.9;
  const moveSide = SET.swap ? X(e) >= W / 2 : X(e) < W / 2;
  if (e.pointerType === 'mouse' && (!touchUI || (!inL && !inR))) { mouseFire = true; ptr.x = X(e); ptr.y = Y(e); return; }
  if (Y(e) < H * (LAND ? .16 : .3) && !inL && !inR) return;
  if (SET.thumb) {   // one thumb: the stick comes to wherever you touch; a second finger dashes
    if (ms.id !== null && ms.id !== e.pointerId) { wantDash = true; return; }
    grab(ms, mH(), e); ms.t0 = performance.now(); return;
  }
  if (moveSide) grab(ms, mH(), e);   // always: if iOS lost the last release, the new touch takes the stick over
  else grab(as, aH(), e);
});
uiCv.addEventListener('pointermove', e => {
  if (e.pointerId === ms.id) setStick(ms, e);
  else if (e.pointerId === as.id) setStick(as, e);
  ptr.x = X(e); ptr.y = Y(e);
});
const up = e => {
  if (e.pointerId === ms.id && SET.thumb && state === 'play' && e.type === 'pointerup' && performance.now() - ms.t0 < TAP_MS) wantDash = true;   // one thumb: a tap or a flick dashes
  if (e.pointerId === ms.id) { ms.id = null; ms.dx = ms.dy = 0; ms.cx = mH(); ms.cy = JY; }
  else if (e.pointerId === as.id) { as.id = null; as.dx = as.dy = 0; as.cx = aH(); as.cy = JY; }
  if (e.pointerType === 'mouse') mouseFire = false;
};
// iOS ignores "no zoom" in the viewport tag. Swallow the touch gestures that trigger double-tap zoom,
// pinch zoom and the long-press magnifier (pointer events, which the game uses, still arrive).
uiCv.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
uiCv.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
for (const ev of ['gesturestart', 'gesturechange', 'gestureend', 'dblclick']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
let lastTouchEnd = 0;
document.addEventListener('touchend', e => { const t = performance.now(); if (t - lastTouchEnd < 400) e.preventDefault(); lastTouchEnd = t; }, { passive: false });
addEventListener('pointerup', up); addEventListener('pointercancel', up); uiCv.addEventListener('lostpointercapture', up);
// belt and braces for iOS: when no finger is left on the screen, nothing can still be holding a stick
addEventListener('touchend', e => { if (!e.touches.length) js_release(); }, { passive: true });
addEventListener('touchcancel', e => { if (!e.touches.length) js_release(); }, { passive: true });
addEventListener('blur', () => js_release());
document.addEventListener('visibilitychange', () => { if (document.hidden) js_release(); });
addEventListener('keydown', e => {
  const k = e.key.toLowerCase(); keys[k] = 1;
  if (state !== 'play') { menuKey(k); return; }
  if (k === 'escape' || k === 'p') { pause(); return; }
  if (k === ' ') wantDash = true;
  if (k === 'e' || k === 'q') wantBoost = true;
  if (k === 'm') { SET.music = !SET.music; Mus.setMusic(SET.music); saveSet(); }
  if (k === 'f' || k === 'j') firing = true;
  if (k === 'n' && e.shiftKey && state === 'play' && !trans && CLIMB) { if (boss) eatApex(); else { gateDone = true; grow(GOAL() - P.mass + .01); } }   // climb: straight up a scale (eating the apex if it is out)
  else if (k === 'n' && e.shiftKey && state === 'play' && !trans) { forged = LOCKS(); grow(GOAL() - P.mass + .01); if (feast > 0) feast = .001; else feastDone = true; }   // straight to the apex (no feast)
  if (k === 'f' && e.shiftKey && state === 'play' && !trans && !boss) { forged = LOCKS(); grow(GOAL() - P.mass + .01); feastDone = false; }   // the feast, then the apex
  if (k === 'g' && e.shiftKey && state === 'play' && !trans) grow(3);
  if (k === 't' && e.shiftKey) showTune();   // the LOOK tool (src/tune.js)
  if (k === 'l' && e.shiftKey && state === 'play' && !overT) loseLife();
  if (k === 'k' && e.shiftKey && state === 'play' && boss) eatApex();
  if (k === 'b' && e.shiftKey && state === 'play') { const ks = Object.keys(BOOSTS); dbgB = (dbgB + 1) % ks.length; collectBoost({ type: ks[dbgB], x: P.x + 40, y: P.y }); }
});
// controller: read once per frame, before update(). Sticks and triggers are read in update();
// button presses (dash, pause, menus) are handled here as one-shot edges.
function padInput(dt) {
  pad.poll();
  if (pad.connected && !padWas) padToast = 2.5;
  padWas = pad.connected; padToast = Math.max(0, padToast - dt);
  if (!pad.connected) return;
  const hit = b => pad.pressed(b);
  if (pad.down.some((d, i) => d && !pad.prev[i])) Mus.unlock();
  if (state === 'play') {
    if (hit(BTN.START) || hit(BTN.BACK)) { pause(); return; }
    if (hit(BTN.A) || hit(BTN.LB) || hit(BTN.LT)) wantDash = true;
    if (hit(BTN.X) || hit(BTN.Y) || hit(BTN.RB)) wantBoost = true;
    return;
  }
  // menus: D-pad or left stick moves the highlight (holding repeats), A picks, B goes back
  if (hit(BTN.A)) { menuKey('enter'); return; }
  if (hit(BTN.B) || (hit(BTN.START) && state === 'paused')) { menuKey('escape'); return; }
  if (hit(BTN.START)) { menuKey('enter'); return; }
  const dir = Math.abs(pad.my) > .5 ? Math.sign(pad.my) : Math.abs(pad.mx) > .5 ? Math.sign(pad.mx) : 0;
  if (dir !== navDir) { navDir = dir; navT = .38; if (dir) menuKey(dir > 0 ? 'arrowdown' : 'arrowup'); }
  else if (dir && (navT -= dt) <= 0) { navT = .12; menuKey(dir > 0 ? 'arrowdown' : 'arrowup'); }
}
// rumble follows the SCREEN SHAKE setting
function buzz(strong, weak, ms) { if (SET.shake && pad.active) pad.rumble(strong, weak, ms); }
function padGlyph(x, y, label) {
  ctx.save(); ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, 7, 0, TAU); ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = `500 8px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, x, y + .5);
  ctx.restore();
}
addEventListener('keyup', e => { const k = e.key.toLowerCase(); keys[k] = 0; if ((k === 'f' || k === 'j') && fireId === null) firing = false; });

// ------------------------------------------------------------------ update
function update(rdt) {
  T += rdt; fxDt += rdt; fxKick = Math.max(0, fxKick - rdt * 2.2);
  if (ripples.length) { for (const r of ripples) r.t += rdt; ripples = ripples.filter(r => r.t < r.dur); }
  shake = Math.max(0, shake - rdt * 3); hurt = Math.max(0, hurt - rdt * 2); capT = Math.max(0, capT - rdt); keyT = keyHold ? keyT : Math.max(0, keyT - rdt); capCool = Math.max(0, capCool - rdt);
  if (state === 'finale') { updateFinale(rdt); return; }   // the ending: the world is frozen
  if (state === 'play' || state === 'paused' || state === 'over' || inGameMenu) bgCol = mix(bgCol, TIERS[tier].col, 1 - Math.exp(-rdt * 1.5));
  else bgCol = mix(bgCol, TIERS[Math.floor(T / 5) % NT].col, 1 - Math.exp(-rdt * 1.2));
  if (state !== 'play') return;
  runT += rdt; lifeFlash = Math.max(0, lifeFlash - rdt); evoT = Math.max(0, evoT - rdt); if (SET.assist > runAssist) runAssist = SET.assist;
  if (overT > 0 && (overT -= rdt) <= 0) { gameOver(); return; }   // the last life: a beat of slow motion, then the run card
  if (freeze > 0) { freeze -= rdt; return; }
  if (slow > 0) slow -= rdt;
  const dt = rdt * (slow > 0 ? .35 : 1);
  if (zoom && zoomHold(rdt)) return;   // the zoom between scales holds the new one still at first

  if (trans) {
    trans.t += rdt;
    const done = trans.t >= trans.dur;
    if (trans.kind === 'ascend' && done) {
      if (tier === NT - 1) { loop++; tier++; setupTier(); trans = { kind: 'warp', t: 0, dur: 2.2 }; Mus.warp(); }   // past GALAXY: on into generated scales
      else { tier++; setupTier(); trans = { kind: 'arrive', t: 0, dur: 1.8 }; }
      return;
    }
    if (trans.kind === 'warp' && done) { trans = { kind: 'arrive', t: 0, dur: 1.8 }; return; }
    if (trans.kind === 'arrive' && done) trans = null;
    if (trans && trans.kind !== 'arrive') return;
  }
  comboT = Math.max(0, comboT - dt); usePulse = Math.max(0, usePulse - dt);
  magnet = Math.max(0, magnet - dt);
  ghostT = Math.max(0, ghostT - dt);
  if (morph && (morph.t -= dt / 1.0) <= 0) morph = null;
  for (const e of enemies) { e.born = Math.min(1, (e.born ?? 1) + dt * .8); e.hitT = Math.max(0, (e.hitT || 0) - dt); }
  // targeting & firing
  target = null;
  let aim = null;
  if (as.id !== null && Math.hypot(as.dx, as.dy) > JR * .22) { const want = Math.atan2(as.dy, as.dx); P.aim = P.aim === undefined ? want : P.aim + angDiff(want, P.aim) * (1 - Math.exp(-dt * 18)); aim = P.aim; }
  else if (pad.am > .2) { const want = Math.atan2(pad.ay, pad.ax); P.aim = P.aim === undefined ? want : P.aim + angDiff(want, P.aim) * (1 - Math.exp(-dt * 18)); aim = P.aim; }
  else if (mouseFire) aim = Math.atan2((ptr.y - H / 2) / VS + cam.y - P.y, (ptr.x - W / 2) / VS + cam.x - P.x);
  else if (keys.f || keys.j || pad.trigger) aim = P.h;
  autoT = null;
  if (aim === null && SET.thumb && !trans && overT <= 0 && clearT <= 0) {   // one thumb: fire straight ahead when it would hit (src/access.js)
    const Wp = WEAPONS[tier], sc = P.r / R0, go = Math.hypot(ms.dx, ms.dy) > JR * .15 ? Math.atan2(ms.dy, ms.dx) : P.h;   // the way you are going: the stick, else your heading
    autoT = AX.autoTarget({ P, boss, enemies, wpPos, wpOpen, lastPoint: BS.lastPoint, range: AX.weaponRange(Wp, sc) * .92, shotSp: Wp.beam ? 1e4 : Wp.sp * sc ** .35, dt, ahead: go });
    if (autoT) aim = P.aim = go;
  }
  if (blasterT > 0) {
    let bd = 1e9;
    for (const e of enemies) { const d = Math.hypot(e.x - P.x, e.y - P.y) - e.r; const w = d - (e.chase ? 250 : 0); if (d < 650 * (P.r / R0) ** .5 && w < bd) { bd = w; target = e; } }
    if (aim === null && target) aim = Math.atan2(target.y + target.vy * .15 - P.y, target.x + target.vx * .15 - P.x);
  }
  fireCD -= dt;
  if (aim !== null && fireCD <= 0) fire(aim, blasterT > 0);
  for (const f of fx) f.t += dt;
  fx = fx.filter(f => f.t < f.dur);
  for (const b of shots) {
    b.life -= dt;
    if (b.style === 'beam') continue;
    if (b.homing) {
      let best = null, bd = 520 * (P.r / R0) ** .5;
      for (const e of enemies) { if (e.dead) continue; const d = Math.hypot(e.x - b.x, e.y - b.y); if (d < bd) { bd = d; best = e; } }
      if (boss) for (const p of boss.pts) {   // homing shots also seek a boss's open weak points
        if (p.hp <= 0 || !wpOpen(p, b.x, b.y)) continue; const [px, py] = wpPos(p), d = Math.hypot(px - b.x, py - b.y);
        if (d < bd * 1.5) { bd = d; best = { x: px, y: py }; }
      }
      if (best) { const sp = Math.hypot(b.vx, b.vy), cur = Math.atan2(b.vy, b.vx), want = Math.atan2(best.y - b.y, best.x - b.x), na = cur + clamp(angDiff(want, cur), -b.homing * dt, b.homing * dt); b.vx = Math.cos(na) * sp; b.vy = Math.sin(na) * sp; }
    }
    if (b.drag !== 1) { b.vx *= b.drag; b.vy *= b.drag; }
    (b.tr || (b.tr = [])).unshift(b.x, b.y); if (b.tr.length > 16) b.tr.length = 16;   // trail: last 8 positions
    if (b.wv) {   // ELECTRON PAIR: two shots twist round each other along one line
      const w = b.wv; w.bx += b.vx * dt; w.by += b.vy * dt; w.t += dt;
      const sp = Math.hypot(b.vx, b.vy) || 1, off = w.A * Math.sin(w.t * 26 + w.ph) * Math.min(1, w.t * 10);
      b.x = w.bx - b.vy / sp * off; b.y = w.by + b.vx / sp * off;
    } else { b.x += b.vx * dt; b.y += b.vy * dt; }
    if (boss && b.life > 0) {
      for (const p of boss.pts) {
        if (p.hp <= 0 || b.life <= 0 || b.hit.has(p)) continue; const [px, py] = wpPos(p);
        if (Math.hypot(b.x - px, b.y - py) < wpR() * 1.35) {
          if (!wpOpen(p, P.x, P.y)) { if (!b.pierce) { b.life = 0; burst(b.x, b.y, COL.wht, 3, 90, .15); } continue; }   // shut: it pings off
          b.hit.add(p); hitWeak(p, b.dmg, b.x, b.y); if (!b.pierce) b.life = 0;   // a piercing shot hits each weak point once
        }
      }
      if (boss && b.life > 0 && Math.hypot(b.x - boss.x, b.y - boss.y) < boss.r * .78) { b.life = 0; const lp = BS.lastPoint(boss); if (BS.choke(G, boss, b.dmg)) {} else if (lp && !boss.prey) G.hitWeak(lp, b.dmg * BS.LAST_K); else boss.extra = Math.max(0, boss.extra - b.dmg * .6); burst(b.x, b.y, [255, 200, 150], 3, 90, .2); }   // body hits knock off what it has eaten (a devourer that is inhaling chokes on them)
    }
    for (const h of hazards) if (h.kind === 'rock' && b.life > 0 && Math.hypot(b.x - h.x, b.y - h.y) < h.r) { b.life = 0; h.hp -= 1; burst(b.x, b.y, h.col, 4, 120, .25); if (h.hp <= 0) { h.dead = true; spawnFood(h.x, h.y, 8, 200); rings.push({ x: h.x, y: h.y, r: h.r, t: 0, dur: .6, col: h.col }); } }
    hazards = hazards.filter(h => !h.dead);
    for (const e of enemies) {
      if (b.life <= 0 || e.dead || b.hit.has(e)) continue;
      if (Math.hypot(b.x - e.x, b.y - e.y) < e.r * .85) {
        b.hit.add(e); damage(e, b.dmg, b.vx * .3, b.vy * .3, b.x, b.y, b.ally);
        if (!b.pierce) b.life = 0;
      }
    }
  }
  shots = shots.filter(b => b.life > 0);

  // --- input
  let ix = 0, iy = 0;
  const kx = (keys.arrowright || keys.d ? 1 : 0) - (keys.arrowleft || keys.a ? 1 : 0);
  const ky = (keys.arrowdown || keys.s ? 1 : 0) - (keys.arrowup || keys.w ? 1 : 0);
  if (kx || ky) { const m = Math.hypot(kx, ky); ix = kx / m; iy = ky / m; }
  else if (pad.mm) { ix = pad.mx; iy = pad.my; }
  else if (ms.id !== null) { const jm = Math.hypot(ms.dx, ms.dy) / JR; if (jm > .04) { const t = Math.min(1, (jm - .04) / .7), m = (t * (2 - t)) / jm; ix = ms.dx / JR * m; iy = ms.dy / JR * m; } }
  if (overT > 0) ix = iy = 0;
  { const si = 1 - Math.exp(-dt * 14); P.ix = lerp(P.ix || 0, ix, si); P.iy = lerp(P.iy || 0, iy, si); ix = P.ix; iy = P.iy; }
  [ix, iy] = ruleInput(RG, ix, iy);   // (LATTICE: six directions)
  // --- dash
  P.dash = Math.max(0, P.dash - dt);
  if (wantBoost && inv.length) activate(inv.shift());
  wantBoost = false;
  if (wantDash && P.dash <= 0 && !trans) {
    const dl = Math.hypot(ix, iy), dxn = dl > .1 ? ix / dl : Math.cos(P.h), dyn = dl > .1 ? iy / dl : Math.sin(P.h);
    P.vx = dxn * 1100 * (R0 / P.r) ** .1; P.vy = dyn * 1100 * (R0 / P.r) ** .1; P.dash = 1.4 * (.7 ** mu('reflex')); P.inv = Math.max(P.inv, .3); P.bit = false;
    burst(P.x, P.y, TIERS[tier].col, 16, 260, .4); Mus.dash(); ruleDash(RG, dxn, dyn);
  }
  wantDash = false;
  let spd = SWIM * (P.r / R0) ** .08 * (1 - .012 * held.length) * (1 + .12 * mu('swift'));
  for (const h of hazards) if (h.kind === 'slow' && Math.hypot(P.x - h.x, P.y - h.y) < h.r) spd *= .55;
  const pushing = Math.hypot(ix, iy) > .05;
  const drift = TIERS[tier].law === 'drift';   // law DRIFT: you glide and are hard to stop
  const k = 1 - Math.exp(-dt * (P.dash > 1.15 ? 2 : pushing ? (drift ? 2.4 : 11) : (drift ? .45 : 6)));
  if (!ruleSteer(RG, ix, iy, spd, dt)) { P.vx += (ix * spd - P.vx) * k; P.vy += (iy * spd - P.vy) * k; }   // (ORBIT steers you itself)
  const [fx0, fy0] = flow(P.x, P.y), fk = 1.2 * (1 - .4 * (boss ? 1 : 0)); P.vx += fx0 * dt * fk; P.vy += fy0 * dt * fk;   // currents ease off in a boss fight (they fade from view too)
  // gravity wells (cosmic tiers)
  let danger = 0;
  if (TIERS[tier].gravity) for (const e of enemies) {
    if (e.r <= P.r * 1.05) continue;
    const dx = e.x - P.x, dy = e.y - P.y, d = Math.hypot(dx, dy), reach = e.r * 6;
    if (d < reach && d > 1) { const g = 260 * CURVE[tier].grav * (1 - d / reach) ** 1.5; P.vx += dx / d * g * dt; P.vy += dy / d * g * dt; danger = Math.max(danger, 1 - d / reach); }
  }
  P.x += P.vx * dt; P.y += P.vy * dt;
  { const h0 = P.h; if (Math.hypot(P.vx, P.vy) > 25) P.h += angDiff(Math.atan2(P.vy, P.vx), P.h) * (1 - Math.exp(-dt * 9));
    if (dt > 0) { const sw = Math.min(1, Math.hypot(P.vx, P.vy) / 400), k = 1 - Math.exp(-dt * 3);   // your 3D lean (the amoeba draws through it): bank into turns, tip forward with speed
      P.bank = (P.bank || 0) + (clamp(angDiff(P.h, h0) / dt * .55, -1.1, 1.1) - (P.bank || 0)) * k; P.tip = (P.tip || 0) + (sw * .18 - (P.tip || 0)) * k; P.rp = (P.rp || 0) + dt * (1.4 + sw); } }
  const pr = Math.hypot(P.x, P.y); if (pr > ARENA - P.r) { P.x *= (ARENA - P.r) / pr; P.y *= (ARENA - P.r) / pr; }
  P.inv = Math.max(0, P.inv - dt); ruleUpdate(RG, dt, ix, iy, spd);   // the scale's rule of reality (src/rules.js)
  { const lf = 1 - Math.exp(-dt * 3); cam.lx = lerp(cam.lx || 0, P.vx * .16, lf); cam.ly = lerp(cam.ly || 0, P.vy * .16, lf);
    // boss fights frame the boss and you (not the whole arena)
    const near = boss ? clamp(1.6 - Math.hypot(boss.x - P.x, boss.y - P.y) * VS / Math.max(W, H), 0, 1) : 0;   // the apex close by: the camera leans out to show it (it never locks)
    bossCam += (near * .8 - bossCam) * (1 - Math.exp(-dt * 2.2));   // leans most of the way to the pair (it was .5; with APEX_ZOOM the apex would hang off the edge)
    // the arrival shot: over to the apex in the first fifth, held, then back to the pair over the last two fifths
    if (arriveT > 0 && boss) { arriveT -= rdt; const u = clamp(1 - arriveT / ARRIVE_SHOT, 0, 1); arriveW = ease(clamp(u / .2, 0, 1)) * ease(clamp((1 - u) / .4, 0, 1)); bossCam = Math.max(bossCam, Math.min(.8, bossCam + rdt * 2.5)); }
    else { arriveT = 0; arriveW = 0; }
    if (boss) bossFrame();
    const k = ease(clamp(bossCam, 0, 1)), aw = arriveW * ARRIVE_LEAN;
    const tx = lerp(lerp(P.x + cam.lx, bossView.x, k), boss ? boss.x : 0, aw), ty = lerp(lerp(P.y + cam.ly, bossView.y, k), boss ? boss.y : 0, aw);
    const cf = 1 - Math.exp(-(arriveT > 0 ? rdt * 5 : dt * 7)); cam.x += (tx - cam.x) * cf; cam.y += (ty - cam.y) * cf; }

  // --- boosts (introduced periodically)
  powerT -= dt; bannerT = Math.max(0, bannerT - dt);
  P.gulp = Math.max(0, (P.gulp || 0) - dt / .55);
  for (const g of gulps) {
    g.t += dt;
    if (g.t >= g.dur && !g.done) {   // swallowed: you swell for a beat, and it bursts inside you
      g.done = true; P.gulp = 1; ripple(P.x, P.y, P.r * 6, 9, .7);
      burst(P.x, P.y, TIERS[tier].col, 30, 300, .7); burst(P.x, P.y, COL.wht, 12, 200, .45);
      rings.push({ x: P.x, y: P.y, r: P.r * .9, t: 0, dur: .7, col: TIERS[tier].col });
    }
  }
  if (gulps.length) gulps = gulps.filter(g => !g.done);
  if (spCard && !(bannerT > 0 && !spCard.caught)) { spCard.t -= dt; if (spCard.t <= 0) spCard = null; }   // (the magic pass: a NEW SPECIES card waits for the banner, it was drawn over it)
  else if (species.length && !boss && bannerT <= 0) {   // the first time a new species swims into view, name it
    const vx = W / 2 / VS, vy = H / 2 / VS;
    for (const e of enemies) if (e.sp && !seenSp.has(e.sp.name) && Math.abs(e.x - cam.x) < vx && Math.abs(e.y - cam.y) < vy) {
      seenSp.add(e.sp.name); const known = entryOf(book, e.sp); record(book, e.sp, loop, false);
      if (!known) { spCard = { name: e.sp.name, col: e.sp.col, t: 1.8, dur: 1.8, rare: e.sp.rare }; break; }
    }
  }
  if (powerT <= 0 && boosts.length < 2) {
    const pool = boostPool(), fresh = pool.filter(k => !introduced.has(k));
    const type = fresh.length && Math.random() < .7 ? fresh[0] : pool[Math.random() * pool.length | 0];
    const a = rnd(0, TAU), d = rnd(260, 520) * (P.r / R0) ** .5;
    boosts.push({ type, x: clamp(P.x + Math.cos(a) * d, -ARENA + 80, ARENA - 80), y: clamp(P.y + Math.sin(a) * d, -ARENA + 80, ARENA - 80), t: 0 });
    powerT = rnd(8, 13);
  }
  for (const b of boosts) {
    b.t += dt; const [fx, fy] = flow(b.x, b.y); b.x += fx * dt * .6; b.y += fy * dt * .6;
    if (Math.hypot(b.x - P.x, b.y - P.y) < P.r + 26) { b.dead = true; collectBoost(b); }
    else if (b.t > BOOSTS[b.type].life) b.dead = true;
  }
  boosts = boosts.filter(b => !b.dead);
  // nova: charge then detonate around you
  if (novaT > 0) { novaT -= dt; if (novaT <= 0) blast(P.x, P.y, 420 * (P.r / R0) ** .55, .5, BOOSTS.nova.col); }
  // mines: drift, arm, detonate on contact or timeout
  for (const mn of mines) {
    mn.t += dt; mn.vx *= .96; mn.vy *= .96; const [fx, fy] = flow(mn.x, mn.y);
    mn.x += (mn.vx + fx) * dt; mn.y += (mn.vy + fy) * dt;
    let boom = mn.t > 14;
    if (mn.t > mn.arm) for (const e of enemies) if (!e.dead && Math.hypot(e.x - mn.x, e.y - mn.y) < e.r + 24) { boom = true; break; }
    if (boom) { mn.dead = true; blast(mn.x, mn.y, 230 * (P.r / R0) ** .5, .4, BOOSTS.mines.col); }
  }
  mines = mines.filter(m => !m.dead);
  blasterT = Math.max(0, blasterT - dt); surgeT = Math.max(0, surgeT - dt);

  // --- food
  const magR = magnet > 0 ? 340 + P.r * 3 : P.r * 2.2 * (1 + .3 * mu('maw')), shy = TIERS[tier].law === 'shy' && magnet <= 0;   // law SHY FOOD: food runs from you (a magnet calms it)
  for (const f of foods) {
    f.born = Math.min(1, f.born + dt * 2);
    const [fx, fy] = flow(f.x, f.y);
    const jit = f.tr ? 5 : 20;   // a trail holds its line (it still drifts with the flow)
    f.vx += (rnd(-1, 1) * jit + fx) * dt; f.vy += (rnd(-1, 1) * jit + fy) * dt; f.vx *= .985; f.vy *= .985;
    if (shy) { const ex = f.x - P.x, ey = f.y - P.y, ed = Math.hypot(ex, ey), er = 190 + P.r * 3; if (ed < er && ed > magR) { const s = 110 * (1 - ed / er) * dt / ed; f.vx += ex * s; f.vy += ey * s; } }
    f.x += f.vx * dt; f.y += f.vy * dt;
    const r = Math.hypot(f.x, f.y); if (r > ARENA - 20) { f.vx -= f.x / r * 30; f.vy -= f.y / r * 30; }
    const d = Math.hypot(f.x - P.x, f.y - P.y);
    if (d < magR && d > 1) { const pull = (magnet > 0 ? 900 : 260) * dt / d; f.x -= (f.x - P.x) * pull * .5; f.y -= (f.y - P.y) * pull * .5; }
    if (d < P.r + f.r && ruleMouth(RG, f.x, f.y)) {   // (LOCK AND KEY: only through your front)
      f.dead = true; const mlt = bumpCombo(); feed(.09 * (1 + .2 * mu('forage'))); score += Math.round(10 * mlt * loop); ruleAte(RG);
      burst(f.x, f.y, TIERS[tier].food, 5, 120, .35); Mus.pickup(combo, f.note);
    }
  }
  // --- pieces
  for (const p of pieces) {
    p.born = Math.min(1, p.born + dt * 2);
    const [fx, fy] = flow(p.x, p.y);
    p.vx += (rnd(-1, 1) * 25 + fx) * dt; p.vy += (rnd(-1, 1) * 25 + fy) * dt; p.vx *= .985; p.vy *= .985;
    p.x += p.vx * dt; p.y += p.vy * dt;
    const r = Math.hypot(p.x, p.y); if (r > ARENA - 30) { p.vx -= p.x / r * 40; p.vy -= p.y / r * 40; }
    const dx = p.x - P.x, dy = p.y - P.y, d = Math.hypot(dx, dy);
    if (d < P.r + p.r) {
      if (isNeeded(p.type)) {
        held.push({ type: p.type, a: Math.atan2(dy, dx) }); p.dead = true; bumpCombo();
        if (!CLIMB) feed(.05); burst(p.x, p.y, PIECE[p.type].col, 10, 160, .45); Mus.pickup(combo + 2);
      }   // pieces you don't need drift through you
    }
  }
  foods = foods.filter(f => !f.dead); pieces = pieces.filter(p => !p.dead);

  // --- build
  if (recipe.length && held.length >= recipe.length) {
    const mlt = bumpCombo();
    if (locked()) { forged++; keyT = KEY_T; keyRec = recipe.slice(); }   // a recipe built at a lock is its key
    score += Math.round(150 * (tier + 1) * loop * mlt); if (!CLIMB) feed(1.5);   // (CLIMB, Bob: "the keys are make it a big jump. the keys dont make you grow": a recipe only opens the lock)
    rings.push({ x: P.x, y: P.y, r: P.r, t: 0, dur: 1.2, col: TIERS[tier].col, prod: true });
    burst(P.x, P.y, TIERS[tier].col, 40, 320, .9); Mus.build(); shake = keyT === KEY_T ? .15 : .4; buzz(.2, .6, 150);
    held = []; recipe = TIERS[tier].recipe(loop);
  }
  held.forEach(h => { h.a += dt * 1.6; });

  // --- enemies
  const C = CURVE[tier], base = (130 + 10 * Math.min(tier, 7)) * C.spd * (1 + .22 * (loop - 1)) * (TIERS[tier].gravity ? .45 : 1);
  const bd = bold(), ev = evoK(), huntK = (1 + BOLD.spd * bd) * (1 + EVO.spd * ev), cdK = (1 - BOLD.cd * bd) * (1 - EVO.cd * ev);   // bolder as the bar fills, and a little for every orb you took (HARDER, above)
  keepHunters(dt);
  const range = (HARD.range + 80 * (loop - 1)) * (1 + BOLD.range * bd) + EVO.range * ev, lure =EV.cur && EV.cur.k === 'bloom' && EV.cur.t > 3 && EV.cur.t < EV.cur.dur * .8 ? EV.cur : null;   // (you get a head start)
  for (const e of enemies) {
    if (e.dead) continue;
    const dx = P.x - e.x, dy = P.y - e.y, d = Math.hypot(dx, dy);
    const bigger = e.r > P.r * 1.05, edible = P.r > e.r * 1.08;
    e.chase = bigger && d < range && ruleSeen(RG, e, d) && (!drowsy() || d < e.r + P.r * 2);   // (CAMOUFLAGE: keep still and they lose you; a safe start: drowsy)
    e.flee = edible && d < range * .85;
    let want, lured = false;
    if (e.school) want = fishHeading(e, P, T);   // a migrating school keeps its course (it swerves round you)
    else if (e.chase) want = Math.atan2(dy, dx) + (e.orbit && d > e.r * 2.2 ? e.orbit * .9 : 0);
    else if (e.flee) want = Math.atan2(-dy, -dx) + .4 * Math.sin(T + e.seed);
    else if (lure && e.seed < 4.5 && Math.hypot(lure.x - e.x, lure.y - e.y) < 900) { want = Math.atan2(lure.y - e.y, lure.x - e.x) + .3 * Math.sin(T + e.seed); lured = true; }   // a bloom draws about half the idle hunters
    else { e.wander += rnd(-1, 1) * dt * 1.4; want = e.wander; }
    if (e.act === undefined) e.act = ACTS.actOf(e, TIERS[tier].gravity);
    let lungeOk = true, turnK = 1;
    if (e.act) { lungeOk = ACTS.steer(RG, e, dx, dy, d, dt, TIERS[tier].gravity); if (e.aw !== null) want = e.aw; turnK = e.at; }   // spit, inhale, sting, pack: src/acts.js
    if (!e.school && Math.hypot(e.x, e.y) > ARENA - e.r - 60) want = e.wander = Math.atan2(-e.y, -e.x);
    const dh = clamp(angDiff(want, e.h), -dt * 2.4 * turnK, dt * 2.4 * turnK); e.h += dh;
    if (dt > 0) { const kb = 1 - Math.exp(-dt * 2.2), sw = Math.min(1, Math.hypot(e.vx || 0, e.vy || 0) / 240); e.rp = (e.rp || e.seed * 3) + dt * (1.6 + .8 * sw); e.sw = (e.sw || 0) + (sw - (e.sw || 0)) * (1 - Math.exp(-dt * 2)); e.bank = (e.bank || 0) + (clamp(dh / dt * .6, -1.2, 1.2) - (e.bank || 0)) * kb;   // (the rock's phase is carried, not sin(T × speed): that jumped whenever the speed changed, Bob: "twitching too much"; the bank eases over ~.45 s, it followed a wander's jitter)
      e.dive = (e.dive || 0) + ((e.lunge > 0 ? .6 : 0) - (e.dive || 0)) * (1 - Math.exp(-dt * 6)); }   // banks into its turns, dips its nose into a lunge (drawn through R.mo)
    let sp = (e.school ? e.school.sp : base * (45 / e.r) ** .25 * (e.chase ? huntK : e.flee ? .82 : lured ? .75 : .45)) * (e.act ? e.ak : 1);
    e.cd -= dt;
    if (lungeOk && e.chase && d < 260 + e.r && e.cd <= 0 && e.lunge <= 0 && !TIERS[tier].gravity) { e.lunge = .55; e.cd = Math.max(1, C.cd * (loop > 1 ? .6 : 1) * cdK); }
    if (e.lunge > 0) { e.lunge -= dt; sp *= 1 + (C.lunge - 1) * AS().lunge; }   // (ASSIST softens the burst)
    const [fx, fy] = flow(e.x, e.y);
    e.vx += (Math.cos(e.h) * sp - e.vx) * (1 - Math.exp(-dt * 3)) + fx * dt * .5; e.vy += (Math.sin(e.h) * sp - e.vy) * (1 - Math.exp(-dt * 3)) + fy * dt * .5;
    e.x += e.vx * dt; e.y += e.vy * dt;
    const r = Math.hypot(e.x, e.y);
    if (e.school && e.born >= 1 && r > ARENA - e.r - 20 && e.x * e.vx + e.y * e.vy > 0) { e.dead = true; e.gone = true; continue; }   // the school swims on out of this world
    if (r > ARENA - e.r * .6) { e.x *= (ARENA - e.r * .6) / r; e.y *= (ARENA - e.r * .6) / r; }
    for (const f of foods) if (!f.dead && Math.abs(f.x - e.x) < e.r && Math.abs(f.y - e.y) < e.r && Math.hypot(f.x - e.x, f.y - e.y) < e.r) { f.dead = true; e.mass = Math.min(e.mass + .04, e.mass0 * 1.35); e.r = eR(tier, e.mass); }
    if (e.chase) danger = Math.max(danger, clamp(1 - (d - e.r) / 520, 0, 1));
    if (bigger && d < e.r * .8 + P.r * .6 && P.inv <= 0) hit(e);
    else if (edible && d < P.r * (G.dashing ? 1.35 : .9) + e.r * .3 && ruleMouth(RG, e.x, e.y)) eatEnemy(e);   // (a dash bites from further off)
  }
  // enemies eat each other (and shove)
  for (let i = 0; i < enemies.length; i++) for (let j = i + 1; j < enemies.length; j++) {
    const a = enemies[i], b = enemies[j]; if (a.dead || b.dead) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    const [big, small] = a.r >= b.r ? [a, b] : [b, a];
    if (big.r > small.r * 1.2 && d < big.r * .7) {
      small.dead = true; big.mass = Math.min(big.mass + small.mass * .4, GOAL() * .9); big.mass0 = Math.max(big.mass0, big.mass); big.r = eR(tier, big.mass);
      burst(small.x, small.y, COL.danger, 18, 220, .6); rings.push({ x: small.x, y: small.y, r: small.r, t: 0, dur: .7, col: COL.danger });
      continue;
    }
    const m = (a.r + b.r) * .75;
    if (d < m && d > 0) { const p = (m - d) / 2 / d; a.x -= dx * p; a.y -= dy * p; b.x += dx * p; b.y += dy * p; }
  }
  const lost = enemies.filter(e => e.dead && !e.eatenByPlayer && !e.school && !e.brood).length;   // (school fish and brood don't come back)
  enemies = enemies.filter(e => !e.dead);
  for (let i = 0; i < lost; i++) refill(rnd(1.2, 1.7));   // (the level keeps going round the apex, thinner: see refill)
  foods = foods.filter(f => !f.dead);
  ACTS.update(RG, dt);   // spores and stings

  if (!flipped && enemies.some(e => e.hunter && P.r > e.r * 1.08)) {
    flipped = true; slow = .9; Mus.flip();
    rings.push({ x: P.x, y: P.y, r: P.r, t: 0, dur: 1.4, col: COL.wht }); rings.push({ x: P.x, y: P.y, r: P.r * 1.5, t: 0, dur: 1.8, col: TIERS[tier].col });
  }
  Mus.set(musicAt(), danger);

  // flow streaks
  for (const s of streaks) {
    const [fx, fy] = flow(s.x, s.y); s.px = s.x; s.py = s.y; s.x += fx * dt * 2.2; s.y += fy * dt * 2.2; s.life -= dt;
    if (s.life <= 0) { s.x = cam.x + rnd(-900, 900); s.y = cam.y + rnd(-900, 900); s.px = s.x; s.py = s.y; s.life = rnd(1.5, 4); }
  }
  for (const p of parts) { p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= .94; p.vy *= .94; p.life -= dt; }
  parts = parts.filter(p => p.life > 0);
  rings = rings.filter(r => (r.t += dt) < r.dur);
  topUp();

  if (CLIMB) {
    if (!boss && !bossDead && !gateDone && !climbT && P.mass >= APEX() - .011 && forged >= LOCKS()) { gateDone = true; if (feastDone) spawnBoss(); else startFeast(); }   // the gate (the magic pass: a FEAST first, then the apex)
    updateOmen(dt);
    if (climbT > 0) { if ((climbT -= dt) <= 0) climbUp(); }
    else if (P.mass >= GOAL() && !boss && !feast && !bossDead && !zoom && overT <= 0) climbUp();   // (not while the apex is swallowed: the zoom-out takes you up)
    else if (P.mass < DROP_AT && overT <= 0) climbDie();
  }
  else if (!boss && !bossDead && !feast && P.mass >= APEX() && forged >= LOCKS()) { if (feastDone) spawnBoss(); else startFeast(); }
  if (feast > 0 && (feast -= dt) <= 0) { feast = 0; feastDone = true; if (!boss && !bossDead) spawnBoss(); }
  if (boss) updateBoss(dt);
  if (chunks.length) updateChunks(dt);
  if (bossDead > 0) { const z = zoomable(); if (z) pullBack(rdt); if ((bossDead -= dt) <= (z ? .6 : 0)) { bossDead = 0; if (sprint && tier >= sprint.to - 1) { sprintClear = true; gameOver(); } else if (z) zoomStart(); else if (finaleDue()) startFinale(); else levelClear(); } }   // every scale zooms out into the next; GALAXY's apex in the first loop is the ending; past it, the end card
  if (clearT > 0) { P.inv = Math.max(P.inv, .5); if ((clearT -= rdt) <= 0) { clearCard = null; offerMutations(); } }
  updateHazards(dt); updateAllies(dt); updateEvents(G, EV, dt);
  tierT += dt;
  // QUARK: if nothing edible is near after a few seconds, a small one drifts in
  if (tier === 0 && !earlyPrey && tierT > 3.5 && !boss) {
    earlyPrey = true;
    if (!enemies.some(e => P.r > e.r * 1.08 && Math.hypot(e.x - P.x, e.y - P.y) < 450)) spawnPrey(P.h + rnd(-.5, .5), rnd(220, 280));
  }
  if (zoom || speck || orbs.length || banDue) zoomLive(dt);
  tutUpdate(dt);
}

// ---- tutorial labels
const toScr = (x, y) => [W / 2 + (x - cam.x) * VS, H / 2 + (y - cam.y) * VS];
function onScreen(x, y) { const [sx, sy] = toScr(x, y), m = 40; return sx > m && sx < W - m && sy > (LAND ? 60 : 80) && sy < H - (LAND ? 40 : JR * 2 + 50); }
function tutMark(k) { tutSeen[k] = 1; try { localStorage.setItem('scalar_tut', JSON.stringify(tutSeen)); } catch (e) {} }
function tutShow(k, o, dur) { tutMark(k); tutL = { k, o, t: 0, dur }; }
function tutUpdate(dt) {
  if (tutSeen.EAT && tutSeen.AVOID && tutSeen.COLLECT && ACTS.LABELS.every(k => tutSeen[k]) && !tutL) return;
  if (boss || trans) { tutL = null; return; }
  if (tutL) {
    tutL.t += dt;
    if (tutL.o.dead && tutL.t < tutL.dur - .4) tutL.t = tutL.dur - .4;   // eaten or collected: fade out
    if (tutL.t >= tutL.dur) tutL = null;
  }
  // SPITS, INHALES, STINGS, PACK: the first time each kind hunts you on screen (src/acts.js)
  if (tutSeen.AVOID && (!tutL || tutL.t > 1.2)) {
    for (const e of enemies) if (e.act && e.chase && !e.dead && !tutSeen[ACTS.LABEL[e.act]] && onScreen(e.x, e.y)) { tutShow(ACTS.LABEL[e.act], e, 3.4); return; }
  }
  // AVOID: the first red-ringed hunter that closes in (it may cut in on another label)
  if (!tutSeen.AVOID && (!tutL || tutL.t > 1.2)) {
    let best = null, bd = 1e9;
    for (const e of enemies) { if (!e.chase || e.dead || !onScreen(e.x, e.y)) continue; const d = Math.hypot(e.x - P.x, e.y - P.y) - e.r; if (d < bd) { bd = d; best = e; } }
    if (best) { tutShow('AVOID', best, 3.4); return; }
  }
  if (tutL) return;
  // EAT: the nearest food, a moment after you arrive
  if (!tutSeen.EAT && tierT > .8) {
    let best = null, bd = 1e9;
    for (const f of foods) { if (f.dead || !onScreen(f.x, f.y)) continue; const d = Math.hypot(f.x - P.x, f.y - P.y); if (d > P.r * 2.6 && d < bd) { bd = d; best = f; } }
    if (best) tutShow('EAT', best, 4);
    return;
  }
  // COLLECT: the first recipe piece you need that comes on screen
  if (!tutSeen.COLLECT && tutSeen.EAT) {
    const p = pieces.find(p => !p.dead && isNeeded(p.type) && onScreen(p.x, p.y));
    if (p) tutShow('COLLECT', p, 4.2);
  }
}
// label in screen space on the overlay: white caps on a black chip, a thin leader and an arrowhead to the object
function tutDraw() {
  if (!tutL || state !== 'play') return;
  const L = tutL, o = L.o, a = clamp(Math.min(L.t / .25, (L.dur - L.t) / .4), 0, 1);
  if (a <= 0) return;
  const [sx, sy] = toScr(o.x, o.y), sr = Math.max(9, o.r * VS * (L.k === 'AVOID' || ACTS.LABELS.includes(L.k) ? 1.35 : 1.7));
  ctx.save(); ctx.globalAlpha = a; ctx.globalCompositeOperation = 'source-over';
  ctx.font = `500 11px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '4px';
  const tw = ctx.measureText(L.k).width, bw = tw + 18, bh = 24, gap = sr + 40;
  const top = LAND ? 56 : 74, bottom = H - (LAND ? 30 : JR * 2 + 44);
  // place the chip above, below, right or left of the object: the first spot that fits on screen and keeps clear of you
  const [px, py] = toScr(P.x, P.y), pr = P.r * VS + 14;
  const cx = x => clamp(x, 12 + bw / 2, W - 12 - bw / 2);   // above/below slide sideways to stay on screen; left/right must fit as they are
  const inside = ([x, y, h]) => y - bh / 2 >= top && y + bh / 2 <= bottom && (!h || cx(x) === x);
  const clear = ([x, y]) => Math.abs(px - cx(x)) > bw / 2 + pr || Math.abs(py - y) > bh / 2 + pr;
  const spots = [[sx, sy - gap], [sx, sy + gap], [sx + sr + 30 + bw / 2, sy, 1], [sx - sr - 30 - bw / 2, sy, 1]];
  const pick = spots.find(q => inside(q) && clear(q)) || spots.find(inside) || spots[0];
  const lx = cx(pick[0]), ly = clamp(pick[1], top + bh / 2, bottom - bh / 2);
  const side = Math.abs(ly - sy) < bh;   // chip beside the object: the leader leaves from its near side
  // ring on the object (dashed and turning for AVOID)
  ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1.2;
  if (L.k === 'AVOID') { ctx.setLineDash([5, 4]); ctx.lineDashOffset = -T * 20; }
  ctx.beginPath(); ctx.arc(sx, sy, sr * (1 + .06 * Math.sin(T * 6)), 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  // leader from the label's edge to the ring, arrowhead on the object
  const ex = side ? lx + (lx < sx ? bw / 2 : -bw / 2) : lx, ey = side ? ly : ly + (ly < sy ? bh / 2 : -bh / 2);
  const dx = sx - ex, dy = sy - ey, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
  const tx = sx - ux * (sr + 3), ty = sy - uy * (sr + 3);
  ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(tx, ty); ctx.stroke();
  const head = (hx, hy, vx, vy) => { ctx.beginPath(); ctx.moveTo(hx, hy); ctx.lineTo(hx - vx * 7 - vy * 4, hy - vy * 7 + vx * 4); ctx.lineTo(hx - vx * 7 + vy * 4, hy - vy * 7 - vx * 4); ctx.closePath(); ctx.fillStyle = '#fff'; ctx.fill(); };
  head(tx, ty, ux, uy);
  ctx.fillStyle = 'rgba(0,0,0,.78)'; ctx.fillRect(lx - bw / 2, ly - bh / 2, bw, bh);
  ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.lineWidth = 1; ctx.strokeRect(lx - bw / 2 + .5, ly - bh / 2 + .5, bw - 1, bh - 1);
  ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(L.k, lx + 2, ly + 1);
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
  ctx.restore();
}

// the box around the boss (and its telegraphs) and you, with padding, fitted to the screen below the HUD strip.
// Portrait and landscape each fit their own axes, so a boss above you uses a phone's height.
let bossView = { x: 0, y: 0, vs: 1 };
const APEX_ZOOM = .85;
// (2026-12-11, Bob: "there is a jarring zoom happens when a thing is eating": eating the apex climbs you, levelUp keeps
// your size on screen, and the view then pulled out to the new scale's framing over .5 s, nearly halving you on screen
// in a blink (measured: ln VS changing 18/s at the swap, ~1.5/s after). Now that pull-out takes CAM_CLIMB, and no zoom
// may move faster than CAM_RATE (ln VS a second: x2 in ~1 s) except a snap or the zoom between scales.)
const CAM_CLIMB = 2.2, CAM_RATE = .7;
const CAM_TAU = 1.3, CAM_FAST = .3;   // how long the view takes to follow your size (s) · and to frame the apex
let camAt = 0, camSnap = false;        // (camSnap: jump to the target zoom on the next frame; frame captures)
function bossFrame() {
  const [x0, y0, x1, y1] = BS.bossBox(boss), pad = P.r * 1.7 + 24;
  const minx = Math.min(x0, P.x - pad), miny = Math.min(y0, P.y - pad), maxx = Math.max(x1, P.x + pad), maxy = Math.max(y1, P.y + pad);
  const top = 62 * HS, bot = LAND ? 14 : 24;
  // sideways with the sticks on screen, the frame is the clear middle between them (2026-12-10: the apex used to arrive
  // under DASH, BOOST and the aim stick); what still falls under a stick shows through it (drawControls dims it)
  let sl = 12, sr = 12;
  if (LAND && sticksOn()) { placeBtns(); const mv = LX + JR * 1.2 + 6, am = SET.thumb ? 12 : (SET.swap ? DX : W - DX) + DR + 6; if (SET.swap) { sl = am; sr = mv; } else { sl = mv; sr = am; } }
  // it leans out to fit you both, but never past APEX_ZOOM of the normal zoom, so the apex stays big on screen
  // (2026-12-02, Bob: "make the apex bigger on screen"); the edge arrow covers whatever falls outside
  const followVS = K * clamp((R0 / P.r) ** .62, .26, 1);
  const vs = clamp(Math.min((W - sl - sr) / (maxx - minx), (H - top - bot) / (maxy - miny)), followVS * APEX_ZOOM, followVS * 1.15);
  bossView.vs = vs; bossView.x = (minx + maxx) / 2 + (sr - sl) / 2 / vs; bossView.y = (miny + maxy) / 2 - (top - bot) / 2 / vs;
}
function boostPool() { return Object.keys(BOOSTS).filter(k => BOOSTS[k].from <= tier || loop > 1); }
function spawnFood(x, y, n, sp, spiral = false) {
  for (let i = 0; i < n; i++) {
    const a = spiral ? i * 2.4 : rnd(0, TAU), v = spiral ? 80 + i * 6 : rnd(.3, 1) * sp;
    foods.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: rnd(7, 10), seed: rnd(0, 9), born: 1 });
  }
}
function shatter(e) {
  if (e.dead) return;
  e.dead = true; e.shot = true; score += Math.round(120 * (tier + 1) * loop);
  burst(e.x, e.y, TIERS[tier].col, 30, 320, .7); rings.push({ x: e.x, y: e.y, r: e.r, t: 0, dur: .8, col: TIERS[tier].col }); ripple(e.x, e.y, e.r * 5, 6, .55);
  spawnFood(e.x, e.y, Math.round(8 + e.mass * 1.5), 240);
}
function blast(x, y, rad, dmgFrac, col) {
  if (boss) for (const p of boss.pts) { if (p.hp <= 0 || !wpOpen(p, x, y)) continue; const [px, py] = wpPos(p); if (Math.hypot(px - x, py - y) < rad + wpR()) hitWeak(p, p.max * .45 * dmgFrac * 2, px, py); }
  rings.push({ x, y, r: 10, t: 0, dur: .7, col, blast: rad }); rings.push({ x, y, r: rad * .2, t: 0, dur: 1, col: COL.wht });
  burst(x, y, col, 50, rad * 1.6, .8); shake = Math.max(shake, .8); freeze = .05; Mus.eat(-1); buzz(.25, .5, 90); ripple(x, y, rad * 1.3, 12, .7);
  for (const e of enemies) {
    if (e.dead) continue;
    const d = Math.hypot(e.x - x, e.y - y);
    if (d < rad + e.r * .5) {
      const k = 1 - d / (rad + e.r);
      e.mass -= e.mass * dmgFrac * (.5 + .5 * k) + 1; e.hitT = .2;
      const a = Math.atan2(e.y - y, e.x - x); e.vx += Math.cos(a) * 500 * k; e.vy += Math.sin(a) * 500 * k;
      if (e.mass < 1.6) shatter(e); else e.r = eR(tier, e.mass);
    }
  }
  for (const f of foods) { const d = Math.hypot(f.x - x, f.y - y); if (d < rad && d > 1) { f.vx += (f.x - x) / d * 120; f.vy += (f.y - y) / d * 120; } }
  spawnFood(x, y, 18, rad * .9);
}
function collectBoost(b) {
  const B = BOOSTS[b.type];
  burst(b.x, b.y, B.col, 20, 220, .5); rings.push({ x: b.x, y: b.y, r: 20, t: 0, dur: .7, col: B.col }); Mus.pickup(8);
  if (!introduced.has(b.type)) { introduced.add(b.type); banner = b.type; bannerT = 2; }
  if (inv.length >= 3 + mu('cell')) activate(b.type); else { inv.push(b.type); usePulse = .6; }
}
function activate(type) {
  const B = BOOSTS[type], b = { type, x: P.x, y: P.y };
  burst(P.x, P.y, B.col, 34, 320, .7); rings.push({ x: P.x, y: P.y, r: P.r, t: 0, dur: .9, col: B.col }); Mus.power(); shake = Math.max(shake, .3); ripple(P.x, P.y, P.r * 5, 8, .6);
  if (b.type === 'bloom') surgeT = SURGE_T;
  if (b.type === 'magnet') magnet = 8;
  if (b.type === 'blaster') blasterT = 8;
  if (b.type === 'mines') for (let i = 0; i < 5; i++) { const a = i * TAU / 5 + rnd(-.3, .3); mines.push({ x: P.x, y: P.y, vx: Math.cos(a) * 320 + P.vx * .3, vy: Math.sin(a) * 320 + P.vy * .3, t: 0, arm: .8 }); }
  if (b.type === 'nova') { novaT = .9; P.inv = Math.max(P.inv, 1.4); }
}
const mu = k => muts[k] || 0;
function offerMutations() {
  const keys = Object.keys(MUTS).filter(k => !(k === 'escort' && allyCount() >= 5));
  for (let i = keys.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [keys[i], keys[j]] = [keys[j], keys[i]]; }
  mutChoices = keys.slice(0, 3); state = 'mutate'; inGameMenu = true; focus = 0; js_release();
}
// a short card with what this scale earned, before EVOLVE
const CLEAR_T = 1.6;
function levelClear() { clearT = CLEAR_T; clearCard = { tier, loop, gain: score - levelScore, time: runT - scaleT0, apex: apexStat }; }
function chooseMut(k) { muts[k] = mu(k) + 1; Mus.build(); state = 'play'; inGameMenu = false; evoT = 5; levelUp(); }
const allyCount = () => Math.min(5, (tier >= 1 || loop > 1 ? 1 : 0) + mu('escort'));

// ---- bosses: four archetypes (src/boss.js), one per scale; break every weak point to grow up
const G = {
  get P() { return P; }, get tier() { return tier; }, get loop() { return loop; }, get foods() { return foods; }, get enemies() { return enemies; },
  get bBullets() { return bBullets; }, get boss() { return boss; }, get chunks() { return chunks; }, chunk: c => addChunk(c),
  hitWeak: (p, d) => { const [x, y] = wpPos(p); hitWeak(p, d, x, y); }, get ctx() { return ctx; }, get A() { return A; }, get T() { return T; },
  get shake() { return shake; }, set shake(v) { shake = v; },
  get marks() { return SET.marks; }, get lowGlow() { return lowGlow; }, get assist() { return AX.assistOf(SET.assist); },   // src/access.js
  hit: e => hit(e), burst, ring: r => rings.push(r), eR, nip: e => nip(e), sfx: k => Mus[k] && Mus[k](),
  get dashing() { return !!P && P.dash > 1.4 * (.7 ** mu('reflex')) - .5; },   // the first half second of a dash
  get species() { return species; }, get busy() { return !!trans || !!zoom || bossDead > 0 || clearT > 0 || overT > 0 || feast > 0; },
  spawnFood, hurt: (x, y) => hazardHit(x, y, .1),
  spawnFish(m, x, y, school, form) { spawnEnemy(m, [x, y]); const e = enemies[enemies.length - 1]; e.school = school; e.sp = form; e.h = e.wander = school.dir; e.born = 0; return e; },
  announce(k) { banner = 'e:' + k; bannerT = 2.4; Mus.rise(); },
};
// what the rules of reality (src/rules.js) can touch
const RG = Object.create(G, Object.getOwnPropertyDescriptors({ feed: dm => feed(dm), eatEnemy: e => eatEnemy(e), damage: (e, d, kx, ky, x, y) => damage(e, d, kx, ky, x, y), rOf,
  spawn: (m, at) => { spawnEnemy(m, at); return enemies[enemies.length - 1]; }, get held() { return held; }, get allies() { return allies; }, get kept() { return kept; }, asHero: f => asHero(tier, f), setAllies: a => { allies = a; } }));
// the apex predator arrives; the level carries on around it
// ARRIVAL (2026-12-05, Bob: "when the boss appears they much larger and center of focus"): a shot of its own. The world
// slows, the camera swings over to the apex while its name is up, then settles on framing you both (bossFrame). You
// can't be hurt through it. It comes in bigger too (boss.js ARRIVE_K).
function startFeast() {
  feast = FEAST_T; feastN = 0; flipped = true; slow = Math.max(slow, .9); Mus.flip(); shake = Math.max(shake, .5); buzz(.5, .5, 160);
  banner = 's:FEAST  ·  EVERYTHING IS FOOD'; bannerT = 2.4; ripple(P.x, P.y, P.r * 8, 14, .9); fxKick = Math.max(fxKick, .3);
  rings.push({ x: P.x, y: P.y, r: P.r, t: 0, dur: 1.4, col: COL.wht }); rings.push({ x: P.x, y: P.y, r: P.r * 1.5, t: 0, dur: 1.8, col: TIERS[tier].col, blast: 420 });
  for (const e of enemies) {   // every hunter withers below you
    if (e.dead || e.minion || e.r * 1.12 < P.r) continue;
    e.mass = e.mass0 = P.mass * rnd(.45, .8); e.r = eR(tier, e.mass); e.hunter = false; e.lunge = 0; e.cd = 2;
    burst(e.x, e.y, COL.wht, 10, 200, .45); rings.push({ x: e.x, y: e.y, r: e.r * 1.6, t: 0, dur: .6, col: TIERS[tier].col, blast: -e.r });
  }
  for (let i = 0; i < FEAST_PREY; i++) spawnPrey(i * TAU / FEAST_PREY + rnd(-.3, .3), rnd(300, 560));
}
// DASH BITES (2026-12-05, gameplay critique: the apex was won by shooting, not eating). In the first half second of a
// dash, touching an open weak point tears BITE_K of it off: you bounce back, it counts as a bite (BITES on the style
// line). One bite a dash. Shots still work as before.
const BITE_K = .32;   // (.45 until 2026-12-10, Bob: "we need to increase the difficulty": two bites and a few shots broke a point; now three and a few, or four)
function biteWeak(p, px, py) {
  P.bit = true; sBites++;
  hitWeak(p, p.max * BITE_K / BS.weakK(boss), px, py);   // (the turret's glow still multiplies a shot, not a bite)
  const a = Math.atan2(P.y - py, P.x - px); P.vx = Math.cos(a) * 700; P.vy = Math.sin(a) * 700; P.inv = Math.max(P.inv, .6);
  freeze = Math.max(freeze, .07); shake = Math.max(shake, .6); burst(px, py, COL.wht, 16, 260, .45); Mus.eat(.9); buzz(.4, .5, 110);
  rings.push({ x: px, y: py, r: wpR() * 1.2, t: 0, dur: .5, col: COL.wht, blast: -wpR() * .6 }); feedApex(.25);
}
const ARRIVE_SHOT = 1.9, ARRIVE_LEAN = .75;   // seconds (real time) of the shot · how far over to the apex the camera goes (1: centred on it)
function updateOmen(dt) {
  if (boss || bossDead || gateDone || climbT || P.mass < 1 + (APEX() - 1) * OMEN_AT) { if (omen && omen.pass) omen.pass.t += dt; if (omen && omen.pass && omen.pass.t > omen.pass.dur) omen.pass = null; return; }
  if (!omen) { omen = { n: 0, wait: .6, pass: null, body: [{ gen: apexBody(tier, BS.bossKind(tier)) }] }; }
  const o = omen;
  if (o.pass) {
    const q = o.pass; q.t += dt;
    const u = q.t / q.dur, x = q.x0 + Math.cos(q.dir) * q.len * u, y = q.y0 + Math.sin(q.dir) * q.len * u, d = Math.hypot(x - P.x, y - P.y);
    if (!q.near && d < q.off * 1.15 + q.R) { q.near = true; shake = Math.max(shake, .25 + .1 * Math.min(o.n, 3)); buzz(.3, .4, 120); }
    if (q.t >= q.dur) { o.pass = null; o.wait = rnd(OMEN_GAP[0], OMEN_GAP[1]); }
    return;
  }
  if ((o.wait -= dt) > 0) return;
  const view = Math.hypot(W, H) / 2 / VS, R = P.r * Math.sqrt(BS.ARRIVE_K);   // as big as it will arrive
  const off = Math.max(R + P.r * 3, view * 1.05 * OMEN_NEAR ** o.n), dir = rnd(0, TAU), side = Math.random() < .5 ? 1 : -1;
  const nx = -Math.sin(dir) * side, ny = Math.cos(dir) * side, L = view * 1.5 + R * 2, cx = P.x + nx * off, cy = P.y + ny * off;
  o.pass = { x0: cx - Math.cos(dir) * L, y0: cy - Math.sin(dir) * L, dir, len: L * 2, t: 0, dur: 6.5, R, off, seed: rnd(0, 9) };
  if (!o.n) { banner = 's:SOMETHING IS WATCHING'; bannerT = 2.6; }
  o.n++;
}
function omenAt() { const q = omen && omen.pass; if (!q) return null; const u = q.t / q.dur; return { x: q.x0 + Math.cos(q.dir) * q.len * u, y: q.y0 + Math.sin(q.dir) * q.len * u, R: q.R, a: Math.min(1, u * 5, (1 - u) * 5) }; }
function drawOmen() {
  const w = omenAt(); if (!w) return;
  const q = omen.pass, col = TIERS[tier].col, a = A * w.a;
  const g = ctx.createRadialGradient(w.x, w.y, w.R * .2, w.x, w.y, w.R * 1.4); g.addColorStop(0, rgba(mix(col, [0, 0, 0], .5), .16 * a)); g.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(w.x, w.y, w.R * 1.4, 0, TAU); ctx.fill();
  drawForm(omen.body, w.x, w.y, w.R, T * .35, q.dir, q.seed, a * (.3 + .07 * Math.min(omen.n, 4)), [40, 40, 60], .35);   // dim and cooled: not here yet
}
function spawnBoss() {
  boss = BS.makeBoss(G, LAND);
  banner = 'b:' + tier; bannerT = 2.6; shake = .6; Mus.rise(); Mus.boss(true); ripple(boss.x, boss.y, boss.r * 5, 14, 1);
  if (CLIMB) P.inv = Math.max(P.inv, 1);   // (CLIMB, Bob: "there is a stall when you get a key": the gate's key calls the apex, and its arrival shot slowed the world and swung the camera away for 1.9 s; the omen has already shown it, so it just comes in)
  else { arriveT = ARRIVE_SHOT; slow = Math.max(slow, 1.1); P.inv = Math.max(P.inv, ARRIVE_SHOT + .4); }
}
// SPITTERS (2026-12-05, Bob: "on harder levels the release shooting enemies"): on the peaks (CELL, VORTEX, GALAXY) and
// every generated scale the apex lets out a spitter every SPIT_EVERY seconds, SPIT_MAX alive at once. They are bigger
// than you can grow in the fight (boss.js CAP_K), so they shoot until you shoot them; they fire through the fight,
// where the scale's own spitters hold theirs (acts.js).
// (2026-12-10, Bob: "we need to increase the difficulty": from SWARM on every apex lets them out, one alive at a time
// off the peaks)
const SPIT_EVERY = 7, SPIT_K = 1.7;   // seconds between · their mass × yours when the apex came
const spitPeak = () => !!(CURVE[tier] && CURVE[tier].peak) || !!TIERS[tier].gen;
const SPIT_MAX = () => spitPeak() ? 2 : 1;   // alive at once
const apexSpits = () => spitPeak() || tier >= 6;
let spitSp = null;   // the spitters' species, one a scale (a sphere or cage body: the body that spits)
function releaseSpitter(b) {
  if (!spitSp || spitSp.ti !== tier || spitSp.run !== runSeed) spitSp = Object.assign(makeSpecies(hash(runSeed, 977 + tier), Math.min(tier, TIERS.length - 2), [], ['sphere', 'cage']), { run: runSeed });
  const a = Math.atan2(P.y - b.y, P.x - b.x) + rnd(-1.1, 1.1), x = b.x + Math.cos(a) * b.r * 1.05, y = b.y + Math.sin(a) * b.r * 1.05;
  spawnEnemy(b.a0 * SPIT_K, [x, y]);
  const e = enemies[enemies.length - 1];
  e.sp = spitSp; e.act = 'spit'; e.minion = true; e.cd = 1.4; e.vx = Math.cos(a) * 240; e.vy = Math.sin(a) * 240; e.h = a;
  burst(x, y, spitSp.col, 14, 220, .5); rings.push({ x, y, r: e.r * 1.4, t: 0, dur: .5, col: COL.danger }); ripple(x, y, e.r * 5, 6, .6); b.flinch = Math.max(b.flinch || 0, .3);
}
const wpPos = p => BS.wpPos(boss, p);
const wpR = () => BS.wpR(boss);
const wpOpen = (p, sx, sy) => BS.wpOpen(boss, p, sx, sy);
function hitWeak(p, dmg, x, y) {
  if (p.hp <= 0) return;
  dmg *= BS.weakK(boss);
  p.hp -= dmg; p.hitT = .12; Mus.clank(); burst(x, y, COL.wht, 6, 180, .3); impact(x, y, Math.atan2(y - P.y, x - P.x), 1.4);
  if (p.hp <= 0) { const [px, py] = wpPos(p); burst(px, py, TIERS[tier].col, 30, 340, .7); rings.push({ x: px, y: py, r: wpR(), t: 0, dur: .8, col: COL.wht }); shake = .7; freeze = .05; Mus.crack(); buzz(.5, .6, 120); ripple(px, py, wpR() * 8, 14, .8); fxKick = Math.max(fxKick, .35); score += 400 * loop; BS.shed(G, boss, p); }
  BS.onWeakHit(G, boss, p);
}
// style: what the scale was played like, paid when the apex is eaten. Par is a scale's goal × PAR_K seconds (QUARK 90,
// CELL ~160, VORTEX 225); the balance bot (perfect aim) runs most scales in .6-1.2 of it
const PAR_K = 4.5;
function styleScore() {
  const B = (tier + 1) * loop, st = [], t = runT - scaleT0, par = (CURVE[tier] ? CURVE[tier].goal : 40 + 2 * (tier - NT)) * PAR_K;
  if (!sHits) st.push(['NO HIT', 2000 * B]);
  if (t < par) st.push(['UNDER PAR', Math.round((500 + 1500 * (1 - t / par)) * B)]);
  if (feastN >= 3) st.push([`FEAST  ×${feastN}`, 150 * feastN * B]);
  if (sBites) st.push([`BITES  ×${sBites}`, 300 * sBites * B]);
  for (const [, v] of st) score += v;
  return st;
}
// you outgrew it and ate it: the scale is yours
function eatApex() {
  const b = boss; apexStat = { name: BOSS_NAMES[tier], t: b.t, shed: b.shed, hits: b.hits, style: styleScore() }; boss = null; ripple(b.x, b.y, b.r * 7, 22, 1.1); fxKick = .8; bBullets = []; bossDead = 1.8; slow = 1.1; shake = 1.2; freeze = .1; P.inv = Math.max(P.inv, 2);
  Mus.boss(false); Mus.eat(1); Mus.build(); buzz(.8, .8, 300);
  grow(b.mass * .3); LIN.apex++;
  gulps.push({ form: null, body: b.body, ti: tier, dx: b.x - P.x, dy: b.y - P.y, r: b.r, h: b.h, seed: b.seed, t: 0, dur: .9 });
  for (let i = 0; i < 4; i++) rings.push({ x: P.x, y: P.y, r: P.r * (.6 + i * .3), t: -.6 - i * .12, dur: 1.4, col: i % 2 ? COL.wht : TIERS[tier].col, blast: b.r * 2 });
  burst(b.x, b.y, COL.wht, 20, 200, .4);
  score += 3000 * (tier + 1) * loop;
  if (CLIMB && zoomable()) {}   // the magic pass (2026-12-11, Bob: "the game has lost its magic"): the climb zooms out into the next scale again, as the old game did (bossDead → pullBack → zoomStart; its orbs offer the mutations and this scale's law)
  else if (CLIMB) {   // GALAXY: keep this scale's law and burst up in a beat (the ending, or the old hand-off)
    bossDead = 0; climbT = .9;
    const lk = TIERS[tier].law;
    if (LOOT.includes(lk) && !kept.includes(lk)) { kept.push(lk); if (kept.length > KEEP_MAX) kept.shift(); ruleLaws(RG); Mus.power(); evoT = 5; banner = 's:KEPT  ·  ' + lawOf(lk).name; }
    else banner = 's:' + BOSS_NAMES[tier] + '  EATEN';
    bannerT = 1.2;
  }
}

// ---- chunks (direction A, "shed"): a broken weak point tears a chunk off the apex, and a hit tears one off you.
// Big food: whoever eats it grows (m is mass for you, before GROW). The apex wins back its own as a notch.
function addChunk({ x, y, a, sp, m, own }) {
  chunks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, m, own, r: rOf(m) * .9, h: a, seed: rnd(0, 9), t: 0, form: own === 'you' ? FORMS[tier] : boss ? boss.body : enemyForm(tier) });
  burst(x, y, COL.wht, 10, sp * .5, .4);
}
function updateChunks(dt) {
  const k = Math.exp(-dt * 1.6);
  for (const c of chunks) {
    c.t += dt; c.vx *= k; c.vy *= k; c.x += c.vx * dt; c.y += c.vy * dt; c.h += dt * .6;
    const rr = Math.hypot(c.x, c.y); if (rr > ARENA - c.r) { c.x *= (ARENA - c.r) / rr; c.y *= (ARENA - c.r) / rr; }
    if (c.t < .35) continue;   // out of reach while it tears off
    const d = Math.hypot(c.x - P.x, c.y - P.y);
    if (d < P.r * 2.2 && d > 1) { const s = 300 * dt / d; c.x -= (c.x - P.x) * s; c.y -= (c.y - P.y) * s; }   // a little pull when you're close
    if (d < P.r + c.r * .4) {
      c.dead = true; feedApex(c.m); Mus.eat(.8); shake = Math.max(shake, .35); buzz(.3, .4, 90);
      gulps.push({ form: null, body: c.form, ti: tier, dx: c.x - P.x, dy: c.y - P.y, r: c.r, h: c.h, seed: c.seed, t: 0, dur: .5 });
      rings.push({ x: P.x, y: P.y, r: P.r, t: -.4, dur: .8, col: COL.wht });
      score += Math.round(300 * (tier + 1) * loop);
      continue;
    }
    if (boss && !boss.prey && Math.hypot(c.x - boss.x, c.y - boss.y) < boss.r * .85 + c.r * .3) {   // it wins it back
      c.dead = true; boss.extra += c.own === 'it' ? boss.a0 * BS.CHUNK_K * .8 : c.m * GROW; boss.gulp = .3; boss.regain = 1;
      burst(c.x, c.y, COL.danger, 16, 220, .5); rings.push({ x: boss.x, y: boss.y, r: boss.r, t: 0, dur: .7, col: COL.danger }); Mus.boom();
    }
  }
  chunks = chunks.filter(c => !c.dead);
}
function drawChunks() {
  const LW = R.LW, fc = TIERS[tier].food;
  for (const c of chunks) {
    const a = A * Math.min(1, c.t * 4), pr = c.r * 1.3;
    if (!onScreen(c.x, c.y) && Math.hypot(c.x - cam.x, c.y - cam.y) * VS > Math.max(W, H)) continue;
    const g = ctx.createRadialGradient(c.x, c.y, c.r * .3, c.x, c.y, c.r * 2); g.addColorStop(0, rgba(fc, .22 * a)); g.addColorStop(1, rgba(fc, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(c.x, c.y, c.r * 2, 0, TAU); ctx.fill();
    if (c.own === 'you') asHero(tier, () => drawForm(c.form, c.x, c.y, c.r, T * .6, c.h, c.seed, a)); else drawForm(c.form, c.x, c.y, c.r, T * .6, c.h, c.seed, a);
    ctx.setLineDash([5 * LW, 5 * LW]); ctx.lineDashOffset = -T * 30 * LW; ctx.strokeStyle = rgba(COL.wht, .85 * a); ctx.lineWidth = 2 * LW;
    ctx.beginPath(); ctx.arc(c.x, c.y, pr, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  }
}

// ---- hazards: each scale has its own terrain
function makeHazards() {
  hazards = [];
  const cfg = HZ[tier], n = (CURVE[tier].hz ?? cfg.n) + Math.min(3, loop - 1);
  for (let i = 0; i < n; i++) {
    const a = rnd(0, TAU), d = rnd(380, ARENA - 160), x = Math.cos(a) * d, y = Math.sin(a) * d;
    if (cfg.kind === 'zap' || cfg.kind === 'wall') { const ang = rnd(0, PI), L = rnd(240, 420); hazards.push({ kind: cfg.kind, x1: x - Math.cos(ang) * L / 2, y1: y - Math.sin(ang) * L / 2, x2: x + Math.cos(ang) * L / 2, y2: y + Math.sin(ang) * L / 2, col: cfg.col, ph: rnd(0, 9) }); }
    else if (cfg.kind === 'rock') hazards.push({ kind: 'rock', x, y, vx: rnd(-60, 60), vy: rnd(-60, 60), r: rnd(24, 42), hp: 3, col: cfg.col, spin: rnd(0, 9) });
    else hazards.push({ kind: cfg.kind, x, y, vx: cfg.move ? rnd(-30, 30) : 0, vy: cfg.move ? rnd(-30, 30) : 0, r: cfg.kind === 'pull' ? rnd(230, 300) : rnd(130, 210), col: cfg.col, pulse: !!cfg.pulse, core: !!cfg.core, ph: rnd(0, 9) });
  }
}
const zoneOn = z => !z.pulse || ((T + z.ph) % 5) < 3;
function segDist(px, py, h) { const dx = h.x2 - h.x1, dy = h.y2 - h.y1, L2 = dx * dx + dy * dy, t = clamp(((px - h.x1) * dx + (py - h.y1) * dy) / L2, 0, 1); const qx = h.x1 + dx * t, qy = h.y1 + dy * t; return [Math.hypot(px - qx, py - qy), qx, qy]; }
function hazardHit(fx, fy, frac) {
  if (P.inv > 0) return;
  P.inv = AS().inv; shake = .7; hurt = .7; Mus.hit(); buzz(.6, .4, 160);
  const a = Math.atan2(P.y - fy, P.x - fx); P.vx += Math.cos(a) * 420; P.vy += Math.sin(a) * 420;
  burst(P.x, P.y, COL.danger, 16, 240, .5);
  if (P.mass > 1.2) shrink(Math.max(.3, P.mass * frac * (.7 ** mu('skin'))) * AS().loss);
}
function updateHazards(dt) {
  for (const h of hazards) {
    if (h.kind === 'zap' || h.kind === 'wall') {
      const [d, qx, qy] = segDist(P.x, P.y, h);
      if (h.kind === 'wall' && d < P.r * .85) { const nx = (P.x - qx) / (d || 1), ny = (P.y - qy) / (d || 1), push = P.r * .85 - d; P.x += nx * push; P.y += ny * push; const vn = P.vx * nx + P.vy * ny; if (vn < 0) { P.vx -= vn * nx * 1.5; P.vy -= vn * ny * 1.5; } }
      if (h.kind === 'zap' && d < P.r * .55 + 8) hazardHit(qx, qy, .1);
      continue;
    }
    if (h.vx || h.vy) { h.x += h.vx * dt; h.y += h.vy * dt; const r = Math.hypot(h.x, h.y); if (r > ARENA - (h.r || 40)) { h.vx *= -1; h.vy *= -1; h.x *= (ARENA - (h.r || 40)) / r; h.y *= (ARENA - (h.r || 40)) / r; } }
    const d = Math.hypot(P.x - h.x, P.y - h.y);
    if (h.kind === 'rock') { h.spin += dt; if (d < h.r + P.r * .6) hazardHit(h.x, h.y, .12); continue; }
    if (h.kind === 'drain' && zoneOn(h) && d < h.r) { if (P.mass > 1.3) shrink(.35 * dt * Math.sqrt(P.mass) * (.7 ** mu('skin')) * AS().loss); if (Math.random() < .3) burst(P.x, P.y, h.col, 1, 90, .4); }
    if (h.kind === 'pull' && d < h.r && d > 1) { const g = (h.core ? 420 : 300) * (1 - d / h.r) ** 1.4; P.vx += (h.x - P.x) / d * g * dt; P.vy += (h.y - P.y) / d * g * dt; if (h.core && d < h.r * .16) hazardHit(h.x, h.y, .15); }
  }
}

// ---- allies: small copies of you that trail, eat and shoot
function makeAllies() { allies = Array.from({ length: allyCount() }, (_, i) => ({ x: P.x - 40 - i * 20, y: P.y, vx: 0, vy: 0, cd: rnd(.2, 1), h: 0 })); }
function updateAllies(dt) {
  const n = allies.length;
  allies.forEach((al, i) => {
    const ang = P.h + PI + (i - (n - 1) / 2) * .55, dist = P.r * 1.9 + 14 * Math.abs(i - (n - 1) / 2);
    const tx = P.x + Math.cos(ang) * dist, ty = P.y + Math.sin(ang) * dist, k = 1 - Math.exp(-dt * 5);
    al.vx += ((tx - al.x) * 6 - al.vx) * k; al.vy += ((ty - al.y) * 6 - al.vy) * k; al.x += al.vx * dt; al.y += al.vy * dt;
    if (Math.hypot(al.vx, al.vy) > 20) al.h = Math.atan2(al.vy, al.vx);
    const ar = P.r * .38;
    for (const f of foods) if (!f.dead && Math.abs(f.x - al.x) < ar + f.r && Math.hypot(f.x - al.x, f.y - al.y) < ar + f.r) { f.dead = true; feed(.05 * (1 + .2 * mu('forage'))); score += 5 * loop; burst(f.x, f.y, TIERS[tier].food, 3, 80, .3); }
    al.cd -= dt;
    if (al.cd <= 0) {
      let tx2 = null, ty2 = null, bd = 520 * (P.r / R0) ** .5;
      if (boss) for (const p of boss.pts) { if (p.hp <= 0 || !wpOpen(p, al.x, al.y)) continue; const [px, py] = wpPos(p), d = Math.hypot(px - al.x, py - al.y); if (d < bd * 1.4) { bd = d; tx2 = px; ty2 = py; } }
      if (tx2 === null) for (const e of enemies) { if (e.dead) continue; const d = Math.hypot(e.x - al.x, e.y - al.y) - e.r; if (d < bd) { bd = d; tx2 = e.x; ty2 = e.y; } }
      if (tx2 !== null) {
        const a = Math.atan2(ty2 - al.y, tx2 - al.x), sp = 820 * (P.r / R0) ** .35;
        shots.push({ ally: true, style: 'dot', x: al.x, y: al.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: .75, max: .75, dmg: .18 * (1 + .06 * P.mass) * (1 + .2 * mu('dense')), col: mix(TIERS[tier].col, [255, 255, 255], .4), homing: 0, pierce: false, drag: 1, hit: new Set(), big: false, sz: (P.r / R0) ** .4 * .8, spin: 0 });
        al.cd = .95;
      } else al.cd = .3;
    }
  });
  foods = foods.filter(f => !f.dead);
}
function updateBoss(dt) {
  BS.updateBoss(G, boss, dt);
  if (!boss) return;   // a hit can reset the level
  if (apexSpits() && !boss.prey && boss.born >= 1) {
    boss.spitT = (boss.spitT ?? 3) - dt;
    if (boss.spitT <= 0) { boss.spitT = SPIT_EVERY; if (enemies.filter(e => e.minion && !e.dead).length < SPIT_MAX()) releaseSpitter(boss); }
  }
  // (membrane and stone walls don't touch the apex: 2026-12-10, Bob: "make sure the boss is not effect by walls". They
  // used to block it as they block you, and a chaser lunging into one slammed, stunned, with a weak point cracked, so
  // CELL's apex kept knocking itself out on the membranes. Only the arena's edge still stops it: boss.js slam)
  for (const q of bBullets) {
    q.x += q.vx * dt; q.y += q.vy * dt; q.life -= dt;
    if (Math.hypot(q.x - P.x, q.y - P.y) < P.r * .75 + q.r && P.inv <= 0) { q.life = 0; hit(q); if (!boss) return; }
  }
  bBullets = bBullets.filter(q => q.life > 0);
  const b = boss, d = Math.hypot(P.x - b.x, P.y - b.y);
  if (b.prey && !wasPrey) { banner = 's:BIGGER NOW  ·  EAT IT'; bannerT = 2.4; Mus.flip(); slow = Math.max(slow, .5); rings.push({ x: P.x, y: P.y, r: P.r, t: 0, dur: 1.2, col: COL.wht }); }
  wasPrey = b.prey;
  if (b.prey) { if (d < P.r * .9 + b.r * .3) eatApex(); return; }
  if (G.dashing && !P.bit) for (const p of b.pts) {   // a dash into an open weak point bites it
    if (p.hp <= 0 || !wpOpen(p, P.x, P.y)) continue; const [px, py] = wpPos(p);
    if (Math.hypot(px - P.x, py - P.y) < P.r + wpR() * 1.3) { biteWeak(p, px, py); break; }
  }
  if (d < b.r * (b.kind === 'chaser' && b.ph === 'lunge' ? .7 : .8) + P.r * .5 && P.inv <= 0) { hit(b); return; }
  // it hunts too: smaller things it touches are eaten (and it grows a little)
  for (const e of enemies) if (!e.dead && !e.brood && e.r < b.r * .8 && Math.hypot(e.x - b.x, e.y - b.y) < b.r * .8) {
    e.dead = true; { const add = Math.max(0, Math.min(e.mass * .35, b.a0 * BS.FED_K - b.fedM)); b.fedM += add; b.extra += add; } b.gulp = .25;
    burst(e.x, e.y, COL.danger, 14, 200, .5); rings.push({ x: e.x, y: e.y, r: e.r, t: 0, dur: .7, col: COL.danger });
  }
}
function levelUp() {
  score += 1000 * loop;
  saveBest(); scaleT0 = runT;
  const s = rOf(START_M) / P.r, oldTier = tier, oldVS = VS, oldR = P.r, ox = P.x, oy = P.y;
  ghosts = [];
  for (const e of enemies) ghosts.push({ k: 'e', ti: oldTier, x: (e.x - ox) * s, y: (e.y - oy) * s, r: e.r * s, h: e.h, seed: e.seed, sp: e.sp });
  for (const p of pieces) ghosts.push({ k: 'p', type: p.type, x: (p.x - ox) * s, y: (p.y - oy) * s, r: p.r * s, seed: p.seed });
  for (const f of foods) ghosts.push({ k: 'f', ti: oldTier, x: (f.x - ox) * s, y: (f.y - oy) * s, r: f.r * s, seed: f.seed });
  ghostT = 1.6; morph = { from: oldTier, t: 1, h: P.h };
  const wrap = tier === NT - 1;   // GALAXY is the last hand-made scale: past it the run goes BEYOND, into generated scales (loop 2 on)
  if (wrap) loop++;
  tier++;
  levelScore = score; saveRun(); if (tier > unlocked && tier < NT && !noSave) { unlocked = tier; try { localStorage.setItem('scalar_unlock', String(unlocked)); } catch (e) {} }
  setupTier(true);
  P.h = morph.h;
  VS = Math.min(oldVS * oldR / P.r, K * 2.2); cam.x = cam.y = 0;
  rings.push({ x: 0, y: 0, r: R0, t: 0, dur: 1.6, col: TIERS[tier].col });
  banner = 'w:' + tier; bannerT = 2.4;
  if (wrap) { Mus.warp(); rings.push({ x: 0, y: 0, r: R0 * 2, t: 0, dur: 2.2, col: COL.wht }); } else Mus.rise();
}
// CLIMB: up into the next scale without a stop (GALAXY's first time is still the ending)
function climbUp() {
  climbT = 0;
  if (finaleDue()) { boss = null; bBullets = []; startFinale(); return; }
  const out = boss && !boss.prey;   // you outgrew the gate instead of eating it
  levelUp(); P.inv = Math.max(P.inv, 1.4);
  ripple(0, 0, P.r * 10, 16, 1); fxKick = Math.max(fxKick, .3); shake = Math.max(shake, .4); buzz(.4, .6, 180);
  for (let i = 0; i < 3; i++) rings.push({ x: 0, y: 0, r: P.r * (1 + i * .5), t: -i * .1, dur: 1.2, col: i % 2 ? COL.wht : TIERS[tier].col, blast: 300 + i * 120 });
  if (out) bannerT = Math.max(bannerT, 2.4);
}
// CLIMB: a death (same day, Bob: "have the death not send you so far back"; it dropped you a whole scale, landing
// DROP_TO of the way up its bar). Now you stay on the scale, lose a life (not on the EASY scale) and come back at your
// last checkpoint: the gate if the apex is out, else the last lock you forged (or the start), keys kept.
function climbDie() {
  if (!practice && !EASY() && lives <= 1) { loseLife(); return; }   // the last life: the run card
  if (!practice && !EASY()) { lives--; lifeFlash = 1.4; }
  const to = boss ? APEX() : Math.max(START_M, forged ? lockAt(forged) : START_M);
  burst(P.x, P.y, COL.wht, 40, 420, 1); burst(P.x, P.y, TIERS[tier].col, 40, 320, .9);
  grow(to - P.mass); P.inv = 2.5; shake = 1; freeze = .1; buzz(1, .8, 320);
  rings.push({ x: P.x, y: P.y, r: P.r, t: 0, dur: 1.2, col: COL.wht }); ripple(P.x, P.y, P.r * 8, 14, 1);
  banner = EASY() ? 's:AGAIN' : 'l:' + lives; bannerT = 2; saveRun();
}
// (unused since climbDie) CLIMB: a fall back down a scale (at QUARK, a life)
function climbDown() {
  if (tier === 0) { loseLife(); return; }
  const oldTier = tier, oldVS = VS, oldR = P.r, ox = P.x, oy = P.y, old = enemies.slice(), oldF = foods.slice();
  tier--; setupTier(true); gateDone = true; forged = lockSeen = LOCKS();   // no second gate (or keys) on a scale you fell into
  grow(GOAL() * DROP_TO - P.mass); P.h = rnd(0, TAU);
  const s = P.r / oldR;
  ghosts = [];
  for (const e of old) ghosts.push({ k: 'e', ti: oldTier, x: (e.x - ox) * s, y: (e.y - oy) * s, r: e.r * s, h: e.h, seed: e.seed, sp: e.sp });
  for (const f of oldF) ghosts.push({ k: 'f', ti: oldTier, x: (f.x - ox) * s, y: (f.y - oy) * s, r: f.r * s, seed: f.seed });
  ghostT = 1.2; morph = { from: oldTier, t: 1, h: P.h };
  VS = Math.max(oldVS * oldR / P.r, K * .35); cam.x = cam.y = 0;
  P.inv = 2.6; hurt = 1; shake = 1.2; freeze = .1; slow = Math.max(slow, .8); Mus.hit(); buzz(1, .8, 320);
  ripple(0, 0, P.r * 8, 16, 1); fxKick = Math.max(fxKick, .5);
  rings.push({ x: 0, y: 0, r: P.r * 3, t: 0, dur: 1, col: COL.wht });
  banner = 's:FELL BACK  ·  ' + TIERS[tier].name; bannerT = 2.4;
  levelScore = score; saveRun();
}
// one weapon per level. style: how it looks; homing/pierce/beam: how it behaves
// food is ammo: shots spend a sliver of mass; Blaster makes them free, faster and harder
function fire(a, strong) {
  const sg = surgeT > 0, Wp = WEAPONS[tier], sc = (P.r / R0), dmgK = (1 + .06 * P.mass) * (strong ? 1.6 : 1) * (1 + .2 * mu('dense')) * (sg ? 1.8 : 1);
  if (!strong && !sg && P.mass > 1.3) shrink(.008 * Wp.rate * 4);
  fireCD = Wp.rate * (strong ? .45 : 1) / (1 + .2 * mu('trig')) / (sg ? 1.6 : 1);
  Mus.weapon(Wp.snd ?? tier, strong);   // a generated weapon sounds like the hand-made one it was made from
  P.vx -= Math.cos(a) * 8; P.vy -= Math.sin(a) * 8; ruleFire(RG, a, strong);   // (SOLAR WIND)
  fx.push({ k: 'muzzle', x: P.x + Math.cos(a) * P.r * .95, y: P.y + Math.sin(a) * P.r * .95, a, col: Wp.cols[0], t: 0, dur: Wp.beam ? .16 : .1, s: sc ** .4 * (strong ? 1.35 : 1) });
  if (Wp.beam) {
    const L = Wp.beam * sc ** .5, ex = P.x + Math.cos(a) * L, ey = P.y + Math.sin(a) * L;
    for (const e of enemies) {
      if (e.dead) continue;
      const t = clamp(((e.x - P.x) * Math.cos(a) + (e.y - P.y) * Math.sin(a)) / L, 0, 1);
      const qx = P.x + Math.cos(a) * L * t, qy = P.y + Math.sin(a) * L * t;
      if (Math.hypot(e.x - qx, e.y - qy) < e.r * .9) damage(e, Wp.dmg * dmgK, Math.cos(a) * 300, Math.sin(a) * 300, qx, qy);
    }
    if (boss) {   // a beam stops at the first open weak point in front of the boss's body
      const ca = Math.cos(a), sa = Math.sin(a), bt = (boss.x - P.x) * ca + (boss.y - P.y) * sa, bp = Math.abs((boss.x - P.x) * sa - (boss.y - P.y) * ca), br = boss.r * .78;
      const bodyT = bp < br ? bt - Math.sqrt(br * br - bp * bp) : 1e9;
      let hp_ = null, ht = 1e9;
      for (const p of boss.pts) {
        if (p.hp <= 0 || !wpOpen(p, P.x, P.y)) continue; const [px, py] = wpPos(p), t = (px - P.x) * ca + (py - P.y) * sa;
        if (t < 0 || t > L + wpR() || t > bodyT + wpR() || Math.abs((px - P.x) * sa - (py - P.y) * ca) > wpR() * 1.3) continue;
        if (t < ht) { ht = t; hp_ = p; }
      }
      if (hp_) { const [px, py] = wpPos(hp_); hitWeak(hp_, Wp.dmg * dmgK, px, py); }
      else if (bodyT < L && !BS.choke(G, boss, Wp.dmg * dmgK) && BS.lastPoint(boss) && !boss.prey) G.hitWeak(BS.lastPoint(boss), Wp.dmg * dmgK * BS.LAST_K);
    }
    shots.push({ style: 'beam', x: P.x, y: P.y, ex, ey, life: .14, max: .14, col: Wp.cols[0], big: strong || sg, zig: !!Wp.zig, seed: rnd(0, 99), surge: sg, sz: sc ** .4 });
    return;
  }
  for (let i = 0; i < Wp.n; i++) {
    let aa = a, ox = 0, oy = 0;
    if (Wp.spiral) aa = a + (i - (Wp.n - 1) / 2) * .22 + Math.sin(T * 9) * .15;
    else if (Wp.weave) {}   // ELECTRON PAIR: both on the aim line; they twist (b.wv)
    else if (Wp.twin) { const side = i ? 1 : -1; ox = -Math.sin(a) * Wp.twin * side; oy = Math.cos(a) * Wp.twin * side; }
    else if (Wp.n > 1) aa = a + (i - (Wp.n - 1) / 2) * (Wp.spread / Math.max(1, Wp.n - 1)) * 2 + rnd(-.03, .03);
    else aa = a + rnd(-(Wp.spread || 0), Wp.spread || 0);
    const sp = Wp.sp * sc ** .35 * (strong ? 1.15 : 1);
    shots.push({ style: Wp.style, x: P.x + Math.cos(aa) * P.r + ox, y: P.y + Math.sin(aa) * P.r + oy, vx: Math.cos(aa) * sp + P.vx * .35, vy: Math.sin(aa) * sp + P.vy * .35,
      life: Wp.life, max: Wp.life, dmg: Wp.dmg * dmgK, col: Wp.cols[i % Wp.cols.length], homing: Wp.homing || 0, pierce: !!Wp.pierce, drag: Wp.drag || 1, hit: new Set(), big: strong || sg, sz: sc ** .4, spin: rnd(0, 9), surge: sg });
    if (Wp.weave) { const b = shots[shots.length - 1]; b.wv = { bx: b.x, by: b.y, t: 0, A: Wp.weave * sc ** .4, ph: i * PI }; }
  }
  for (let j = 0; j < mu('split') + (sg ? 2 : 0); j++) {   // split shot (and SURGE): extra side projectiles   // split shot: extra side projectiles
    const side = (j % 2 ? 1 : -1) * (.2 + .1 * (j >> 1)), aa = a + side, sp = Wp.sp * sc ** .35;
    shots.push({ style: Wp.style, x: P.x + Math.cos(aa) * P.r, y: P.y + Math.sin(aa) * P.r, vx: Math.cos(aa) * sp + P.vx * .35, vy: Math.sin(aa) * sp + P.vy * .35,
      life: Wp.life, max: Wp.life, dmg: Wp.dmg * dmgK * .7, col: Wp.cols[0], homing: Wp.homing || 0, pierce: !!Wp.pierce, drag: Wp.drag || 1, hit: new Set(), big: strong, sz: sc ** .4 * .85, spin: rnd(0, 9), surge: sg });
  }
}
function impact(x, y, a, big = 1) {
  if (fx.length > 60) return;
  fx.push({ k: 'hit', x, y, a, col: WEAPONS[tier].cols[0], t: 0, dur: .26, s: (P.r / R0) ** .4 * big, seed: Math.random() * 99 });
}
function damage(e, dmg, kx, ky, hx, hy, ally) {
  if (ruleShot(RG, e, kx, ky)) return;   // FISSION: the first hit splits a hunter in two
  e.hitT = .12; e.mass -= dmg; e.vx += kx * .25; e.vy += ky * .25;
  burst(hx, hy, COL.wht, 5, 150, .25); Mus.zap(ally); impact(hx, hy, Math.atan2(ky, kx));
  if (e.mass < 1.6) shatter(e); else e.r = eR(tier, e.mass);
}
function hit(e) {
  sHits++; P.inv = HARD.safe * AS().inv; shake = 1; hurt = 1; freeze = .08; Mus.hit(); buzz(.9, .5, 240); ripple(P.x, P.y, P.r * 5, 10, .55);
  const a = Math.atan2(P.y - e.y, P.x - e.x);
  P.vx += Math.cos(a) * 560; P.vy += Math.sin(a) * 560;
  burst(P.x, P.y, COL.danger, 26, 300, .6);
  for (const h of held) pieces.push({ type: h.type, x: P.x + Math.cos(h.a) * 50, y: P.y + Math.sin(h.a) * 50, vx: Math.cos(h.a) * 180, vy: Math.sin(h.a) * 180, r: 20, seed: rnd(0, 9), born: 1 });
  held = []; combo = 0;
  if (TIERS[tier].ordered) recipe = TIERS[tier].recipe(loop);
  if (CLIMB) {   // the climb: a hit only shrinks you (a fall happens in update, below DROP_AT)
    const m0 = P.mass; shrink(Math.max(.6, P.mass * HARD.hitK * (.7 ** mu('skin'))) * AS().loss);
    if (boss) { boss.hits++; if (m0 - P.mass > .05) addChunk({ x: P.x, y: P.y, a: a + rnd(-.5, .5), sp: 460 * (P.r / R0) ** .35, m: (m0 - P.mass) * .7 / GROW, own: 'you' }); }
    else for (let i = 0; i < HARD.spill; i++) { const b = rnd(0, TAU); foods.push({ x: P.x + Math.cos(b) * 40, y: P.y + Math.sin(b) * 40, vx: Math.cos(b) * 220, vy: Math.sin(b) * 220, r: 7, seed: rnd(0, 9), born: 1 }); }
  }
  else if (boss && P.mass <= boss.floor + .05) { if (HARD.floorLife && !SET.assist) loseLife(); else rings.push({ x: P.x, y: P.y, r: P.r * 1.2, t: 0, dur: .6, col: COL.wht }); }   // at the apex's floor: since 2026-12-03 a hit there costs a life (it used to cost nothing; still nothing with ASSIST on)
  else if (P.mass <= HARD.lifeAt) loseLife();
  else if (boss) {   // apex fight: a chunk of you tears off; get it back before it does
    const m0 = P.mass; shrink(Math.max(.6, P.mass * HARD.hitK * (.7 ** mu('skin'))) * AS().loss); boss.hits++;
    if (m0 - P.mass > .05) addChunk({ x: P.x, y: P.y, a: a + rnd(-.5, .5), sp: 460 * (P.r / R0) ** .35, m: (m0 - P.mass) * .7 / GROW, own: 'you' });
  } else {
    shrink(Math.max(.6, P.mass * HARD.hitK * (.7 ** mu('skin'))) * AS().loss);
    for (let i = 0; i < HARD.spill; i++) { const b = rnd(0, TAU); foods.push({ x: P.x + Math.cos(b) * 40, y: P.y + Math.sin(b) * 40, vx: Math.cos(b) * 220, vy: Math.sin(b) * 220, r: 7, seed: rnd(0, 9), born: 1 }); }
  }
}
// a nip (a spore, a sting: src/acts.js): about half a bite, a smaller knock, and you keep what you carry; at the
// bottom of a scale (or at the apex's floor) it is a full hit
function nip(e) {
  if (!CLIMB && (P.mass <= HARD.lifeAt || (boss && P.mass <= boss.floor + .05))) { hit(e); return; }
  P.inv = .8 * AS().inv; shake = .5; hurt = .6; freeze = .04; Mus.hit(); buzz(.5, .3, 140);
  const a = Math.atan2(P.y - e.y, P.x - e.x); P.vx += Math.cos(a) * 300; P.vy += Math.sin(a) * 300;
  burst(P.x, P.y, COL.danger, 14, 240, .45); combo = 0;
  shrink(Math.max(.3, P.mass * HARD.hitK * .45 * (.7 ** mu('skin'))) * AS().loss);
}
// eaten at minimum size: a life is gone and the scale starts over (with the score it started with)
function loseLife() {
  if (practice) { score = Math.max(0, score - 300 * loop); setupTier(true); P.inv = 2.5; return; }
  lives = Math.max(0, lives - 1); lifeFlash = 1.4;
  if (lives <= 0) {
    overT = 1.3; slow = 1.3; P.inv = 99; shake = 1.4; freeze = .14; held = [];
    burst(P.x, P.y, TIERS[tier].col, 70, 520, 1.2); burst(P.x, P.y, COL.wht, 30, 380, .9);
    for (let i = 0; i < 3; i++) rings.push({ x: P.x, y: P.y, r: P.r * (.6 + i * .4), t: -i * .14, dur: 1.4, col: i % 2 ? TIERS[tier].col : COL.wht, blast: 260 + i * 80 });
    buzz(1, 1, 400);
    return;
  }
  score = levelScore;
  setupTier(true); P.inv = 2.5; banner = 'l:' + lives; bannerT = 2.4;
  rings.push({ x: 0, y: 0, r: R0, t: 0, dur: 1.2, col: COL.wht });
  saveRun();
}
function gameOver() {
  overT = 0;
  saveBest();
  const newBest = !practice && score > 0 && score > runBest0;   // level-ups already saved best, so compare with the best this run started from
  if (daily) clearDailyRun(); else if (!sprint) try { localStorage.removeItem('scalar_run'); } catch (e) {}   // the run is spent: no Continue from the title
  // CONTINUE on the card (not on a daily): the same run from the scale you fell on, 3 fresh lives, score back to 0 (so BEST stays honest)
  const resume = daily || sprint ? null : { tier, loop, inv: inv.slice(), muts: Object.assign({}, muts), time: Math.round(runT), seed: runSeed, assist: runAssist, lin: packLineage(LIN), laws: kept.slice(), practice, playtest: noSave };
  runCard = { sprint, clear: sprintClear, score, time: runT, tier, loop, best: sprint ? sprintBest(sprint.key) : best, newBest, t0: T, wall: performance.now(), assist: runAssist, lin: LIN, name: lineageName(runSeed, LIN.traits), resume };
  if (daily) dailyCard(runCard);
  state = 'over'; inGameMenu = false; focus = 0; js_release();
}
// a daily run's card: today's best, the share image (drawn now, so SHARE can hand it over inside the tap) and text
function dailyCard(rc) {
  const st = dailyStats(daily);
  rc.daily = daily; rc.best = st.best; rc.streak = st.streak; shareMsg = null; shareWant = false;
  rc.text = shareText(daily, rc, st.streak);
  try { const cv = drawShareCard(daily, rc, st.streak); rc.cv = cv; cv.toBlob(b => { if (b) rc.file = new File([b], `scalar-daily-${daily.key}.png`, { type: 'image/png' }); }, 'image/png'); } catch (e) {}
}
// SHARE: iOS only lets a share sheet open from a pointerup / touchend / key press, while menu taps fire on
// pointerdown, so the button asks (shareWant) and the next release does it. No share sheet: save the PNG and copy the text.
function flushShare() {
  if (!shareWant) return; shareWant = false;
  const rc = runCard; if (!rc || !rc.daily) return;
  const f = rc.file, text = rc.text, done = m => { shareMsg = { m, t: T }; };
  try {
    if (f && navigator.canShare && navigator.canShare({ files: [f] })) { navigator.share({ files: [f], text }).then(() => done('SHARED'), () => {}); return; }
    if (navigator.share) { navigator.share({ text }).then(() => done('SHARED'), () => {}); return; }
  } catch (e) {}
  try { if (rc.cv) { const a = document.createElement('a'); a.href = rc.cv.toDataURL('image/png'); a.download = `scalar-daily-${rc.daily.key}.png`; document.body.appendChild(a); a.click(); a.remove(); } } catch (e) {}
  try { navigator.clipboard.writeText(text).then(() => done('CARD SAVED  ·  TEXT COPIED'), () => done('CARD SAVED')); } catch (e) { done('CARD SAVED'); }
}
addEventListener('pointerup', flushShare); addEventListener('touchend', flushShare);
function eatEnemy(e) {
  e.dead = true; e.eatenByPlayer = true; freeze = .06; shake = .5; slow = Math.max(slow, .15);
  const mlt = bumpCombo(); feed(CLIMB ? Math.min(e.mass * .45, GOAL() * BITE_CAP) : e.mass * .45);
  LIN.ate++;
  if (e.sp) { catchSpecies(e.sp, e); wearTrait(e.sp); }
  if (e.brood && boss && !boss.prey) {   // spawner twist: its brood are its chunks; the vent it came from takes the hit
    const v = boss.pts[e.vent], q = v && v.hp > 0 ? v : boss.pts.find(p => p.hp > 0);
    if (q) { const [x, y] = wpPos(q); hitWeak(q, q.max * BS.BROOD_K, x, y); rings.push({ x, y, r: wpR(), t: 0, dur: .6, col: COL.wht }); }
  }
  score += Math.round(250 * (tier + 1) * loop * mlt * (feast > 0 ? 2 : 1)); if (feast > 0) feastN++;
  burst(e.x, e.y, COL.wht, 8, 140, .35);   // a small flash where the bite lands; the big burst comes when it is swallowed
  gulps.push({ form: e.sp || null, ti: tier, dx: e.x - P.x, dy: e.y - P.y, r: e.r, h: e.h, seed: e.seed, t: 0, dur: clamp(.42 + e.r / P.r * .2, .45, .66) });
  Mus.eat(clamp(e.r / P.r, 0, 1));
  const prog = P.mass / APEX();
  if (!e.school && !e.brood) refill(biggerNow() < HUNT_MIN() ? hunterK() : prog < .75 && Math.random() < .6 ? rnd(1.3, 1.8) : rnd(.45, .8));   // (a hunter while the field is short of them: HUNT_MIN)
}

// eating a generated species catches it into the book (once); all of a scale's species in one loop is a set
function catchSpecies(g, e) {
  const { fresh } = record(book, g, loop, true);
  if (!fresh) return;
  const bonus = 1500 * (tier + 1) * loop * (g.rare ? 3 : 1); score += bonus;
  spCard = { name: g.name, col: g.col, t: 2.8, dur: 2.8, caught: true, rare: g.rare, bonus };
  const c = g.rare ? [255, 222, 140] : COL.wht;
  rings.push({ x: P.x, y: P.y, r: P.r * 1.1, t: -.35, dur: 1.1, col: c }); rings.push({ x: P.x, y: P.y, r: P.r * .6, t: -.5, dur: 1, col: g.col });   // after the swallow
  if (g.rare) burst(P.x, P.y, c, 30, 260, .9);
  Mus.catch(g.rare); buzz(.4, .3, 120);
  if (species.length >= SPECIES_PER_SCALE && species.every(s => isCaught(book, s))) setComplete();   // a set needs all three (loop 2 on)
}
// lineage: the first time this run you eat a species, you grow its limb (drawTraits in species.js)
function wearTrait(g) {
  const tr = gainTrait(LIN, g, T + .45);   // it pops out once the gulp has swallowed
  if (!tr) return;
  rings.push({ x: P.x, y: P.y, r: P.r * .9, t: -.45, dur: .9, col: tr.rare ? [255, 222, 140] : tr.col, blast: P.r * 1.4 });
}
function setComplete() {
  let prize;
  if (!practice && lives < (sprint ? 1 : LIVES)) { lives++; lifeFlash = 1; prize = '+1 LIFE'; saveRun(); }
  else { const pool = boostPool(), k = pool[Math.random() * pool.length | 0]; if (inv.length < 3 + mu('cell')) inv.push(k); else activate(k); usePulse = .6; prize = BOOSTS[k].name || k.toUpperCase(); }
  banner = 's:SET COMPLETE  ·  ' + prize; bannerT = 2.4; Mus.power();
  rings.push({ x: P.x, y: P.y, r: P.r * 1.5, t: 0, dur: 1.2, col: [255, 222, 140], blast: 0 });
}

// ------------------------------------------------------------------ render
function drawBackground(ti) {
  const c = TIERS[ti].col;
  for (const d of dust) {
    const pf = .25 + d.z * .75, x = d.x + cam.x * (1 - pf), y = d.y + cam.y * (1 - pf);
    ctx.fillStyle = rgba(mix(c, COL.wht, .3), (.12 + d.z * .35) * A);
    const s = d.s * (1.4 - d.z) * R.LW * 1.6; ctx.fillRect(x - s / 2, y - s / 2, s, s);
  }
  if (!lowGlow) bgGlow(ctx, ti);   // (2D fallback: in the glow layer)
  const vx = W / 2 / VS, vy = H / 2 / VS;
  // currents
  ctx.strokeStyle = rgba(c, .22 * A); ctx.lineWidth = 1.2 * R.LW; ctx.beginPath();
  for (const s of streaks) { if (s.px === undefined) continue; const dx = s.x - s.px, dy = s.y - s.py; ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - dx * 6, s.y - dy * 6); }
  ctx.stroke();
  ctx.strokeStyle = rgba(c, .5 * A); ctx.lineWidth = 1.5 * R.LW; ctx.beginPath(); ctx.arc(0, 0, ARENA, 0, TAU); ctx.stroke();
}

// the sky: a dim wash of the scale's colour (screen space)
function sky(c) {
  const bg = c.createRadialGradient(W / 2, H * .45, 0, W / 2, H * .45, Math.max(W, H) * .8);
  bg.addColorStop(0, rgba(mix(bgCol, [0, 0, 0], pixUi ? .95 : .9), 1)); bg.addColorStop(1, '#000');   // (the pixel look: nearer black, Bob: "bring out the black")
  c.fillStyle = bg; c.fillRect(0, 0, W, H);
}
// the background's soft glows: drifting colour blobs and the arena's edge band (world space, additive)
// (gradient fills are the costly part of a frame on the canvas 2D fallback: skip what isn't on screen)
function bgGlow(c, ti) {
  const col = TIERS[ti].col, vx = W / 2 / VS, vy = H / 2 / VS;
  for (let i = 0; i < 9; i++) {
    const bx = Math.sin(i * 12.9) * ARENA * .7 + cam.x * .55, by = Math.cos(i * 7.3) * ARENA * .7 + cam.y * .55, br = 180 + i * 40;
    if (Math.abs(bx - cam.x) > vx + br || Math.abs(by - cam.y) > vy + br) continue;
    const g = c.createRadialGradient(bx, by, 0, bx, by, br); g.addColorStop(0, rgba(col, .05 * A)); g.addColorStop(1, rgba(col, 0));
    c.fillStyle = g; c.beginPath(); c.arc(bx, by, br, 0, TAU); c.fill();
  }
  // the arena's edge glow: only the band itself (filling the whole disc shaded every pixel on screen), and only when in view
  if (Math.hypot(cam.x, cam.y) + Math.hypot(vx, vy) > ARENA - 160) {
    const g = c.createRadialGradient(0, 0, ARENA - 160, 0, 0, ARENA + 40);
    g.addColorStop(0, rgba(col, 0)); g.addColorStop(.8, rgba(col, .1 * A)); g.addColorStop(1, rgba(col, 0));
    c.fillStyle = g; c.beginPath(); c.arc(0, 0, ARENA + 40, 0, TAU); c.arc(0, 0, ARENA - 160, 0, TAU, true); c.fill();
  }
}
// a hunter's pull in a gravity scale (VORTEX on), and your own glow
function gravGlow(c, e) {
  const g = c.createRadialGradient(e.x, e.y, e.r, e.x, e.y, e.r * 6);
  g.addColorStop(0, rgba(COL.danger, .08 * A)); g.addColorStop(1, rgba(COL.danger, 0));
  c.fillStyle = g; c.beginPath(); c.arc(e.x, e.y, e.r * 6, 0, TAU); c.fill();
}
// you, in the complement of the scale you are in (after QUARK; util.js heroMap): draw() runs with every colour mapped
const heroOn = ti => ti >= 1 && !!TIERS[ti];
function asHero(ti, draw) { if (!heroOn(ti)) return draw(); setCmap(heroMap(TIERS[ti].col)); try { draw(); } finally { setCmap(null); } }
const heroCol = ti => heroOn(ti) ? heroMap(TIERS[ti].col)(TIERS[ti].col) : TIERS[ti].col;
function youGlow(c, ti, pa) {
  const g = c.createRadialGradient(P.x, P.y, 0, P.x, P.y, P.r * 2.4), hc = heroCol(ti);
  g.addColorStop(0, rgba(hc, .18 * pa)); g.addColorStop(1, rgba(hc, 0));
  c.fillStyle = g; c.beginPath(); c.arc(P.x, P.y, P.r * 2.4, 0, TAU); c.fill();
}
// The glow layer (2D fallback, in play; 2026-12-03, Bob: "audit for performance"). On a CPU-drawn canvas the frame's
// cost is mostly pixels filled, and the biggest fills were the faintest: the sky, the background's blobs and edge
// band, the apex's halo, the gravity glow round every hunter in VORTEX to GALAXY and your own glow (test/perf.cjs).
// The world draws additively (nothing in it is opaque), so the order of additions doesn't matter: those are summed
// into a layer at the bloom's size (1/8) and gfx.end adds them in with the bloom, in the full-screen pass it makes
// anyway. Same picture (up to rounding), a sixty-fourth of the pixels for them and no extra pass.
let LO = null, lo = null, lowGlow = false, skyDone = false;
// the pixel look off play (menus, the book, the run card): the sky alone, at the glow layer's size, laid smooth under the
// pixels by gfx.end (drawn on the world canvas it was dim enough to be snapped to black)
function skyBase() {
  const V = ctx.canvas;
  if (!LO) { LO = document.createElement('canvas'); lo = LO.getContext('2d'); }
  const w = Math.max(2, V.width >> 3), h = Math.max(2, V.height >> 3);
  if (LO.width !== w || LO.height !== h) { LO.width = w; LO.height = h; }
  const WD = DPR * gfx.ws; lo.setTransform(WD * w / V.width, 0, 0, WD * h / V.height, 0, 0); lo.globalCompositeOperation = 'source-over'; lo.globalAlpha = 1;
  const A0 = A; A = 1; sky(lo); A = A0; return LO;
}
function drawGlows(ti, playerA) {
  const V = ctx.canvas;
  if (!LO) { LO = document.createElement('canvas'); lo = LO.getContext('2d'); }
  const w = Math.max(2, V.width >> 3), h = Math.max(2, V.height >> 3);   // (the bloom's size, src/engine/gl.js)
  if (LO.width !== w || LO.height !== h) { LO.width = w; LO.height = h; }
  const kx = w / V.width, ky = h / V.height, m = ctx.getTransform(), WD = DPR * gfx.ws;
  lo.setTransform(WD * kx, 0, 0, WD * ky, 0, 0); lo.globalCompositeOperation = 'source-over'; lo.globalAlpha = 1;
  const A0 = A; A = 1; sky(lo); A = A0;
  lo.setTransform(m.a * kx, m.b * ky, m.c * kx, m.d * ky, m.e * kx, m.f * ky); lo.globalCompositeOperation = 'lighter';
  bgGlow(lo, ti);
  if (boss) BS.apexHalo(G, boss, lo);
  if (TIERS[ti].gravity) { const vx = W / 2 / VS, vy = H / 2 / VS; for (const e of enemies) if (!(P.r > e.r * 1.08) && Math.abs(e.x - cam.x) < vx + e.r * 6 && Math.abs(e.y - cam.y) < vy + e.r * 6) gravGlow(lo, e); }
  youGlow(lo, ti, playerA * ruleAlpha());
  skyDone = true;   // (render() hands LO to gfx.end)   // (render() hands LO to gfx.end)
}

// ---- weapon visuals: every shot is drawn as layers (soft glow, colour body, white-hot core)
function glowDot(x, y, r, col, a, core = .9) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(COL.wht, core * a)); g.addColorStop(.3, rgba(col, .75 * a)); g.addColorStop(1, rgba(col, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
}
// a tapered streak through the shot's recent positions
function tracer(b, len, width, col, a) {
  const tr = b.tr || [], n = Math.min(tr.length / 2, len);
  if (!n) return;
  const pts = [[b.x, b.y]]; for (let i = 0; i < n; i++) pts.push([tr[i * 2], tr[i * 2 + 1]]);
  for (const [w, al, c] of [[width * 3.2, .14, col], [width, .9, col], [width * .38, 1, COL.wht]]) {
    for (let i = 0; i < pts.length - 1; i++) {
      const u = i / (pts.length - 1), taper = 1 - u;
      ctx.strokeStyle = rgba(c, al * a * taper); ctx.lineWidth = Math.max(.4, w * (.35 + .65 * taper)) * R.LW;
      ctx.beginPath(); ctx.moveTo(pts[i][0], pts[i][1]); ctx.lineTo(pts[i + 1][0], pts[i + 1][1]); ctx.stroke();
    }
  }
}
function surgeGlow(b) {   // SURGE: a green glow round every shot
  const c = BOOSTS.bloom.col, z = b.sz || 1, k = Math.min(1, b.life / Math.min(.3, b.max)) * A;
  if (b.style === 'beam') { ctx.strokeStyle = rgba(c, .35 * k); ctx.lineWidth = 14 * z * R.LW; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.ex, b.ey); ctx.stroke(); return; }
  const rr = 18 * z, g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, rr); g.addColorStop(0, rgba(c, .55 * k)); g.addColorStop(1, rgba(c, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(b.x, b.y, rr, 0, TAU); ctx.fill();
}
function drawShot(b) {
  const k = Math.min(1, b.life / Math.min(.3, b.max)), col = b.col, wB = b.big ? 1.5 : 1, z = b.sz || 1, A0 = k * A;
  if (b.style === 'beam') {
    const u = 1 - b.life / b.max, env = Math.min(1, u * 6) * (1 - u) ** .6, dx = b.ex - b.x, dy = b.ey - b.y, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
    const path = [[b.x, b.y]];
    if (b.zig) { let q = b.seed; for (let i = 1; i < 14; i++) { q = (q * 9301 + 49297) % 233280; const o = (q / 233280 - .5) * L * .09 * (.4 + Math.sin(i / 14 * PI)); path.push([b.x + dx * i / 14 + nx * o, b.y + dy * i / 14 + ny * o]); } }
    path.push([b.ex, b.ey]);
    const line = () => { ctx.beginPath(); path.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); };
    const wob = 1 + .15 * Math.sin(T * 60 + b.seed);
    for (const [w, al, c] of [[16, .12, col], [7, .45, col], [3.2, .95, col], [1.4, 1, COL.wht]]) {
      ctx.strokeStyle = rgba(c, al * env * A); ctx.lineWidth = w * wB * wob * R.LW; line(); ctx.stroke();
    }
    // energy pulses racing down the beam
    ctx.setLineDash([3 * R.LW, 22 * R.LW]); ctx.lineDashOffset = -T * 900 * R.LW;
    ctx.strokeStyle = rgba(COL.wht, .9 * env * A); ctx.lineWidth = 3 * wB * R.LW; line(); ctx.stroke(); ctx.setLineDash([]);
    if (b.zig) {   // lightning forks
      let q = b.seed * 7 + 3;
      for (let f = 0; f < 3; f++) {
        q = (q * 9301 + 49297) % 233280; const i0 = 3 + (Math.floor(q) % 8), p0 = path[i0]; let fx0 = p0[0], fy0 = p0[1];
        const side = f % 2 ? 1 : -1, fa = Math.atan2(dy, dx) + side * (.5 + (Math.floor(q) % 50) / 100);
        ctx.strokeStyle = rgba(col, .8 * env * A); ctx.lineWidth = 1.3 * R.LW; ctx.beginPath(); ctx.moveTo(fx0, fy0);
        for (let j = 1; j <= 4; j++) { q = (q * 9301 + 49297) % 233280; const jj = (q / 233280 - .5) * .9; fx0 += Math.cos(fa + jj) * L * .05; fy0 += Math.sin(fa + jj) * L * .05; ctx.lineTo(fx0, fy0); }
        ctx.stroke();
      }
    }
    glowDot(b.x, b.y, 16 * z * wB * env, col, A);   // muzzle
    glowDot(b.ex, b.ey, 22 * z * wB * env * wob, col, A);   // where it lands
    ctx.strokeStyle = rgba(COL.wht, .8 * env * A); ctx.lineWidth = 1.2 * R.LW; ctx.beginPath();
    for (let i = 0; i < 5; i++) { const aa = i * TAU / 5 + b.seed + u * 3, r0 = 6 * z, r1 = (12 + 14 * u) * z * wB; ctx.moveTo(b.ex + Math.cos(aa) * r0, b.ey + Math.sin(aa) * r0); ctx.lineTo(b.ex + Math.cos(aa) * r1, b.ey + Math.sin(aa) * r1); }
    ctx.stroke();
    return;
  }
  if (b.style === 'sonar') {
    const age = 1 - b.life / b.max, ang = Math.atan2(b.vy, b.vx), rr = (14 + age * 46) * z * wB;
    for (let j = 0; j < 3; j++) {
      const cx = b.x - Math.cos(ang) * j * 10 * z, cy = b.y - Math.sin(ang) * j * 10 * z, r2 = rr * (1 - j * .18);
      for (const [w, al, c] of [[7, .15, col], [2.4 - j * .6, .9 - j * .28, col], [.8, .8 - j * .25, COL.wht]]) { ctx.strokeStyle = rgba(c, al * A0); ctx.lineWidth = w * R.LW; ctx.beginPath(); ctx.arc(cx, cy, r2, ang - .8, ang + .8); ctx.stroke(); }
    }
    return;
  }
  if (b.style === 'orb' || b.style === 'blob') {
    const rr = (b.style === 'blob' ? 10 : 6) * z * wB, tr = b.tr || [];
    for (let i = 1; i < Math.min(tr.length / 2, 6); i++) glowDot(tr[i * 2], tr[i * 2 + 1], rr * (1.6 - i * .18), col, A0 * (.35 - i * .05), .3);
    glowDot(b.x, b.y, rr * 2.4, col, A0);
    ctx.strokeStyle = rgba(mix(col, COL.wht, .5), .8 * A0); ctx.lineWidth = 1.2 * R.LW;   // spinning energy shell
    for (let j = 0; j < 2; j++) { const s0 = T * 9 * (j ? -1 : 1) + b.spin + j * PI; ctx.beginPath(); ctx.arc(b.x, b.y, rr * (1.15 + j * .3), s0, s0 + 2.1); ctx.stroke(); }
    return;
  }
  if (b.style === 'shard') {   // PRISM SHARDS: a crystal splinter along its flight, faceted, with a short bright trail
    tracer(b, 6, 2.2 * wB, col, A0 * .7);
    const an = Math.atan2(b.vy, b.vx), ca = Math.cos(an), sa = Math.sin(an), L = 11 * z * wB, w = 3.6 * z * wB;
    glowDot(b.x, b.y, 10 * z * wB, col, A0 * .8);
    ctx.strokeStyle = rgba(mix(col, COL.wht, .5), .95 * A0); ctx.lineWidth = 1.3 * R.LW; ctx.beginPath();
    ctx.moveTo(b.x + ca * L, b.y + sa * L); ctx.lineTo(b.x - sa * w, b.y + ca * w); ctx.lineTo(b.x - ca * L * .7, b.y - sa * L * .7); ctx.lineTo(b.x + sa * w, b.y - ca * w); ctx.closePath();
    ctx.moveTo(b.x + ca * L, b.y + sa * L); ctx.lineTo(b.x - ca * L * .7, b.y - sa * L * .7); ctx.stroke();
    return;
  }
  if (b.style === 'spark') {   // BALL LIGHTNING: a crackling ball that seeks, its trail a jagged arc
    const tr = b.tr || [], rr = 7 * z * wB;
    ctx.strokeStyle = rgba(col, .75 * A0); ctx.lineWidth = 1.6 * R.LW; ctx.beginPath(); ctx.moveTo(b.x, b.y);
    for (let i = 1; i < Math.min(tr.length / 2, 8); i++) { const j = (Math.sin(T * 60 + i * 7 + b.spin * 3)) * 6 * z; ctx.lineTo(tr[i * 2] + j, tr[i * 2 + 1] - j); }
    ctx.stroke();
    glowDot(b.x, b.y, rr * 2.6, col, A0);
    ctx.strokeStyle = rgba(COL.wht, .9 * A0); ctx.lineWidth = 1.1 * R.LW; ctx.beginPath();
    for (let i = 0; i < 4; i++) { let a2 = b.spin + i * TAU / 4 + Math.sin(T * 40 + i) * .6, x = b.x, y = b.y; ctx.moveTo(x, y); for (let k = 0; k < 3; k++) { a2 += Math.sin(T * 70 + i * 3 + k) * .9; x += Math.cos(a2) * rr * .55; y += Math.sin(a2) * rr * .55; ctx.lineTo(x, y); } }
    ctx.stroke();
    return;
  }
  if (b.style === 'electron') {   // ELECTRON PAIR: a bright core in a small spinning orbit, its trail drawing the twist
    tracer(b, 8, 2 * wB, col, A0 * .8);
    glowDot(b.x, b.y, 9 * z * wB, col, A0);
    const rr = 5.5 * z * wB, s0 = T * 14 + b.spin; ctx.strokeStyle = rgba(mix(col, COL.wht, .55), .85 * A0); ctx.lineWidth = 1.1 * R.LW;
    ctx.beginPath(); ctx.ellipse(b.x, b.y, rr * 1.5, rr * .6, s0, 0, TAU); ctx.stroke();
    glowDot(b.x, b.y, 3 * z * wB, COL.wht, A0);
    return;
  }
  if (b.style === 'rock' || b.style === 'drone' || b.style === 'star') {
    tracer(b, 7, (b.style === 'rock' ? 5 : 2.5) * wB, col, A0 * .7);
    if (b.style === 'rock') { glowDot(b.x, b.y, 22 * z * wB, [255, 140, 60], A0 * .7, .5); drawMesh(MESH.rock, b.x, b.y, 12 * z * wB, mat(T * 3 + b.spin, T * 2, 0), col, A0, 1.4, .4); }
    else if (b.style === 'drone') { glowDot(b.x, b.y, 14 * z * wB, col, A0 * .6, .4); drawMesh(MESH.torusS, b.x, b.y, 9 * z * wB, mat(.5, 0, Math.atan2(b.vy, b.vx)), col, A0, 1.3, .3); }
    else { glowDot(b.x, b.y, 12 * z * wB, col, A0); drawMesh(MESH.sunlet, b.x, b.y, 6 * z * wB, mat(T * 4 + b.spin, T * 3, 0), col, A0, 1.2, .5, false); }
    return;
  }
  // bolts, dots, darts, flares: tracer rounds with a hot head
  const len = b.style === 'flare' ? 8 : b.style === 'dart' ? 6 : b.style === 'dot' ? 3 : 5;
  const wdt = (b.style === 'flare' ? 5 : b.style === 'dot' ? 3.4 : b.style === 'dart' ? 2 : 2.6) * wB;
  tracer(b, len, wdt, col, A0);
  glowDot(b.x, b.y, (b.style === 'flare' ? 13 : 7.5) * z * wB, col, A0);
}
function drawFx(f) {
  const u = f.t / f.dur, a = (1 - u) * A, s = f.s || 1;
  if (f.k === 'muzzle') {
    glowDot(f.x, f.y, 15 * s * (1 - u * .5), f.col, a);
    ctx.strokeStyle = rgba(COL.wht, .85 * a); ctx.lineWidth = 1.3 * R.LW; ctx.beginPath();
    for (const o of [-.45, 0, .45]) { const r1 = (o ? 12 : 20) * s * (.6 + u); ctx.moveTo(f.x + Math.cos(f.a + o) * 4 * s, f.y + Math.sin(f.a + o) * 4 * s); ctx.lineTo(f.x + Math.cos(f.a + o) * r1, f.y + Math.sin(f.a + o) * r1); }
    ctx.stroke();
  } else {
    glowDot(f.x, f.y, 18 * s * (1 - u * .3), f.col, a * .9);
    ctx.strokeStyle = rgba(f.col, .9 * a); ctx.lineWidth = 1.6 * R.LW; ctx.beginPath(); ctx.arc(f.x, f.y, (5 + 26 * ease(u)) * s, 0, TAU); ctx.stroke();
    ctx.strokeStyle = rgba(COL.wht, a); ctx.lineWidth = 1.2 * R.LW; ctx.beginPath();
    for (let i = 0; i < 6; i++) { const aa = f.a + PI + (i - 2.5) * .55 + Math.sin(f.seed + i) * .2, r0 = (4 + 22 * u) * s, r1 = r0 + 9 * s * (1 - u); ctx.moveTo(f.x + Math.cos(aa) * r0, f.y + Math.sin(aa) * r0); ctx.lineTo(f.x + Math.cos(aa) * r1, f.y + Math.sin(aa) * r1); }
    ctx.stroke();
  }
}

// a tentacle from the base (bx,by) to the prey at (px,py): it shoots out (ext), wriggles, and past the
// attach point wraps round the prey (wrap); a tapering ribbon with a row of suckers
const TL = [], TR = [], TP = [];
function tentacle(bx, by, px, py, pr, att, wrapS, ext, wrap, w0, col, a, ph, u) {
  if (a <= .01 || ext <= .01) return;
  const N = 14, ex = px + Math.cos(att) * pr, ey = py + Math.sin(att) * pr;
  const L = Math.hypot(ex - bx, ey - by) || 1, tx = (ex - bx) / L, ty = (ey - by) / L, nx = -ty, ny = tx;
  TP.length = 0;
  for (let i = 0; i <= N; i++) {
    const s = i / N * ext, wave = Math.sin(s * 8 - T * 13 + ph) * Math.sin(PI * s) * L * .1 * (1 - u * .6);
    TP.push(bx + tx * L * s + nx * wave, by + ty * L * s + ny * wave);
  }
  if (ext >= 1 && wrap > 0) for (let i = 1; i <= 7; i++) { const th = att + wrapS * wrap * 2 * i / 7, rr = pr * (1 - i * .035); TP.push(px + Math.cos(th) * rr, py + Math.sin(th) * rr); }
  const M = TP.length / 2 - 1; TL.length = TR.length = 0;
  for (let i = 0; i <= M; i++) {
    const i0 = Math.max(0, i - 1) * 2, i1 = Math.min(M, i + 1) * 2, ddx = TP[i1] - TP[i0], ddy = TP[i1 + 1] - TP[i0 + 1], l = Math.hypot(ddx, ddy) || 1;
    const w = w0 * (1 - .82 * i / M) * (.55 + .45 * ext) + R.LW * .4;
    TL.push(TP[i * 2] - ddy / l * w, TP[i * 2 + 1] + ddx / l * w); TR.push(TP[i * 2] + ddy / l * w, TP[i * 2 + 1] - ddx / l * w);
  }
  ctx.beginPath(); ctx.moveTo(TL[0], TL[1]);
  for (let i = 1; i <= M; i++) ctx.lineTo(TL[i * 2], TL[i * 2 + 1]);
  for (let i = M; i >= 0; i--) ctx.lineTo(TR[i * 2], TR[i * 2 + 1]);
  ctx.closePath();
  ctx.fillStyle = rgba(col, .2 * a); ctx.fill();
  ctx.strokeStyle = rgba(col, .14 * a); ctx.lineWidth = 4 * R.LW; ctx.stroke();
  ctx.strokeStyle = rgba(col, .95 * a); ctx.lineWidth = 1.3 * R.LW; ctx.stroke();
  // suckers: beads along the inner side, shrinking toward the tip
  ctx.fillStyle = rgba(mix(col, [255, 255, 255], .6), .9 * a);
  for (let i = 2; i < M; i += 2) {
    const w = w0 * (1 - .82 * i / M), qx = (TP[i * 2] + TR[i * 2]) / 2, qy = (TP[i * 2 + 1] + TR[i * 2 + 1]) / 2;
    if (w * .3 > R.LW * .5) { ctx.beginPath(); ctx.arc(qx, qy, w * .3, 0, TAU); ctx.fill(); }
  }
}
let bSpr = null;
function bulletSprite() {   // the enemy shot's glow, drawn once (a gradient per bullet is slow on the canvas 2D fallback)
  if (bSpr) return bSpr;
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const c = cv.getContext('2d');
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, rgba([255, 230, 200], .9)); g.addColorStop(.3, rgba([255, 90, 60], .55)); g.addColorStop(1, rgba([255, 40, 40], 0));
  c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  return bSpr = cv;
}
// an enemy shot (the apex's bullets, a spitter's spores): a venom drop flying nose first, a tapered tail behind it,
// and, with DANGER MARKS, a broken ring spinning round it (2026-12-11, Bob: "the ninja stars need to be improved.
// something else the enemy shoots at us"; it was a white six-point star, AX.spikes)
function drawBolt(q) {
  const qr = Math.max(q.r, 4.3 * R.LW), v = Math.hypot(q.vx || 0, q.vy || 0), ux = v > 1 ? q.vx / v : 1, uy = v > 1 ? q.vy / v : 0, nx = -uy, ny = ux;
  const ph = (q.seed || 0) * 3.1 + T * 9 + (q.x + q.y) * .002, pulse = 1 + .08 * Math.sin(ph);
  if (!gfx.gl) { ctx.globalAlpha = A; ctx.drawImage(bulletSprite(), q.x - qr * 2.2, q.y - qr * 2.2, qr * 4.4, qr * 4.4); ctx.globalAlpha = 1; }
  else { const g3 = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, qr * 2.2); g3.addColorStop(0, rgba([255, 230, 200], .9 * A)); g3.addColorStop(.3, rgba([255, 90, 60], .55 * A)); g3.addColorStop(1, rgba([255, 40, 40], 0)); ctx.fillStyle = g3; ctx.beginPath(); ctx.arc(q.x, q.y, qr * 2.2, 0, TAU); ctx.fill(); }
  // tail: a tapered wake, longer the faster it flies
  const L = qr * (2.2 + Math.min(3, v / 160)), w = qr * .85, wig = Math.sin(ph * .7) * qr * .25;
  ctx.fillStyle = rgba([255, 80, 50], .42 * A); ctx.beginPath(); ctx.moveTo(q.x + nx * w, q.y + ny * w); ctx.quadraticCurveTo(q.x - ux * L * .5 + nx * (w * .5 + wig), q.y - uy * L * .5 + ny * (w * .5 + wig), q.x - ux * L, q.y - uy * L); ctx.quadraticCurveTo(q.x - ux * L * .5 - nx * (w * .5 - wig), q.y - uy * L * .5 - ny * (w * .5 - wig), q.x - nx * w, q.y - ny * w); ctx.closePath(); ctx.fill();
  // the drop: a round nose, drawn to a point behind
  const rn = qr * .85 * pulse, tx = q.x - ux * qr * 1.8, ty = q.y - uy * qr * 1.8, h = Math.atan2(uy, ux);
  ctx.beginPath(); ctx.arc(q.x, q.y, rn, h - PI * .62, h + PI * .62); ctx.lineTo(tx, ty); ctx.closePath();
  ctx.fillStyle = rgba([255, 200, 150], .55 * A); ctx.fill();
  ctx.strokeStyle = rgba([255, 110, 70], .95 * A); ctx.lineWidth = 1.5 * R.LW; ctx.stroke();
  ctx.fillStyle = rgba([255, 255, 235], A); ctx.beginPath(); ctx.arc(q.x + ux * rn * .2, q.y + uy * rn * .2, rn * .38, 0, TAU); ctx.fill();   // hot core
  if (SET.marks) {   // three arcs spinning round it: a shape, not a colour, says "this hurts"
    const rr = qr * 1.75, sp = T * 5 + (q.seed || 0);
    ctx.strokeStyle = rgba(COL.wht, .75 * A); ctx.lineWidth = 1.3 * R.LW; ctx.beginPath();
    for (let k = 0; k < 3; k++) { const a0 = sp + k * TAU / 3; ctx.moveTo(q.x + Math.cos(a0) * rr, q.y + Math.sin(a0) * rr); ctx.arc(q.x, q.y, rr, a0, a0 + 1.15); }
    ctx.stroke();
  }
}
// your 3D lean (P.bank / P.tip / P.rp, set in update): banks into turns, tips forward with speed, rocks a little
const heroMo = () => motionMat(P.h, (P.bank || 0) + .1 * Math.sin(P.rp || 0), (P.tip || 0) + .05 * Math.sin((P.rp || 0) * .7));
function drawWorld(ti, playerA = 1) {
  if (lowGlow) drawGlows(ti, playerA);
  drawBackground(ti);
  drawEvents(G, EV); if (ti === tier) drawOmen();
  const TI = TIERS[ti];
  if (ghostT > 0) {
    const ga = A * ease(ghostT / 1.6);
    for (const g of ghosts) {
      if (g.k === 'e') (g.sp ? drawSpecies(g.sp, g.x, g.y, g.r, T, g.h, g.seed, ga) : drawForm(enemyForm(g.ti), g.x, g.y, g.r, T, g.h, g.seed, ga));
      else if (g.k === 'p') drawPiece(g.type, g.x, g.y, g.r, T, g.seed, ga * .7);
      else drawFood(g.ti, g.x, g.y, g.r, T, g.seed, TIERS[g.ti].food, ga);
    }
  }
  const cvx = W / 2 / VS, cvy = H / 2 / VS;
  for (const h of hazards) {
    const c = h.col;
    if (h.kind === 'zap' || h.kind === 'wall') { if (Math.max(Math.abs(h.x1 - cam.x), Math.abs(h.x2 - cam.x)) > cvx + Math.abs(h.x2 - h.x1) || Math.max(Math.abs(h.y1 - cam.y), Math.abs(h.y2 - cam.y)) > cvy + Math.abs(h.y2 - h.y1)) continue; }
    else if (Math.abs(h.x - cam.x) > cvx + h.r || Math.abs(h.y - cam.y) > cvy + h.r) continue;
    if (h.kind === 'zap' || h.kind === 'wall') {
      const dx = h.x2 - h.x1, dy = h.y2 - h.y1, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
      if (h.kind === 'zap') {
        ctx.strokeStyle = rgba(c, .25 * A); ctx.lineWidth = 9 * R.LW; ctx.beginPath(); ctx.moveTo(h.x1, h.y1); ctx.lineTo(h.x2, h.y2); ctx.stroke();
        ctx.strokeStyle = rgba(c, .95 * A); ctx.lineWidth = 1.8 * R.LW; ctx.beginPath();
        for (let i = 0; i <= 40; i++) { const u = i / 40, o = Math.sin(u * 22 + T * 14 + h.ph) * 7 * Math.sin(u * PI); const x = h.x1 + dx * u + nx * o, y = h.y1 + dy * u + ny * o; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke();
      } else {
        for (const off of [-9, 0, 9]) { ctx.strokeStyle = rgba(c, (off ? .45 : .9) * A); ctx.lineWidth = (off ? 1 : 2.2) * R.LW; ctx.beginPath(); ctx.moveTo(h.x1 + nx * off, h.y1 + ny * off); ctx.lineTo(h.x2 + nx * off, h.y2 + ny * off); ctx.stroke(); }
        ctx.strokeStyle = rgba(c, .35 * A); ctx.lineWidth = R.LW; ctx.beginPath(); for (let u = 0; u <= 1; u += 18 / L) { const x = h.x1 + dx * u, y = h.y1 + dy * u; ctx.moveTo(x - nx * 9, y - ny * 9); ctx.lineTo(x + nx * 9, y + ny * 9); } ctx.stroke();
      }
    } else if (h.kind === 'rock') drawMesh(MESH.rock, h.x, h.y, h.r, mat(h.spin * .7, h.spin * .5, 0), c, A, 1.3, .25);
    else {
      const on = zoneOn(h), k = on ? 1 : .35;
      const g = ctx.createRadialGradient(h.x, h.y, 0, h.x, h.y, h.r); g.addColorStop(0, rgba(c, (h.kind === 'pull' ? .02 : .12) * k * A)); g.addColorStop(.85, rgba(c, .06 * k * A)); g.addColorStop(1, rgba(c, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, TAU); ctx.fill();
      ctx.setLineDash([8 * R.LW, 7 * R.LW]); ctx.lineDashOffset = (h.kind === 'pull' ? 1 : -1) * T * 30 * R.LW;
      ctx.strokeStyle = rgba(c, .5 * k * A); ctx.lineWidth = 1.2 * R.LW; ctx.beginPath(); ctx.arc(h.x, h.y, h.r, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
      if (h.kind === 'pull') { ctx.strokeStyle = rgba(c, .45 * A); ctx.lineWidth = 1.2 * R.LW; ctx.beginPath(); for (let j = 0; j < 4; j++) { for (let i = 0; i <= 30; i++) { const u = i / 30, a = j * TAU / 4 + u * 4 - T * 1.5, rr = h.r * (1 - u * .85); const x = h.x + Math.cos(a) * rr, y = h.y + Math.sin(a) * rr; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } } ctx.stroke();
        if (h.core) { ctx.fillStyle = rgba([0, 0, 0], .0); ctx.strokeStyle = rgba(COL.wht, .8 * A); ctx.lineWidth = 2 * R.LW; ctx.beginPath(); ctx.arc(h.x, h.y, h.r * .16, 0, TAU); ctx.stroke(); } }
      if (h.kind === 'slow') { ctx.strokeStyle = rgba(c, .35 * A); ctx.lineWidth = R.LW; ctx.beginPath(); for (let i = 0; i < 6; i++) { const a = i * 1.7 + T * .3, rr = h.r * (.3 + (i % 3) * .2); ctx.moveTo(h.x + Math.cos(a) * rr, h.y + Math.sin(a) * rr); ctx.lineTo(h.x + Math.cos(a + .4) * rr * 1.1, h.y + Math.sin(a + .4) * rr * 1.1); } ctx.stroke(); }
    }
  }
  // only what is on screen (most of the arena isn't): the camera sees W/VS by H/VS around cam
  const vx = W / 2 / VS + 30, vy = H / 2 / VS + 30;
  for (const f of foods) if (Math.abs(f.x - cam.x) < vx && Math.abs(f.y - cam.y) < vy) drawFood(ti, f.x, f.y, f.r, T, f.seed, TI.food, A * Math.max(0, f.born));
  for (const b of boosts) {
    const B = BOOSTS[b.type], fade = Math.min(1, b.t * 2, (B.life - b.t) / 2), pr = 18 + 3 * Math.sin(T * 6);
    const blink = B.life - b.t < 3 ? (Math.sin(T * 14) > 0 ? 1 : .35) : 1;
    drawMesh(MESH[B.mesh], b.x, b.y, pr * (B.mesh === 'skin' ? .75 : 1), mat(T * 1.6, T * 1.2, 0), B.col, A * fade * blink, 1.7, .5);
    ctx.strokeStyle = rgba(B.col, .55 * A * fade); ctx.lineWidth = 1.3 * R.LW;
    ctx.setLineDash([6 * R.LW, 5 * R.LW]); ctx.lineDashOffset = T * 30 * R.LW;
    ctx.beginPath(); ctx.arc(b.x, b.y, pr * 2.1, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  }
  for (const mn of mines) {
    const armed_ = mn.t > mn.arm, pulse = armed_ ? .6 + .4 * Math.sin(T * (6 + mn.t)) : .4;
    drawMesh(MESH.cube, mn.x, mn.y, 11, mat(T * 2 + mn.x, T * 1.7, 0), BOOSTS.mines.col, A * pulse, 1.5, .6);
    if (armed_) { ctx.strokeStyle = rgba(BOOSTS.mines.col, .25 * A); ctx.lineWidth = R.LW; ctx.beginPath(); ctx.arc(mn.x, mn.y, 30, 0, TAU); ctx.stroke(); }
  }
  for (const p of pieces) {
    const need = isNeeded(p.type), pa = A * p.born * (need ? 1 : .32);
    if (pa < .02 || Math.abs(p.x - cam.x) > vx || Math.abs(p.y - cam.y) > vy) continue;
    drawPiece(p.type, p.x, p.y, p.r, T, p.seed, pa);
    if (need) { ctx.strokeStyle = rgba(COL.wht, .22 * A * (.6 + .4 * Math.sin(T * 4 + p.seed))); ctx.lineWidth = R.LW; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 1.7, 0, TAU); ctx.stroke(); }
  }
  ACTS.drawUnder(G, ctx, R.LW, A, cam, vx, vy);   // stinging trails, the spitter's swell, the inhaler's cone, a pack's net
  for (const e of enemies) {
    const edible = P.r > e.r * 1.08;
    const tk = e.chase && !SET.marks ? .45 + .25 * Math.sin(T * 8) : 0;   // (danger marks: the teeth carry the threat, the creature keeps its own colour; Bob 2026-12-11: "everything has got redded out")
    if (TI.gravity && !edible && !lowGlow) gravGlow(ctx, e);   // (2D fallback: in the glow layer)
    const sw = e.sw || 0;   // swimming harder rocks it more
    R.mo = motionMat(e.h, (e.bank || 0) + sw * .22 * Math.sin(e.rp || 0), (e.dive || 0) + sw * .08 * Math.sin((e.rp || 0) * .7 + e.seed));
    (e.sp ? drawSpecies : drawForm)(e.sp || enemyForm(ti), e.x, e.y, e.r, T, e.h, e.seed, A * (edible ? .55 : 1) * e.born, e.hitT > 0 ? COL.wht : tk ? COL.danger : null, e.hitT > 0 ? .8 : tk); R.mo = null;
    if (e === target) { const q = e.r * 1.45, L = q * .3; ctx.strokeStyle = rgba(COL.wht, .55 * A); ctx.lineWidth = 1.2 * R.LW; ctx.beginPath(); for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { ctx.moveTo(e.x + sx * q, e.y + sy * q - sy * L); ctx.lineTo(e.x + sx * q, e.y + sy * q); ctx.lineTo(e.x + sx * q - sx * L, e.y + sy * q); } ctx.stroke(); }
    const rr = e.r * 1.25;
    if (SET.marks && e.r > P.r * 1.05) { if (Math.abs(e.x - cam.x) < vx + rr * 1.4 && Math.abs(e.y - cam.y) < vy + rr * 1.4) AX.teeth(ctx, e.x, e.y, rr, R.LW, T, A * e.born, e.lunge > 0 ? 1 : e.chase ? .5 : 0, e.seed); }   // danger marks: teeth on what can eat you
    else if (e.chase) {
      ctx.setLineDash([10 * R.LW, 8 * R.LW]); ctx.lineDashOffset = -T * 40 * R.LW;
      ctx.strokeStyle = rgba(AX.threatCol(e.lunge > 0 ? 1 : .5, T), (e.lunge > 0 ? .9 : .5) * A); ctx.lineWidth = 1.4 * R.LW; ctx.beginPath(); ctx.arc(e.x, e.y, rr, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    } else if (edible) {   // (danger marks: whiter and steadier, so the dashes read on any scale's colour)
      ctx.setLineDash([4 * R.LW, 6 * R.LW]); ctx.strokeStyle = SET.marks ? rgba(mix(TI.col, COL.wht, .55), (.62 + .15 * Math.sin(T * 6)) * A) : rgba(TI.col, (.45 + .3 * Math.sin(T * 6)) * A); ctx.lineWidth = (SET.marks ? 1.5 : 1.2) * R.LW;
      ctx.beginPath(); ctx.arc(e.x, e.y, rr, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    }
  }
  if (autoT) AX.drawLock(ctx, autoT, R.LW, T, TI.col, A);   // one thumb: what it is shooting at
  // allies
  for (const g of gulps) {
    const u = clamp(g.t / g.dur, 0, 1), k = u * u * (1.6 - .6 * u), tw = u * 1.4;   // eases in, then rushes the last stretch
    const c = Math.cos(tw), s = Math.sin(tw), dx = (g.dx * c - g.dy * s) * (1 - k), dy = (g.dx * s + g.dy * c) * (1 - k);
    const x = P.x + dx, y = P.y + dy, r = g.r * (1 - .82 * k), a = A * (1 - u ** 4), hd = Math.atan2(-dy, -dx);
    if (g.form) drawSpecies(g.form, x, y, r, T * (1 + 3 * u), hd, g.seed, a, COL.wht, .45 * u);
    else drawForm(g.body || enemyForm(g.ti), x, y, r, T * (1 + 3 * u), hd, g.seed, a);   // (no tint: the hand-drawn forms read a tint as the hunt flash)
    // three tentacles shoot out of you, wrap round it and reel it in
    const ext = ease(clamp(u / .22, 0, 1)), wrap = ease(clamp((u - .16) / .2, 0, 1)), aim = Math.atan2(dy, dx), back = aim + PI;
    const tcol = mix(TIERS[tier].col, [255, 255, 255], .2), w0 = clamp(r * .26, P.r * .06, P.r * .13), ta = a * (u > .8 ? (1 - u) / .2 : 1);
    for (let i = 0; i < 3; i++) {
      const o = i - 1, ba = aim + o * .62;
      tentacle(P.x + Math.cos(ba) * P.r * .55, P.y + Math.sin(ba) * P.r * .55, x, y, r * .82, back + o * 1.15, o < 0 ? -1 : 1, ext, wrap, w0, tcol, ta, g.seed * 3 + i * 2.1, u);
    }
  }
  asHero(ti, () => allies.forEach((al, i) => { drawForm(FORMS[ti], al.x, al.y, P.r * .36, T + i * .7, al.h, i + 1, A * .85); }));
  // boss
  if (chunks.length) drawChunks();
  if (boss) BS.drawBoss(G, boss);
  for (const q of bBullets) drawBolt(q);
  for (const q of ACTS.S.spores) drawBolt(q);   // (a spitter's spore looks like an apex shot)
  ruleDraw(RG, playerA);
  if (!ruleHeld(RG)) held.forEach((h, i) => { const a = h.a + i * TAU / Math.max(1, recipe.length), r = P.r + 28; drawPiece(h.type, P.x + r * Math.cos(a), P.y + r * Math.sin(a), 12, T, i, A * playerA); });
  const pa = playerA * ruleAlpha();   // (CAMOUFLAGE: you fade while hidden)
  if (!lowGlow) youGlow(ctx, ti, pa);   // (2D fallback: in the glow layer)
  if (surgeT > 0) { ctx.strokeStyle = rgba(BOOSTS.bloom.col, (.45 + .25 * Math.sin(T * 10)) * pa * Math.min(1, surgeT)); ctx.lineWidth = 2 * R.LW; ctx.beginPath(); ctx.arc(P.x, P.y, P.r * 1.6, -PI / 2, -PI / 2 + TAU * surgeT / SURGE_T); ctx.stroke(); }   // SURGE: a green arc of the time left
  if (blasterT > 0) { ctx.strokeStyle = rgba(BOOSTS.blaster.col, (.35 + .2 * Math.sin(T * 12)) * pa * Math.min(1, blasterT)); ctx.lineWidth = 1.5 * R.LW; ctx.beginPath(); ctx.arc(P.x, P.y, P.r * 1.85, -PI / 2, -PI / 2 + TAU * blasterT / 8); ctx.stroke(); }
  if (novaT > 0) { const k = 1 - novaT / .9; ctx.strokeStyle = rgba(BOOSTS.nova.col, .8 * pa); ctx.lineWidth = 2.5 * R.LW; ctx.beginPath(); ctx.arc(P.x, P.y, P.r * (4 - 3 * k), 0, TAU); ctx.stroke(); }
  if (magnet > 0) { ctx.strokeStyle = rgba(COL.gold, (.25 + .15 * Math.sin(T * 10)) * pa * Math.min(1, magnet)); ctx.lineWidth = 1.5 * R.LW; ctx.beginPath(); ctx.arc(P.x, P.y, P.r * 1.6, 0, TAU); ctx.stroke(); }
  if (morph) {
    const k = ease(morph.t);
    R.mo = heroMo();
    asHero(morph.from, () => drawForm(FORMS[morph.from], P.x, P.y, P.r * (1 + .5 * (1 - k)), T, P.h, 0, pa * k));
    asHero(ti, () => drawForm(FORMS[ti], P.x, P.y, P.r * (.4 + .6 * (1 - k)), T, P.h, 0, pa * (1 - k)));
    drawTraits(LIN.traits, P.x, P.y, P.r, T, P.h, pa, T); R.mo = null;
  } else if (!(P.inv > 0 && Math.sin(T * 30) > .3 && !zoom)) {   // (no blinking while you turn into the new form)
    const pr = P.r * (1 + .3 * Math.sin(PI * (1 - (P.gulp || 0))) * (P.gulp > 0 ? 1 : 0));   // the swallow's swell (.16 over .38 s until the magic pass)
    R.mo = heroMo();   // every hero banks (Bob: "rotate on a 3D movement", then "make the other heroes bank too")
    asHero(ti, () => drawForm(FORMS[ti], P.x, P.y, pr, T, P.h, 0, pa));
    drawTraits(LIN.traits, P.x, P.y, pr, T, P.h, pa, T); R.mo = null;
  }
  for (const b of shots) { if (b.surge) surgeGlow(b); drawShot(b); }
  for (const f of fx) drawFx(f);
  for (const p of parts) {
    const k = p.life / p.max;
    ctx.strokeStyle = rgba(p.col, k * A); ctx.lineWidth = 1.6 * R.LW;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * .05, p.y - p.vy * .05); ctx.stroke();
  }
  for (const r of rings) {
    if (r.t < 0) continue;   // delayed rings wait their turn
    const k = r.t / r.dur;
    ctx.strokeStyle = rgba(r.col, (1 - k) * A); ctx.lineWidth = 2.5 * R.LW * (1 - k * .6);
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r + ease(k) * (r.blast || 220), 0, TAU); ctx.stroke();
    if (r.prod) drawForm(FORMS[ti + 1] || FORMS[ti], r.x, r.y - ease(k) * 120, 26 + k * 16, T, -PI / 2, 0, (1 - k) * A);
  }
}

// The world (everything that glows) is drawn on the GPU surface V; text, HUD and controls
// go on the 2D overlay U, which sits on top and is cleared every frame.
function useCtx(c) { ctx = c; R.ctx = c; }
try { for (const f of ['300 12px', 'italic 300 12px', '400 12px', '500 12px', '700 12px']) document.fonts.load(`${f} "IBM Plex Sans"`); document.fonts.load('400 12px "IBM Plex Mono"'); } catch (e) {}
// ---- screen effects (GPU only; 2026-12-05 prototype, src/engine/gl.js COMP_FS). Ripples are world-anchored and
// pushed by big moments (ripple()); the rest is read off the game each frame. Ripples, the colour split, the zoom blur
// and lenses move the picture, so they follow SCREEN SHAKE. ?nofx in the address turns all of it off; ?fx=a,b picks.
function ripple(x, y, R, amp, dur = .7) { if (ripples.length >= 6) ripples.shift(); ripples.push({ x, y, R, amp, t: 0, dur }); }
// the pattern under each hand-made scale: 0 foam, 1 orbitals, 2 cells, 3 caustics, 4 lattice, 5 flow, 6 stars
const BG_KIND = [0, 0, 1, 2, 2, 2, 3, 3, 4, 3, 5, 6, 6, 6];
const bgKind = ti => ti < BG_KIND.length ? BG_KIND[ti] : hash(ti, ...[...(TIERS[ti].name || '')].map(c => c.charCodeAt(0))) % 7;
function fxFrame(sx, sy) {
  const mo = SET.shake, C = (x, y) => [W / 2 + sx + (x - cam.x) * VS, H / 2 + sy + (y - cam.y) * VS];
  const onScr = (x, y, r) => x > -r && y > -r && x < W + r && y < H + r;
  const fx = { dt: fxDt, trailK: .7, split: 0, zoom: 0, waves: null, lens: null, trail: null, bg: null }; fxDt = 0;
  if (mo) {
    const wv = [];
    for (const r of ripples) {
      const u = r.t / r.dur, [x, y] = C(r.x, r.y), rad = r.R * VS * (.12 + .88 * (1 - (1 - u) ** 2.2));
      if (onScr(x, y, rad + 40)) wv.push([x, y, rad, r.amp * (1 - u) ** 1.6 * Math.min(1, r.R * VS / 60)]);
    }
    fx.waves = wv.sort((a, b) => b[3] - a[3]).slice(0, 4);
    fx.split = Math.min(1, hurt * .9 + fxKick);
    if (zoom) fx.zoom = Math.sin(PI * zoomU()) ** 2 * .08;
    else if (trans && trans.kind === 'warp') fx.zoom = Math.sin(PI * clamp(trans.t / trans.dur, 0, 1)) * .14;
    // lenses: black-hole storms and, in gravity scales, the biggest bodies on screen
    const ls = [];
    for (const h of hazards) if (h.kind === 'pull' && h.core) { const [x, y] = C(h.x, h.y), R = h.r * .19 * VS; if (R > 4 && onScr(x, y, R * 5)) ls.push([x, y, R, .55]); }
    if (TIERS[tier].gravity) {
      for (const e of enemies) if (!e.dead && !(P.r > e.r * 1.08)) { const [x, y] = C(e.x, e.y), R = e.r * VS; if (R > 6 && onScr(x, y, R * 5)) ls.push([x, y, R, .35]); }
      if (boss) { const [x, y] = C(boss.x, boss.y), R = boss.r * VS; if (onScr(x, y, R * 5)) ls.push([x, y, R, .3]); }
    }
    fx.lens = ls.sort((a, b) => b[2] - a[2]).slice(0, 4);
  }
  // the glow's trail: where last frame's picture sits in this one (camera move, zoom and shake taken out)
  const pv = fxPrev; fxPrev = { cx: cam.x, cy: cam.y, vs: VS, sx, sy };
  if (pv) {
    const k = pv.vs / VS, ox = pv.sx - sx * k + (cam.x - pv.cx) * pv.vs, oy = pv.sy - sy * k + (cam.y - pv.cy) * pv.vs;
    fx.trail = { k, ox, oy, reset: Math.abs(k - 1) > .25 || Math.hypot(ox, oy) > W * .3 };
  }
  // the scale's pattern fades in with the new scale during the zoom, as the world does
  const za = zoom ? ease(clamp(1 - Math.log(VS / K) / 1.4, 0, 1)) : 1;
  fx.bg = { kind: bgKind(tier), col: TIERS[tier].col, a: .085 * za, cx: cam.x, cy: cam.y, vs: VS, t: T, sx, sy };
  return fx;
}
function render() {
  gfx.begin();
  useCtx(gfx.V);
  const playing = !(state === 'finale' && fin) && !(state === 'over' && runCard) && !(state !== 'play' && state !== 'paused' && (state === 'title' || !P || !inGameMenu));
  pixOn = SET.pixel && !PIX_OFF && !gfx.gl; gfx.pixelLook(pixOn); R.PXK = pixOn ? PXO.pix * PXO.lw : 1;   // (menus too since 2026-12-11, Bob: "title page needs our retro feel"; R.PXK: line width there)
  pixUi = SET.pixel && !PIX_OFF && !gfx.gl; gfx.setUiScale(pixUi ? 1 / (PXO.upix * DPR) : 1); gfx.scan(Math.max(2, Math.round(PXO.pix * DPR)), pixUi ? PXO.scan : 0);   // (the UI and scanlines: menus too)
  if (!gfx.gl) gfx.setWorldScale(pixOn ? 1 / (PXO.pix * DPR) : WS_STEPS[wsI]);
  const WD = DPR * (gfx.gl ? 1 : gfx.ws); ctx.setTransform(WD, 0, 0, WD, 0, 0);
  ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha = 1;
  lowGlow = !gfx.gl && playing; skyDone = false;   // (2D fallback, in play: the sky comes with the glow layer, drawGlows)
  if (!lowGlow && !pixOn) sky(ctx); else { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); }   // (the pixel look: the sky comes smooth under the pixels, skyBase / drawGlows)
  if (state === 'finale' && fin) { renderFinale(); return; }
  if (state === 'over' && runCard) {
    runCardWorld();
    gfx.end({ glow: SET.glow, vig: true, base: pixOn ? skyBase() : null });
    overlay(); renderMenus(); return;
  }
  const menuOnly = state !== 'play' && state !== 'paused' && (state === 'title' || !P || !inGameMenu);
  if (menuOnly) {
    if (state === 'book' || state === 'specimen') bookWorld(); else menuWorld();
    gfx.end({ glow: SET.glow, base: pixOn ? skyBase() : null });
    overlay(); renderMenus(); return;
  }
  const scale = 1, alpha = 1, pA = overT > 0 ? 0 : 1;
  const followVS = K * clamp((R0 / P.r) ** .62, .26, 1);
  const targetVS = lerp(followVS, bossView.vs, ease(clamp(bossCam, 0, 1)));
  // Swell first, camera second (2026-12-10, Bob: "lets discuss scale and how our game is view"): the view used to catch up
  // with your size in about a quarter of a second (6% a frame, so faster still on a 120 Hz screen), which cancelled most
  // of every meal: you grew ×1.2 and the camera pulled back ×1.12 in the same breath. Now it follows over CAM_TAU seconds
  // of real time, so a meal makes you bigger on screen first and the view eases out after it; a hit reads the same way
  // in reverse. Framing the apex stays quick (CAM_FAST), or it would slide off screen.
  { const now = performance.now(), rdt = clamp((now - camAt) / 1000, 0, .05); camAt = now;
    const tau = ghostT > 0 ? (CLIMB ? CAM_CLIMB : .5) : lerp(CAM_TAU, CAM_FAST, ease(clamp(Math.max(bossCam, arriveW), 0, 1)));
    if (camSnap) { camSnap = false; if (!zoom) VS = targetVS; }
    else if (!zoom && !(bossDead > 0 && zoomable())) { const v = VS + (targetVS - VS) * (1 - Math.exp(-rdt / tau)), cap = Math.exp(CAM_RATE * rdt); VS = clamp(v, VS / cap, VS * cap); } }   // the zoom between scales drives VS itself
  const sk = SET.shake ? shake : 0, sx = (Math.random() - .5) * sk * 14, sy = (Math.random() - .5) * sk * 14;
  ctx.save();
  ctx.translate(W / 2 + sx, H / 2 + sy); ctx.scale(VS * scale, VS * scale); ctx.translate(-cam.x, -cam.y);
  ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round';
  R.LW = (pixOn ? PXO.pix * PXO.lw : 1) / (VS * scale); A = alpha;   // (crisp pixels: lines about one art pixel wide)
  if (zoom) { A = ease(clamp(1 - Math.log(VS / K) / 1.4, 0, 1)); if (A > .01) drawWorld(tier, pA * zoomHero()); A = 1; }   // the new scale fades in as the camera reaches it (you: zoomHero)
  else if (alpha > .01 || pA > .01) drawWorld(tier, pA);
  // (2D fallback, no world drawn this frame: the sky goes down here, UNDER the speck and the orbs. Until 2026-12-10 it was
  // painted after them with 'copy', which wiped the old arena for the first half of every zoom on Bob's iPhone, v46-v63)
  if (lowGlow && !skyDone) { ctx.save(); ctx.setTransform(DPR * gfx.ws, 0, 0, DPR * gfx.ws, 0, 0); ctx.globalCompositeOperation = 'copy'; sky(ctx); ctx.restore(); }
  if (speck) drawSpeck();
  if (zoom) drawTraveller(pA);
  if (orbs.length) drawOrbs();
  ctx.restore(); A = 1; R.LW = 1;
  ctx.globalCompositeOperation = 'source-over';
  const base = lowGlow && skyDone ? LO : null; lowGlow = false;

  // morph: current form fades as the next form grows in at the player's screen position
  if (trans && trans.kind === 'ascend') {
    const u = clamp(trans.t / trans.dur, 0, 1), v = ease(clamp((u - .35) / .65, 0, 1));
    const px = W / 2 + (P.x - cam.x) * VS * scale * (1 - v), py = H / 2 + (P.y - cam.y) * VS * scale * (1 - v);
    const endR = R0 * K * .32;
    ctx.save(); ctx.globalCompositeOperation = 'lighter'; R.LW = 1;
    const nextForm = FORMS[tier + 1] || SPECIAL_ENEMY[13];
    asHero(tier + 1, () => drawForm(nextForm, px, py, lerp(P.r * VS * scale * .6, endR, v), T, -PI / 2 + T * .2, 0, v));
    ctx.restore();
  }
  if (trans && trans.kind === 'warp') renderWarp(trans.t / trans.dur);
  const fx = gfx.gl ? fxFrame(sx, sy) : (fxPrev = null);
  // a hit: the colours split on the GPU (it replaces the red wash, which clashed with QUARK), the red wash elsewhere
  const wash = hurt > 0 && !(fx && fx.split > 0);
  gfx.end({ glow: SET.glow, vig: true, base, fx, tints: [wash ? [255, 40, 40, hurt * .16] : null, slow > 0 ? [255, 255, 255, Math.min(.08, slow * .08)] : null].filter(Boolean) });
  overlay();
  if (SET.marks && hurt > 0) AX.hurtEdge(ctx, W, H, hurt);   // danger marks: a hit hatches the screen edge
  hud(() => { if (zoom) renderZoomHUD(); else renderHUD(); if (speck || orbs.length) zoomLabels(); });
  if (state !== 'play') renderMenus(true);
}
// The in-play HUD is sized to the window (2026-12-10): on a 1080p desktop window the world is drawn 2.8× a phone's and the
// HUD's type was the same 11 px. hud() draws it HS× bigger by handing the drawing code a screen HS× smaller (W, H and the
// world's zoom, so labels pinned to things in the world still land on them). The sticks and buttons stay in real pixels,
// where fingers and the pointer code expect them (drawControls steps back out).
let hudK = 1; const HR = { W: 0, H: 0, VS: 1 };
function hud(draw) {
  if (HS === 1) return draw();
  const c = ctx;   // (the HUD's own canvas: restore it whatever the drawing code leaves current)
  HR.W = W; HR.H = H; HR.VS = VS; W /= HS; H /= HS; VS /= HS; hudK = HS; c.save(); c.scale(HS, HS);
  try { draw(); } finally { c.restore(); W = HR.W; H = HR.H; VS = HR.VS; hudK = 1; }
}
// The scale bar (2026-12-10, Bob: "lets discuss scale and how our game is view"): a ruler at the bottom of the screen, one
// unit of the scale you are in (its 10ⁿ m). It is a fixed length in the world, so it shrinks as you grow and the view
// pulls back. In the zoom between scales it keeps shrinking and the next power of ten takes over, step by step, in time
// with the readout at the top; the ticks of the powers either side stream in toward the middle.
const BAR_U = 100;
function scaleBar() {
  const sl = zoomSlide(), cx = lerp(W / 2, zoomCol(), sl), y = Math.round(lerp(H - 22, 66, sl)) + .5, Z = zoom && zoom.n0 !== null ? zoom : null;
  let len = BAR_U * VS, label = TIERS[tier].scale, ghosts = null;
  if (Z) {
    const j = zoomStep(), L = i => BAR_U * Math.pow(Z.k, 1 - i / Z.dn) * VS;
    len = L(j); label = '10' + supN(Z.n0 + j) + ' m'; ghosts = [];
    for (let i = 0; i <= Z.dn; i++) if (i !== j) ghosts.push(L(i));
  } else if (zoom) return;
  if (!label || len > W * .7) return;
  ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.lineWidth = 1; ctx.lineCap = 'butt';
  const x0 = cx - len / 2, x1 = cx + len / 2, tick = (x, h) => { ctx.moveTo(x, y - h); ctx.lineTo(x, y + h); };
  if (ghosts) for (const g of ghosts) {   // the powers of ten either side of this one
    const a = g < len ? clamp((g - 3) / 14, 0, 1) * .3 : clamp((lerp(W * .46, 130, sl) - g / 2) / 50, 0, 1) * .3; if (a <= .01) continue;
    ctx.strokeStyle = rgba(COL.wht, a); ctx.beginPath(); tick(cx - g / 2, 3); tick(cx + g / 2, 3); ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,255,255,.62)'; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); tick(x0, 5); tick(x1, 5);
  if (len > 20) tick(cx, 3);
  if (len > 56) for (let i = 1; i < 10; i++) if (i !== 5) tick(x0 + len * i / 10, 1.5);
  ctx.stroke();
  if (sl < .98) { ctx.textBaseline = 'middle'; caption(label, cx, y - 14, .6 * (1 - sl), 9); }   // (in the column the readout above it is its label)
  ctx.restore();
}
// which power of ten the zoom is on (0..dn): the readout and the scale bar step together
const zoomStep = () => Math.min(zoom.dn, Math.floor(zoomE(zoomU()) * zoom.dn + 1e-6));
function overlay() {
  useCtx(gfx.U);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over';
  if (!gfx.under(ctx)) ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);   // (2D fallback: the vignette and tints, src/engine/gl.js)
  { const UD = DPR * gfx.uk; ctx.setTransform(UD, 0, 0, UD, 0, 0); } R.LW = 1; A = 1;
  const dbg = /[?&]debug/.test(location.search);
  if (dbg) {   // renderer status is for debugging (?debug); players just get the 2D fallback quietly
    const lines = [gfx.note || (gfx.gl ? 'GPU on' + (gfx.gain() < 1 ? ' · headroom' : '') : 'canvas 2D')].concat(dbg ? [gfx.diag, navigator.userAgent] : []);
    ctx.fillStyle = 'rgba(255,120,100,.85)'; ctx.font = `600 10px ${MONO}`; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    let y = 10; const per = Math.max(20, Math.floor((W - 20) / 6.2));
    for (const L of lines) for (let i = 0; i < L.length; i += per) { ctx.fillText(L.slice(i, i + per), 10, y); y += 13; }
    if (dbg && pad.connected) ctx.fillText('pad: ' + pad.name.slice(0, per - 5), 10, y);
  }
  if (padToast > 0) {
    ctx.globalAlpha = Math.min(1, padToast * 2); ctx.fillStyle = '#fff'; ctx.font = `500 11px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '4px';
    ctx.fillText('CONTROLLER CONNECTED', W / 2, 68);
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
    ctx.globalAlpha = 1;
  }
}

// ---- the finale (src/finale.js): the first time a run eats GALAXY's apex (loop 1, practice too), the climb ends.
// The world freezes and the camera keeps pulling back until the arena is a point of light in a cosmic web; the
// web folds into the quark; then the run, and GO BEYOND (on into the generated scales, as before), BEGIN AGAIN, MENU.
let fin = null;
const finaleDue = () => tier === NT - 1 && loop === 1;
function startFinale() {
  fin = { t: 0, T0: T, vs0: VS, cx: cam.x, cy: cam.y, web: makeWeb(), rose: false };
  state = 'finale'; inGameMenu = false; focus = 0; trans = null; js_release();
  saveBest(); markSeen(!practice && !noSave);
  // a real run saved now continues beyond GALAXY (MENU or closing the app keeps it)
  if (!practice && !noSave) try { localStorage.setItem('scalar_run', JSON.stringify({ tier: NT, loop: 2, score, inv, muts, lives, time: Math.round(runT), seed: runSeed })); } catch (e) {}
}
function updateFinale(dt) {
  const f = fin; if (!f) return;
  f.t += dt;
  bgCol = mix(bgCol, [0, 0, 0], 1 - Math.exp(-dt * .7));
  Mus.set(f.t < FIN.QUARK ? Math.max(0, .5 - f.t * .15) : .08, 0);   // the music calms...
  if (!f.rose && f.t >= FIN.QUARK) { f.rose = true; Mus.rise(); }   // ...and rises as the quark forms
}
// a tap (or any key) before the buttons: skip on to the text, then to the buttons
function finaleTap() {
  if (state !== 'finale' || !fin || fin.t >= FIN.READY) return false;
  if (fin.t >= FIN.LOCK) fin.t = fin.t < FIN.TEXT - .3 ? FIN.TEXT - .3 : FIN.READY;
  return true;
}
function goBeyond() { VS = fin.vs0; fin = null; state = 'play'; offerMutations(); }   // exactly as before: EVOLVE, then on past GALAXY
function renderFinale() {
  const f = fin, t = f.t, vz = f.vs0 * zoomAt(t), k = ease(clamp((t - FIN.HOLD) / 3.2, 0, 1));
  const cx = f.cx * (1 - k), cy = f.cy * (1 - k), ox = W / 2 - cx * vz, oy = H / 2 - cy * vz, wa = clamp((ARENA * vz - 14) / 30, 0, 1);   // (below ~14 px across the point of light has taken over)
  if (wa > 0) {   // the real world, frozen, drawn ever smaller (and drifting to the arena's centre)
    const vs = VS, c0x = cam.x, c0y = cam.y, Tn = T;
    VS = vz; cam.x = cx; cam.y = cy; T = f.T0 + 1.4 * (1 - Math.exp(-t / 1.4));   // time runs down to a stop
    const fd = foods, dd = dust; if (vz < .16) foods = []; if (vz < .08) dust = [];   // sub-pixel food and dust: not worth drawing on the canvas 2D path
    ctx.save(); ctx.translate(W / 2, H / 2); ctx.scale(VS, VS); ctx.translate(-cam.x, -cam.y);
    ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; R.LW = R.PXK / VS; A = wa;
    drawWorld(tier, 1);
    ctx.restore(); A = 1; R.LW = 1; VS = vs; cam.x = c0x; cam.y = c0y; T = Tn; foods = fd; dust = dd;
  }
  const st = { t, T, a0: ARENA * f.vs0, ox, oy, W, H, lay: finLayout(W, H, LAND) };
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  drawCosmos(ctx, f.web, st); drawQuark(ctx, st);
  ctx.restore();
  gfx.end({ glow: SET.glow, vig: true });
  overlay(); finaleText(st.lay);
}
// the wordmark, the run and the buttons, in a column beside the quark (under it on a phone held upright)
function finaleText(lay) {
  ui = [];
  const t = fin.t; if (t < FIN.TEXT - .1) return;
  const al = i => ease(clamp((t - textAt(i)) / .7, 0, 1));
  const tx = lay.tx, ws = LAND ? Math.min(66, H * .1, W * .055) : Math.min(44, W * .105);
  const bs = LAND ? clamp(Math.round(H * .017), 12, 16) : 13, bh = bs + 26, gap = LAND ? 12 : 16;
  const stack = ws + gap + 46 + 22 + 6 + 3 * bh;
  let y = LAND ? Math.max(16, (H - stack) / 2) : lay.ty;
  ctx.save(); ctx.textBaseline = 'middle';
  ctx.globalAlpha = al(0); title('SCALAR', y + ws / 2, ws, TIERS[0].col, { x: tx });
  y += ws + gap;
  ctx.globalAlpha = al(1);
  const dx = LAND ? Math.min(80, W * .09) : Math.min(80, W * .2);
  caption('TIME', tx - dx, y + 6, .45, 9); caption('SCORE', tx + dx, y + 6, .45, 9);
  ctx.fillStyle = '#fff'; ctx.font = `300 22px ${SANS}`; numText(fmtT(runT), tx - dx, y + 30); numText(fmtN(score), tx + dx, y + 30);
  y += 46;
  caption('QUARK  →  GALAXY', tx, y + 8, .5, 9);
  y += 22 + 6;
  ctx.globalAlpha = al(2);
  const mo = { w: LAND ? 240 : 220, size: bs, gap: 0, col: COL.wht };
  y = btn('GO BEYOND', tx, y, goBeyond, mo);
  y = btn('BEGIN AGAIN', tx, y, () => { fin = null; start(0); }, mo);
  btn('MENU', tx, y, () => { fin = null; go('title'); }, mo);
  ctx.restore();
  if (t < FIN.READY) ui = []; else if (focus >= ui.length) focus = 0;
}

function renderWarp(u) {
  ctx.save(); ctx.translate(W / 2, H / 2); ctx.globalCompositeOperation = 'lighter';
  const cols = [COL.red, COL.cyn, COL.amb, COL.grn, COL.vio, COL.tan, COL.ocean, COL.sun, COL.nebula];
  for (let i = 0; i < 120; i++) {
    const a = i * 2.399, sp = (i * 37 % 100) / 100;
    const r0 = ((u * 3 + sp) % 1) * Math.max(W, H) * .8, r1 = r0 + 30 + u * 280;
    ctx.strokeStyle = rgba(cols[i % cols.length], .8 * Math.sin(u * PI)); ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-r0 * Math.cos(a), -r0 * Math.sin(a)); ctx.lineTo(-r1 * Math.cos(a), -r1 * Math.sin(a)); ctx.stroke();
  }
  ctx.restore();
}
// a chevron on the screen edge pointing at (x, y) in the world, when it is off screen
function edgeArrow(x, y, r, c, n = 2) {
  const [sx, sy] = toScr(x, y), m0 = 30, rr = r * VS;
  if (sx > -rr && sx < W + rr && sy > -rr && sy < H + rr) return;
  const cx = W / 2, cy = H / 2, dx = sx - cx, dy = sy - cy, k = Math.min((W / 2 - m0) / Math.abs(dx || 1), (H / 2 - m0) / Math.abs(dy || 1));
  const ax = cx + dx * k, ay = cy + dy * k, a = Math.atan2(dy, dx), s2 = 9 + 2 * Math.sin(T * 6);
  ctx.save(); ctx.strokeStyle = rgba(c, .95); ctx.lineWidth = 2.5; ctx.shadowColor = rgba(c, 1); ctx.shadowBlur = 10; ctx.beginPath();
  for (let i = 0; i < n; i++) { const o = -7 * i, bx = ax + Math.cos(a) * o, by = ay + Math.sin(a) * o; ctx.moveTo(bx - Math.cos(a - .7) * s2, by - Math.sin(a - .7) * s2); ctx.lineTo(bx, by); ctx.lineTo(bx - Math.cos(a + .7) * s2, by - Math.sin(a + .7) * s2); }
  ctx.stroke(); ctx.restore();
}
function renderHUD() {
  const TI = TIERS[tier], m = 14;
  // growth line across the very top, with flip ticks
  if (boss) {
    // apex fight: the bar is you against it. Full = big enough to eat it. The white tick is the floor hits can't push you below;
    // the capped tick is your growth limit (only past the end of the bar once all three weak points are broken)
    const need = boss.mass * 1.1664, fill = clamp(P.mass / need, 0, 1), ready = boss.prey;
    ctx.fillStyle = 'rgba(255,50,50,.3)'; ctx.fillRect(0, 0, W, 5);
    ctx.fillStyle = ready ? rgba(COL.wht, .7 + .3 * Math.sin(T * 10)) : rgba(TI.col, 1); ctx.fillRect(0, 0, W * fill, 5);
    ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(W * clamp(boss.floor / need, 0, 1) - 1, 0, 2, 10);
    if (boss.ceil < need) { const x = W * clamp(boss.ceil / need, 0, 1), a = .85 + .15 * Math.sin(T * 12) * capT; ctx.fillStyle = rgba(COL.wht, a); ctx.fillRect(x - 1, 0, 2, 12); ctx.fillRect(x - 5, 10, 10, 2); }
  } else {
    // growth toward the apex's arrival, with a tick for each hunter's size (white once you have outgrown it)
    const top = CLIMB ? GOAL() : APEX(), prog = clamp((P.mass - 1) / (top - 1), 0, 1);
    ctx.fillStyle = 'rgba(255,255,255,.08)'; ctx.fillRect(0, 0, W, 3);
    if (CLIMB) {   // the gate (a notch with a tooth while the apex is still to come) and the fall line
      const gx = W * clamp((APEX() - 1) / (top - 1), 0, 1), dx = W * clamp((DROP_AT - 1) / (top - 1), 0, 1);
      if (!LOCKS()) ctx.fillStyle = rgba(COL.wht, gateDone ? .25 : .9), ctx.fillRect(gx - 1, 0, 2, gateDone ? 5 : 9);   // (with locks, the last lock is the gate)
      if (!gateDone && !LOCKS()) { ctx.beginPath(); ctx.moveTo(gx - 4, 9); ctx.lineTo(gx + 4, 9); ctx.lineTo(gx, 15); ctx.closePath(); ctx.fill(); }
      ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(Math.max(0, dx - 1), 0, 2, 6);
    }
    ctx.fillStyle = rgba(TI.col, 1); ctx.fillRect(0, 0, W * prog, 3);
    if (feast > 0) { ctx.fillStyle = rgba(COL.wht, .9); ctx.fillRect(0, 0, W * feast / FEAST_T, 5); }   // the feast running out
    for (let i = 1, K = LOCKS(); i <= K; i++) {   // the locks: a tick with a block under it, a faint tick once its key is forged
      const x = Math.min(W - 6, W * clamp((lockAt(i) - 1) / (top - 1), 0, 1)), open = forged >= i, at = !open && i === forged + 1 && locked();
      ctx.fillStyle = rgba(COL.wht, open ? .3 : at ? .75 + .25 * Math.sin(T * 9) : .9); ctx.fillRect(x - 1, 0, 2, open ? 6 : 9);
      if (!open) { ctx.fillRect(x - 4, 9, 8, 6); ctx.fillStyle = 'rgba(0,0,0,.85)'; ctx.fillRect(x - 1, 11, 2, 2); }
    }
    for (const e of enemies) { const fm = ((e.r / 1.08 / R0) ** 2 - 1) / (top - 1); if (fm > 0 && fm < 1) { const ok = P.r > e.r * 1.08; ctx.fillStyle = ok ? 'rgba(255,255,255,.6)' : 'rgba(255,60,60,.9)';
      if (SET.marks && !ok) { const x = W * fm; ctx.beginPath(); ctx.moveTo(x - 3.5, 3); ctx.lineTo(x + 3.5, 3); ctx.lineTo(x, 10); ctx.closePath(); ctx.fill(); } else ctx.fillRect(W * fm - 1, 0, 2, 7); } }   // danger marks: a hunter still bigger than you is a tooth
  }
  // off-screen arrows: the apex (red while it can eat you) and the current event
  if (boss) edgeArrow(boss.x, boss.y, boss.r, boss.prey ? TI.col : [255, 70, 60]);
  else { const w = omenAt(); if (w && w.a > .3) edgeArrow(w.x, w.y, w.R, [255, 70, 60], 1); }   // the omen
  if (locked()) {   // at a lock: point at the nearest piece the recipe still needs
    let bp = null, bd = 1e9; for (const p of pieces) { if (p.dead || !isNeeded(p.type)) continue; const d = Math.hypot(p.x - P.x, p.y - P.y); if (d < bd) { bd = d; bp = p; } }
    if (bp) edgeArrow(bp.x, bp.y, bp.r, COL.wht, 1);
  }
  const em = eventMark(EV); if (em) edgeArrow(em.x, em.y, em.r, em.danger ? [255, 70, 60] : COL.wht, 1);
  // name + score
  ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  ctx.fillStyle = '#fff'; ctx.font = `500 11px ${SANS}`; ctx.shadowColor = rgba(TI.col, .9); ctx.shadowBlur = 8;
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '3.5px';
  ctx.fillText(TI.name, m, 14);
  const nameW = ctx.measureText(TI.name).width;
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
  ctx.shadowBlur = 0;
  { const own = TI.law ? [lawOf(TI.law).name] : [], more = kept.filter(k => k !== TI.law).map(k => '+ ' + lawOf(k).name);   // the scale's law, then the ones you kept
    if (own.length || more.length) { ctx.fillStyle = `rgba(255,255,255,${tierT < 8 ? .5 : .2})`;   // (the magic pass: it fades back once the scale has started)
      ctx.font = `500 9px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '2px'; ctx.fillText('· ' + [...own, ...more].join('  '), m + nameW + 6, 16); if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px'; } }
  ctx.textAlign = 'right'; ctx.fillStyle = 'rgba(255,255,255,.92)'; ctx.font = `300 17px ${SANS}`;
  numText(fmtN(score), W - m, 11, 'right');
  // music glyph
  ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.fillRect(W - m - 9, 34, 3, 11); ctx.fillRect(W - m - 3, 34, 3, 11);
  if (combo > 1 && comboT > 0) { ctx.fillStyle = rgba(mix(TI.col, [255, 255, 255], .3), Math.min(1, comboT)); ctx.font = `500 11px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '1px'; ctx.fillText(`×${comboMult().toFixed(2)}`, W - m - 22, 37); if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px'; }
  // lives: small copies of your current form under the level name (lost ones go dim); practice says so instead
  ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  if (practice) caption('PRACTICE', m, 38, .45, 9, 'left');
  else {
    ctx.globalCompositeOperation = 'lighter'; R.LW = 1; A = 1;
    for (let i = 0; i < (sprint ? 1 : LIVES); i++) {
      const x = m + 7 + i * 19, y = 38, alive = i < lives, fl = i === lives && lifeFlash > 0 ? lifeFlash / 1.4 : 0;
      asHero(tier, () => drawForm(FORMS[tier], x, y, alive ? 6.5 : 5, T, -PI / 2, i, alive ? .95 : .16 + .7 * fl * (Math.sin(T * 24) > 0 ? 1 : .3)));
      if (fl) { ctx.strokeStyle = rgba(COL.wht, fl * .8); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, 7 + (1 - fl) * 14, 0, TAU); ctx.stroke(); }
    }
  }
  if (sprint) { ctx.globalCompositeOperation = 'source-over'; caption(`SPRINT  ·  ${tier - sprint.from + 1} OF ${SPRINT_N}`, m, 56, .45, 8, 'left'); }
  if (SET.assist) { ctx.globalCompositeOperation = 'source-over'; caption('ASSIST ' + AX.ASSIST_NAMES[SET.assist], m, sprint ? 68 : 56, .38, 8, 'left'); }   // src/access.js
  if (evo() && evoT > 0) { const k = clamp(evoT, 0, 1);   // (the magic pass: only for a moment after a pick)
    ctx.globalCompositeOperation = 'source-over'; caption('HUNTERS +' + evo(), m, 56 + (sprint ? 12 : 0) + (SET.assist ? 12 : 0), .38 + .57 * k, 8, 'left'); }   // what your orbs gave the hunters (EVO)
  ctx.restore();
  // active boosts: tiny timer arcs after the lives
  let bx = m + 6 + (practice ? 74 : LIVES * 19 + 4);
  for (const [type, t, max] of [['magnet', magnet, 8], ['blaster', blasterT, 8], ['bloom', surgeT, SURGE_T]]) {
    if (t <= 0) continue;
    const c = BOOSTS[type].col;
    ctx.strokeStyle = rgba(c, .25); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(bx, 38, 6, 0, TAU); ctx.stroke();
    ctx.strokeStyle = rgba(c, 1); ctx.beginPath(); ctx.arc(bx, 38, 6, -PI / 2, -PI / 2 + TAU * t / max); ctx.stroke();
    bx += 20;
  }
  if (bannerT > 0 && banner) {
    const isW = banner.startsWith('w:'), isB = banner.startsWith('b:'), isL = banner.startsWith('l:'), isS = banner.startsWith('s:'), isE = banner.startsWith('e:'), nL = +banner.slice(2);
    const bcol = isE ? TI.col : isS ? [255, 222, 140] : isL ? COL.wht : isB ? [255, 70, 60] : isW ? WEAPONS[+banner.slice(2)].cols[0] : BOOSTS[banner].col;
    const btxt = isE ? EVENTS[banner.slice(2)].name : isS ? banner.slice(2) : isL ? (nL === 1 ? 'LAST LIFE' : `${nL} LIVES LEFT`) : isB ? BOSS_NAMES[+banner.slice(2)] : isW ? WEAPONS[+banner.slice(2)].name : (BOOSTS[banner].name || banner).toUpperCase();
    const goalLine = banner === 'w:0';   // QUARK opens with the goal, not the weapon's name
    ctx.globalAlpha = clamp(Math.min(bannerT * 2, (2.4 - bannerT) * 4), 0, 1);
    ctx.textAlign = 'center';
    if (goalLine) tagline(48);
    else {
      ctx.fillStyle = '#fff'; ctx.font = `300 ${isB ? 24 : 16}px ${SANS}`; ctx.shadowColor = rgba(bcol, 1); ctx.shadowBlur = 12;   // the apex's name, larger (its arrival shot)
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = isB ? '8px' : '5px';
      ctx.fillText(btxt, W / 2 + (isB ? 4 : 2.5), isB ? 48 : 44);
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px'; ctx.shadowBlur = 0;
      if (isE) { ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.font = `500 9px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '3px'; ctx.fillText(EVENTS[banner.slice(2)].line, W / 2 + 1.5, 64); if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px'; }
    }
    const lw = isW && TIERS[nL] && TIERS[nL].law;   // every scale says its law (rule of reality) under the weapon's name, QUARK under its goal line
    if (lw) { ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.font = `500 9px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '3px'; ctx.fillText(`LAW  ·  ${lawOf(lw).name}  ·  ${lawOf(lw).line}`, W / 2 + 1.5, goalLine ? 68 : 64); if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px'; }
    ctx.globalAlpha = 1; ctx.textAlign = 'right';
  }
  if (spCard && !boss && !(bannerT > 0 && !spCard.caught)) {   // a new species has appeared (held back while a banner is up)
    ctx.globalAlpha = clamp(Math.min(spCard.t * 2, (spCard.dur - spCard.t) * 5), 0, 1); ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.font = `500 9px ${SANS}`;
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '4px';
    if (spCard.rare) ctx.fillStyle = 'rgba(255,222,140,1)';
    ctx.fillText(spCard.caught ? (spCard.rare ? 'RARE  ·  CAUGHT' : 'CAUGHT') : spCard.rare ? 'RARE SPECIES' : 'NEW SPECIES', W / 2, 64);
    ctx.fillStyle = rgba(mix(spCard.col, [255, 255, 255], .45), 1); ctx.font = `300 15px ${SANS}`; ctx.shadowColor = rgba(spCard.col, 1); ctx.shadowBlur = 10;
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '4px';
    ctx.fillText(spCard.name, W / 2 + 2, 81); ctx.shadowBlur = 0;
    if (spCard.bonus) { ctx.fillStyle = 'rgba(255,255,255,.7)'; ctx.font = `500 10px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '2px'; ctx.fillText('+' + fmtN(spCard.bonus), W / 2, 98); }
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
    ctx.globalAlpha = 1; ctx.textAlign = 'right';
  }
  if (boss && state === 'play') {   // labels on the size ring: what it is at first, then PREY once it fits inside
    const [sx, sy] = toScr(boss.x, boss.y), rr = P.r / 1.08 * VS, br = boss.r * VS;
    if (!boss.prey && capT > 0) { const [px, py] = toScr(P.x, P.y); ctx.globalAlpha = Math.min(1, capT * 2); caption(CLIMB ? 'FULL  ·  ONLY THE APEX FEEDS YOU NOW' : 'SIZE LIMIT  ·  SHOOT IT DOWN', px, py - P.r * VS - 18, .85, 9); ctx.globalAlpha = 1; }   // you hit the growth limit
    if (sx > -br && sx < W + br && sy > -br && sy < H + br) {
      if (boss.prey) { ctx.globalAlpha = .8 + .2 * Math.sin(T * 9); tag('PREY', sx, sy - Math.max(rr, br) - 16, 10); ctx.globalAlpha = 1; }
      else if (boss.t > 1 && boss.t < 7) { ctx.globalAlpha = clamp(Math.min((boss.t - 1) * 3, (7 - boss.t) * 2), 0, 1); tag('YOUR SIZE', sx, sy - rr - 16, 8); ctx.globalAlpha = 1; }
      if (!boss.prey && boss.regain > 0) { ctx.globalAlpha = boss.regain; caption('IT ATE A CHUNK', sx, sy + br + 22, .85, 9); ctx.globalAlpha = 1; }
    }
    ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'right';
  }
  if (boss && boss.t > 2.7 && boss.t < 8.3 && !boss.prey) {   // how to beat it: one line, once its name has gone (2026-12-05: the name, the kind and the hint used to stack up at once)
    const k = BS.bossKind(tier), a = clamp(Math.min((boss.t - 2.7) * 2, (8.3 - boss.t) * 1.5), 0, 1);
    ctx.globalAlpha = a; ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = `500 10px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '2px'; ctx.fillText(BS.HINT[k], W / 2, 48);
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
    ctx.globalAlpha = 1; ctx.textAlign = 'right';
  }
  // recipe as small icons, no boxes (CLIMB: bigger, and a forged key animates here: header keys, below)
  const n = recipe.length, sz = CLIMB ? 34 : 22, gap = CLIMB ? 10 : 6, tw = n * sz + (n - 1) * gap, x0 = W / 2 - tw / 2, y0 = 12;
  const kf = keyT > 0 && keyRec ? 1 - keyT / KEY_T : 1;   // the forge animation's progress (1: none running)
  if (kf < 1) headerForge(kf, sz, gap, y0, TI);
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; R.LW = 1; A = 1;
  if (kf < 1) ctx.globalAlpha = ease(clamp((kf - .8) / .2, 0, 1));   // the next recipe fades in after the key
  for (let i = 0; i < n; i++) {
    const x = x0 + i * (sz + gap) + sz / 2, y = y0 + sz / 2;
    const got = TI.ordered ? i < held.length : held.filter(h => h.type === recipe[i]).length > recipe.slice(0, i).filter(r => r === recipe[i]).length;
    drawPiece(recipe[i], x, y, sz * .36, T, i, got ? 1 : locked() ? .55 + .3 * Math.sin(T * 6) : .3, .6);
    if (TI.ordered && i === held.length) { ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.fillRect(x - 5, y + sz / 2 + 2, 10, 1.5); }
  }
  ctx.globalAlpha = 1; ctx.restore();
  if (feast > 0 && bannerT <= 0 && !spCard) { ctx.globalAlpha = .9; caption(`FEAST  ·  ${feastN} EATEN  ·  ${Math.ceil(feast)}`, W / 2, y0 + sz + 16, .9, 9); ctx.globalAlpha = 1; ctx.textAlign = 'right'; }
  else if (!boss && LOCKS()) {   // the lock's caption, under the recipe
    const K = LOCKS(), txt = keyT > 0 ? (K === 1 ? 'KEY FORGED' : `KEY ${forged} OF ${K} FORGED`) : locked() ? (loop === 1 && tier <= 2 ? 'LOCKED  ·  BUILD THIS TO FORGE A KEY' : 'LOCKED') : null;   // (the magic pass: the long line only while you learn)
    if (txt) { ctx.globalAlpha = keyT > 0 ? Math.min(1, keyT * 2) : 1; caption(txt, W / 2, y0 + sz + 16, .85, 9); ctx.globalAlpha = 1; ctx.textAlign = 'right'; }
  }
  if (!zoom) scaleBar();
  tutDraw();
  if (clearCard) renderClearCard();
  drawControls();
}
// ---- text helpers for the cards: tabular figures (each digit gets the same advance), letter-spaced captions
const fmtN = n => String(Math.max(0, Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const fmtT = s => { s = Math.max(0, Math.floor(s)); const h = s / 3600 | 0, m = (s / 60 | 0) % 60, ss = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`; };
function numText(s, x, y, align = 'center') {
  const dw = ctx.measureText('0').width, ws = [...s].map(c => c >= '0' && c <= '9' ? dw : ctx.measureText(c).width), w = ws.reduce((a, b) => a + b, 0);
  let cx = align === 'center' ? x - w / 2 : align === 'right' ? x - w : x;
  const ta = ctx.textAlign; ctx.textAlign = 'center';
  [...s].forEach((c, i) => { ctx.fillText(c, cx + ws[i] / 2, y); cx += ws[i]; });
  ctx.textAlign = ta; return w;
}
// HEADER KEYS (2026-12-11, Bob: "there is a stall when you get a key. make the keys bigger in the header and just show
// it animate there"). When a recipe forges a key, its pieces fly together in the header, snap into a key that flashes
// with a ring and hangs there, then fade as the next recipe comes in; the world doesn't stop for it.
const KEY_T = 2.6;
function forgeKey(c, x, y, s, col, a, lw) {   // a key: a ring for the bow, a shaft, two teeth
  c.strokeStyle = rgba(col, a); c.lineWidth = lw; c.lineCap = 'round'; c.beginPath();
  c.arc(x - s * .42, y, s * .26, 0, TAU); c.moveTo(x - s * .16, y); c.lineTo(x + s * .55, y);
  c.moveTo(x + s * .55, y); c.lineTo(x + s * .55, y + s * .24); c.moveTo(x + s * .32, y); c.lineTo(x + s * .32, y + s * .18); c.stroke();
}
function headerForge(u, sz, gap, y0, TI) {
  const n = keyRec.length, tw = n * sz + (n - 1) * gap, x0 = W / 2 - tw / 2, cy = y0 + sz / 2;
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; R.LW = 1; A = 1;
  const g = ease(clamp(u / .3, 0, 1));   // the pieces gather
  if (u < .36) for (let i = 0; i < n; i++) {
    const x = lerp(x0 + i * (sz + gap) + sz / 2, W / 2, g), s = sz * .36 * (1 - .55 * g);
    drawPiece(keyRec[i], x, cy, s, T * (1 + 6 * g), i, clamp((.36 - u) / .06, 0, 1), .6);
  }
  const k = clamp((u - .28) / .14, 0, 1), out = clamp((1 - u) / .25, 0, 1);   // the key snaps in, holds, fades
  if (k > 0) {
    const s = sz * 2 * (1 + .35 * Math.sin(PI * k) * (1 - k * .3)) * ease(k), a = out * Math.min(1, k * 2);
    forgeKey(ctx, W / 2, cy, s, TI.col, .35 * a, 7);
    forgeKey(ctx, W / 2, cy, s, COL.wht, a, 2.4);
    const rr = clamp((u - .3) / .35, 0, 1);   // a ring goes out
    if (rr > 0 && rr < 1) { ctx.strokeStyle = rgba(TI.col, (1 - rr) * .8); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(W / 2, cy, sz * (.5 + 2.2 * ease(rr)), 0, TAU); ctx.stroke(); }
  }
  ctx.restore();
}
function caption(text, x, y, a = .5, size = 10, align = 'center') {
  ctx.font = `500 ${size}px ${SANS}`; ctx.textAlign = align; ctx.fillStyle = rgba(COL.wht, a);
  const sp = Math.round(size * .32);
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = `${sp}px`;
  ctx.fillText(text, x + (align === 'center' ? sp / 2 : 0), y);
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
}
// inverted label: black text on a white block
function tag(text, x, y, size = 9) {
  ctx.font = `500 ${size}px ${SANS}`; const sp = Math.round(size * .35);
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = `${sp}px`;
  const w = ctx.measureText(text).width + 14, h = size + 9;
  ctx.fillStyle = '#fff'; ctx.fillRect(x - w / 2, y - h / 2, w, h);
  ctx.fillStyle = '#000'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(text, x + sp / 2, y + .5);
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
}
// level-end card: what this scale earned, shown for ~1.5 s before EVOLVE
function renderClearCard() {
  const c = clearCard, u = 1 - clearT / CLEAR_T, a = clamp(Math.min(u / .12, clearT / .22), 0, 1), TI = TIERS[c.tier];
  const cy = H * (LAND ? .44 : .4), bh = LAND ? 112 : 132, k = ease(clamp(u / .25, 0, 1));
  ctx.save(); ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(0,0,0,.6)'; ctx.fillRect(0, cy - bh / 2, W, bh);
  ctx.fillStyle = rgba(COL.wht, .3); ctx.fillRect(W / 2 - W * .5 * k, cy - bh / 2, W * k, 1); ctx.fillRect(W / 2 - W * .5 * k, cy + bh / 2 - 1, W * k, 1);
  ctx.textBaseline = 'middle';
  caption(c.apex ? `${c.apex.name}  EATEN` : `${TI.name}  CLEAR`, W / 2, cy - bh / 2 + 22, .75, 11);
  ctx.fillStyle = '#fff'; ctx.font = `300 ${LAND ? 40 : 48}px ${SANS}`;
  numText('+' + fmtN(c.gain * Math.min(1, u / .5)), W / 2, cy + 2);
  caption(c.apex ? `FIGHT ${fmtT(c.apex.t)}   ·   SCALE ${fmtT(c.time)}   ·   TOTAL ${fmtN(score)}` : `SCALE TIME ${fmtT(c.time)}   ·   TOTAL ${fmtN(score)}`, W / 2, cy + bh / 2 - 20, .5, 9);
  ctx.restore();
}
// On-screen sticks, drawn like instruments: a fine ring, a glowing knob in the scale's colour, and
// an arc on the ring that lights up in the direction you push (longer the harder you push).
// The move stick's ring is a compass of ticks; the aim stick's is a scope with four bracket arcs.
// The still parts of a stick (its pool, rings and ticks) are drawn once into a sprite per look and copied each frame;
// the live parts (lit ticks, the push arc, the knob) are drawn on top. The glows round the push arc and the knob were
// shadowBlur, which is slow on a CPU canvas and in iOS Safari: now a wider faint stroke and a cached glow disc
// (2026-12-03, Bob: "audit for performance"; test/perf.cjs measured the controls at ~1.6 ms a frame).
const stickSprites = new Map();
function stickBase(icon, on, col, pale) {
  const key = `${icon}|${on}|${col}|${JR}|${DPR}`; let cv = stickSprites.get(key); if (cv) return cv;
  if (stickSprites.size > 24) stickSprites.clear();
  const R = Math.ceil(JR * 1.2) + 2; cv = document.createElement('canvas'); cv.width = cv.height = Math.ceil(R * 2 * DPR);
  const c = cv.getContext('2d'); c.setTransform(DPR, 0, 0, DPR, 0, 0); c.lineCap = 'round'; const cx = R, cy = R;
  // base: a soft pool of colour while held, a faint dark disc otherwise (keeps it legible over bright play)
  const g = c.createRadialGradient(cx, cy, JR * .2, cx, cy, JR * 1.15);
  g.addColorStop(0, on ? rgba(col, .16) : 'rgba(0,0,0,.18)'); g.addColorStop(1, on ? rgba(col, 0) : 'rgba(0,0,0,0)');
  c.fillStyle = g; c.beginPath(); c.arc(cx, cy, JR * 1.15, 0, TAU); c.fill();
  c.strokeStyle = on ? rgba(pale, .5) : 'rgba(255,255,255,.26)'; c.lineWidth = 1;
  if (icon === 'aim') {   // scope: four bracket arcs, gaps at the cardinals, a notch in each gap
    c.beginPath(); for (let k = 0; k < 4; k++) { const a0 = k * PI / 2 + .28; c.moveTo(cx + Math.cos(a0) * JR, cy + Math.sin(a0) * JR); c.arc(cx, cy, JR, a0, a0 + PI / 2 - .56); } c.stroke();
    c.beginPath(); for (let k = 0; k < 4; k++) { const a = k * PI / 2, c0 = Math.cos(a), s0 = Math.sin(a); c.moveTo(cx + c0 * JR * 1.08, cy + s0 * JR * 1.08); c.lineTo(cx + c0 * JR * .84, cy + s0 * JR * .84); } c.stroke();
  } else {                // compass: a fine ring with 24 ticks, longer at the cardinals
    c.beginPath(); c.arc(cx, cy, JR, 0, TAU); c.stroke();
    for (const card of [true, false]) {
      c.strokeStyle = `rgba(255,255,255,${card ? .32 : .14})`; c.beginPath();
      for (let k = 0; k < 24; k++) { if ((k % 6 === 0) !== card) continue; const a = k * TAU / 24, r0 = JR * (card ? .8 : .88); c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); c.lineTo(cx + Math.cos(a) * JR * .96, cy + Math.sin(a) * JR * .96); }
      c.stroke();
    }
  }
  c.strokeStyle = on ? rgba(pale, .14) : 'rgba(255,255,255,.07)'; c.beginPath(); c.arc(cx, cy, JR * .52, 0, TAU); c.stroke();
  stickSprites.set(key, cv); return cv;
}
function knobGlow(col, kr) {   // what shadowBlur 16 made round the lit knob
  const key = `glow|${col}|${kr}|${DPR}`; let cv = stickSprites.get(key); if (cv) return cv;
  const R = kr + 16; cv = document.createElement('canvas'); cv.width = cv.height = Math.ceil(R * 2 * DPR); const c = cv.getContext('2d'); c.setTransform(DPR, 0, 0, DPR, 0, 0);
  // a blur of 16 falls off as a gaussian of sigma 8 past the rim: half at the rim, a sixth 8 px out, nothing at 16
  const g = c.createRadialGradient(R, R, kr * .9, R, R, R); g.addColorStop(0, rgba(col, .55)); g.addColorStop((kr + 8 - kr * .9) / (R - kr * .9), rgba(col, .16)); g.addColorStop(1, rgba(col, 0));
  c.fillStyle = g; c.fillRect(0, 0, R * 2, R * 2); stickSprites.set(key, cv); return cv;
}
function drawStickUI(st, hx, col, icon) {
  const on = st.id !== null, cx = on ? st.cx : hx, cy = on ? st.cy : JY, m = Math.min(1, Math.hypot(st.dx, st.dy) / JR), da = Math.atan2(st.dy, st.dx);
  const pale = mix(col, [255, 255, 255], .55);
  ctx.save(); ctx.lineCap = 'round';
  { const R = Math.ceil(JR * 1.2) + 2; ctx.drawImage(stickBase(icon, on, col, pale), cx - R, cy - R, R * 2, R * 2); }
  if (icon !== 'aim' && on) {   // the ticks toward the push light up
    ctx.lineWidth = 1;
    for (let k = 0; k < 24; k++) {
      const a = k * TAU / 24, near = Math.max(0, Math.cos(a - da)) ** 8 * m; if (near <= .05) continue;
      const r0 = JR * (k % 6 === 0 ? .8 : .88); ctx.strokeStyle = rgba(pale, .3 + .7 * near); ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * JR * .96, cy + Math.sin(a) * JR * .96); ctx.stroke();
    }
  }
  // the push: a lit arc on the rim and a fine tether to the knob
  if (on && m > .05) {
    const span = .3 + .9 * m;
    ctx.beginPath(); ctx.arc(cx, cy, JR, da - span / 2, da + span / 2);   // its glow (was shadowBlur 12): three faint widths
    for (const [w, al] of [[13, .05], [8.5, .08], [5, .14]]) { ctx.strokeStyle = rgba(col, al); ctx.lineWidth = w; ctx.stroke(); }
    ctx.strokeStyle = rgba(pale, .95); ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(cx, cy, JR, da - span / 2, da + span / 2); ctx.stroke();
    ctx.strokeStyle = rgba(pale, .35); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + st.dx, cy + st.dy); ctx.stroke();
  }
  // knob: a glowing lens while held; a hollow ring at rest
  const kx = cx + st.dx, ky = cy + st.dy, kr = JR * .36;
  if (on) {
    const gs = knobGlow(col, Math.round(kr)), gr = Math.round(kr) + 16; ctx.drawImage(gs, kx - gr, ky - gr, gr * 2, gr * 2);
    const kg = ctx.createRadialGradient(kx - kr * .3, ky - kr * .3, kr * .1, kx, ky, kr);
    kg.addColorStop(0, 'rgba(255,255,255,.98)'); kg.addColorStop(1, rgba(mix(col, [255, 255, 255], .35), .9));
    ctx.fillStyle = kg; ctx.beginPath(); ctx.arc(kx, ky, kr, 0, TAU); ctx.fill();
  } else {
    ctx.fillStyle = 'rgba(255,255,255,.07)'; ctx.beginPath(); ctx.arc(kx, ky, kr, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.55)'; ctx.lineWidth = 1.2; ctx.stroke();
  }
  // the glyph on the knob: four small arrowheads to move, a reticle to aim
  ctx.strokeStyle = on ? 'rgba(0,0,0,.5)' : 'rgba(255,255,255,.7)'; ctx.lineWidth = 1.3; const q = kr * .46;
  ctx.beginPath();
  if (icon === 'aim') {
    ctx.moveTo(kx + q * .7, ky); ctx.arc(kx, ky, q * .7, 0, TAU);
    for (let k = 0; k < 4; k++) { const a = k * PI / 2; ctx.moveTo(kx + Math.cos(a) * q * .35, ky + Math.sin(a) * q * .35); ctx.lineTo(kx + Math.cos(a) * q * 1.25, ky + Math.sin(a) * q * 1.25); }
  } else {
    for (let k = 0; k < 4; k++) { const a = k * PI / 2, tx = kx + Math.cos(a) * q * 1.3, ty = ky + Math.sin(a) * q * 1.3; for (const s2 of [-1, 1]) { ctx.moveTo(tx, ty); ctx.lineTo(tx - Math.cos(a + s2 * .7) * q * .55, ty - Math.sin(a + s2 * .7) * q * .55); } }
  }
  ctx.stroke();
  if (icon === 'aim' && on) { ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.beginPath(); ctx.arc(kx, ky, 1.6, 0, TAU); ctx.fill(); }
  ctx.restore();
}
// one thumb: dash lives on the move stick: an outer ring that is lit when ready and fills back in while it recharges
function thumbDash(c) {
  const on = ms.id !== null, cx = on ? ms.cx : mH(), cy = on ? ms.cy : JY, rr = JR * 1.2, ready = !P || P.dash <= 0, pale = mix(c, [255, 255, 255], .5);
  ctx.save(); ctx.lineCap = 'round';
  if (ready) { ctx.shadowColor = rgba(c, 1); ctx.shadowBlur = 8; }
  ctx.strokeStyle = ready ? rgba(pale, .55) : 'rgba(255,255,255,.12)'; ctx.lineWidth = ready ? 1.6 : 1;
  ctx.setLineDash(ready ? [] : [2, 5]); ctx.beginPath(); ctx.arc(cx, cy, rr, 0, TAU); ctx.stroke(); ctx.setLineDash([]); ctx.shadowBlur = 0;
  if (P && P.dash > 0) { ctx.strokeStyle = rgba(pale, .8); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, rr, -PI / 2, -PI / 2 + TAU * (1 - P.dash / (1.4 * (.7 ** mu('reflex'))))); ctx.stroke(); }
  if (!pad.active && !on) { ctx.textBaseline = 'middle'; caption('TAP · DASH', cx, cy + rr + 12, ready ? .42 : .2, 7); }
  ctx.restore();
}
const ctlA = { m: 1, a: 1 };   // how solid the move stick and the aim cluster are drawn (they thin out over the apex)
function keyGlyph(x, y, label) {   // (HS: these are read from desk distance, like the HUD)
  ctx.save(); ctx.globalCompositeOperation = 'source-over'; ctx.font = `500 ${8 * HS}px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const w = Math.max(16 * HS, ctx.measureText(label).width + 10 * HS), h = 14 * HS;
  ctx.strokeStyle = 'rgba(255,255,255,.5)'; ctx.lineWidth = 1; ctx.strokeRect(Math.round(x - w / 2) + .5, Math.round(y - h / 2) + .5, w, h);
  ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.fillText(label, x, y + .5);
  ctx.restore();
}
function drawControls() {
  if (hudK !== 1) {   // (inside hud(): step back out to real pixels)
    const k = hudK, w = W, h = H, vs = VS; hudK = 1; W = HR.W; H = HR.H; VS = HR.VS; ctx.save(); ctx.scale(1 / k, 1 / k);
    try { drawControls(); } finally { ctx.restore(); W = w; H = h; VS = vs; hudK = k; }
    return;
  }
  ctx.save(); ctx.globalCompositeOperation = 'source-over';
  const c = TIERS[tier].col, sticks = sticksOn();
  placeBtns();
  { // a stick or button lying over the apex, or over you, thins out, so what is under it reads through
    const bs = boss && state === 'play' ? toScr(boss.x, boss.y) : null, br = boss ? boss.r * VS * .92 : 0;
    const ps = P && state === 'play' && !zoom ? toScr(P.x, P.y) : null, pr = P ? P.r * VS * .8 : 0;
    const over = (x, y, r) => (!!bs && Math.hypot(bs[0] - x, bs[1] - y) < r + br) || (!!ps && Math.hypot(ps[0] - x, ps[1] - y) < r + pr);
    const mo = sticks && over(ms.id !== null ? ms.cx : mH(), ms.id !== null ? ms.cy : JY, JR * 1.2) || (SET.thumb && over(BX, BY, DR * 1.3));
    const ao = (sticks && !SET.thumb && over(as.id !== null ? as.cx : aH(), as.id !== null ? as.cy : JY, JR * 1.2)) || (!SET.thumb && (over(DX, DY, DR * 1.3) || over(BX, BY, DR * 1.3)));
    ctlA.m += ((mo ? .3 : 1) - ctlA.m) * .14; ctlA.a += ((ao ? .3 : 1) - ctlA.a) * .14;
  }
  if (sticks) {
    ctx.globalAlpha = ctlA.m; drawStickUI(ms, mH(), mix(c, [255, 255, 255], .45), 'move');
    if (SET.thumb) thumbDash(c);
    else { ctx.globalAlpha = ctlA.a; drawStickUI(as, aH(), blasterT > 0 ? BOOSTS.blaster.col : c, 'aim'); }
  } else if (pad.active) { padGlyph(DX, DY - DR - 12, 'A'); padGlyph(BX, BY - DR - 12, 'X'); }
  else { if (!SET.thumb) keyGlyph(DX, DY - DR - 6 - 7 * HS, 'SPACE'); keyGlyph(BX, BY - DR - 6 - 7 * HS, 'E'); }   // keyboard and mouse
  ctx.globalAlpha = SET.thumb ? ctlA.m : ctlA.a;
  // BOOST: the stored power-up turning in its ring, with the queue as pips; an empty slot otherwise
  if (P && inv.length) {
    const B = BOOSTS[inv[0]], pul = 1 + .08 * Math.sin(T * 6) + usePulse * .4, bp = mix(B.col, [255, 255, 255], .4);
    const g = ctx.createRadialGradient(BX, BY, 0, BX, BY, DR * 1.4);
    g.addColorStop(0, rgba(B.col, .3)); g.addColorStop(1, rgba(B.col, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(BX, BY, DR * 1.4, 0, TAU); ctx.fill();
    ctx.shadowColor = rgba(B.col, 1); ctx.shadowBlur = 12;
    ctx.strokeStyle = rgba(bp, 1); ctx.lineWidth = 1.6; ctx.beginPath(); ctx.arc(BX, BY, DR * pul, 0, TAU); ctx.stroke(); ctx.shadowBlur = 0;
    ctx.globalCompositeOperation = 'lighter'; R.LW = 1; A = 1;
    drawMesh(MESH[B.mesh], BX, BY, DR * (B.mesh === 'skin' ? .4 : .5), mat(T * 1.6, T * 1.2, 0), B.col, 1, 1.4, .4);
    ctx.globalCompositeOperation = 'source-over';
    for (let i = 0; i < inv.length; i++) {
      const a = (SET.swap ? 0 : PI) - .45 + i * .45, px = BX + Math.cos(a) * (DR + 8), py = BY + Math.sin(a) * (DR + 8);
      ctx.fillStyle = rgba(BOOSTS[inv[i]].col, i ? .7 : 1); ctx.beginPath(); ctx.arc(px, py, i ? 2.5 : 3.2, 0, TAU); ctx.fill();
    }
  } else {
    const g = ctx.createRadialGradient(BX, BY, DR * .2, BX, BY, DR * 1.2);
    g.addColorStop(0, 'rgba(0,0,0,.18)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(BX, BY, DR * 1.2, 0, TAU); ctx.fill();
    ctx.setLineDash([2.5, 4]); ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(BX, BY, DR, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(255,255,255,.25)'; ctx.beginPath(); ctx.arc(BX, BY, 2, 0, TAU); ctx.fill();
  }
  // DASH: two chevrons; a ring fills back in while it recharges
  if (!SET.thumb) {
    const ready = !P || P.dash <= 0, pale = mix(c, [255, 255, 255], .5);
    const g = ctx.createRadialGradient(DX, DY, DR * .2, DX, DY, DR * 1.2);
    g.addColorStop(0, ready ? rgba(c, .14) : 'rgba(0,0,0,.18)'); g.addColorStop(1, ready ? rgba(c, 0) : 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(DX, DY, DR * 1.2, 0, TAU); ctx.fill();
    ctx.strokeStyle = ready ? rgba(pale, .6) : 'rgba(255,255,255,.16)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(DX, DY, DR, 0, TAU); ctx.stroke();
    if (P && P.dash > 0) { ctx.strokeStyle = rgba(pale, .85); ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(DX, DY, DR, -PI / 2, -PI / 2 + TAU * (1 - P.dash / 1.4)); ctx.stroke(); }
    ctx.save(); if (ready) { ctx.shadowColor = rgba(c, 1); ctx.shadowBlur = 10; }
    ctx.strokeStyle = ready ? rgba(pale, .95) : 'rgba(255,255,255,.25)'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    const s = DR * .26;
    ctx.beginPath(); ctx.moveTo(DX - s * 1.3, DY - s); ctx.lineTo(DX - s * .3, DY); ctx.lineTo(DX - s * 1.3, DY + s); ctx.moveTo(DX + s * .1, DY - s); ctx.lineTo(DX + s * 1.1, DY); ctx.lineTo(DX + s * .1, DY + s); ctx.stroke();
    ctx.restore();
  }
  // small captions under the two buttons
  if (!pad.active) {   // captions on the outer side of each button, away from the stick
    const ax = SET.thumb ? mH() : aH(), lab = (t, x, y, a) => { if (!sticks) { caption(t, x, y + DR + 6 + 6 * HS, a, 7 * HS); return; } const dx = x - ax, dy = y - JY, l = Math.hypot(dx, dy) || 1; caption(t, x + dx / l * (DR + 11), y + dy / l * (DR + 11), a, 7); };
    ctx.textBaseline = 'middle'; if (!SET.thumb) lab('DASH', DX, DY, .38); lab('BOOST', BX, BY, inv.length ? .55 : .28);
  }
  ctx.restore();
}
// ------------------------------------------------------------------ specimen book
// A grid of every species seen or caught (caught ones lit and named, seen ones a faint ghost),
// paged so it works with touch, keys and a controller. Tap one for its page.
const PLAN_WORD = { radial: 'BLOOM', swimmer: 'SWIMMER', branch: 'BRANCHING STAR', jelly: 'JELLY', sphere: 'SPHERE' };
const GOLD = [255, 222, 140];
function bookLayout() {
  const list = bookList(book), top = LAND ? 92 : 134, bot = LAND ? 58 : 100;
  const cw = LAND ? clamp(H / 4.2, 104, 168) : W < 520 ? (W - 24) / 3 : 150;
  const cols = Math.max(2, Math.min(8, Math.floor((W - 24) / cw))), ch = Math.round(LAND ? cw : cw * 1.18);
  const rows = Math.max(1, Math.floor((H - top - bot) / ch)), per = cols * rows, pages = Math.max(1, Math.ceil(list.length / per));
  bookPage = clamp(bookPage, 0, pages - 1);
  const x0 = W / 2 - cols * cw / 2;
  const items = list.slice(bookPage * per, bookPage * per + per).map((e, i) => ({ e, idx: bookPage * per + i, x: x0 + (i % cols) * cw, y: top + (i / cols | 0) * ch }));
  return { list, top, bot, cw, ch, cols, rows, per, pages, items };
}
function bookWorld() {
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; R.LW = R.PXK; A = 1;
  if (state === 'book') {
    const L = bookLayout();
    for (const { e, idx, x, y } of L.items) {
      const cx = x + L.cw / 2, cy = y + L.ch * (LAND ? .4 : .42), r = L.cw * (LAND ? .21 : .27);
      if (e.caught) drawSpecies(e.g, cx, cy, r, T + idx * 1.3, -PI / 2 + Math.sin(T * .3 + idx) * .5, idx);
      else drawSpecies(e.g, cx, cy, r, T * .5 + idx * 1.3, -PI / 2, idx, .22, COL.wht, .85);
    }
  } else {
    const L = specLayout(), e = L.e;
    if (e) {
      const g = ctx.createRadialGradient(L.x, L.y, 0, L.x, L.y, L.r * 2);
      g.addColorStop(0, rgba(e.g.col, e.caught ? .12 : .04)); g.addColorStop(1, rgba(e.g.col, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(L.x, L.y, L.r * 2, 0, TAU); ctx.fill();
      if (e.caught) drawSpecies(e.g, L.x, L.y, L.r, T, -PI / 2 + Math.sin(T * .25) * .6, 1);
      else drawSpecies(e.g, L.x, L.y, L.r, T * .5, -PI / 2, 1, .25, COL.wht, .85);
    }
  }
  ctx.restore();
}
// the shared bottom row: previous, back, next
function bookNav(y, prev, next, hasPrev, hasNext, back) {
  const o = { w: 64, size: 24, gap: 0, col: COL.wht }, gap = LAND ? 120 : 108;
  btn('‹', W / 2 - gap, y - 5, prev, { ...o, dim: !hasPrev });
  btn('BACK', W / 2, y, back, { w: 150, size: 12, gap: 0, col: COL.wht });
  btn('›', W / 2 + gap, y - 5, next, { ...o, dim: !hasNext });
}
// a species' scale: a generated one may be gone (another run grew other scales), so its genome keeps the name
const tierOf = g => g.ti < NT || !g.sn ? TIERS[Math.min(g.ti, NT - 1)] : { name: g.sn, col: g.sc, scale: g.sl };
function renderBook() {
  const L = bookLayout(), st = bookStats(book), tY = LAND ? 26 : 46;
  title('SPECIES', tY, LAND ? 26 : 32, COL.wht);
  ctx.textBaseline = 'middle';
  caption(`${st.caught} CAUGHT  ·  ${st.seen - st.caught} SEEN${st.rare ? `  ·  ${st.rare} RARE` : ''}`, W / 2, tY + (LAND ? 22 : 28), .55, 9);
  // per scale: a tick in the scale's colour, lit by how many are caught there
  const per = TIERS.slice(0, NT).map((_, i) => book.list.filter(e => e.caught && e.g.ti === i).length), sw = Math.min(30, (W - 32) / NT), sx = W / 2 - NT * sw / 2, sy = tY + (LAND ? 40 : 54);
  ctx.font = `700 8px ${SANS}`; ctx.textAlign = 'center';
  per.forEach((n, i) => {
    ctx.fillStyle = rgba(TIERS[i].col, n ? 1 : .18); ctx.fillRect(sx + i * sw + 3, sy, sw - 6, n ? 4 : 2);
    ctx.fillStyle = n ? 'rgba(255,255,255,.8)' : 'rgba(255,255,255,.2)'; ctx.fillText(n ? String(n) : '·', sx + i * sw + sw / 2, sy + 13);
  });
  if (!L.list.length) {
    const y = H * .45;
    caption('NO SPECIES YET', W / 2, y - 22, .85, 12);
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.font = `500 12px ${SANS}`; ctx.textAlign = 'center';
    ctx.fillText('From loop 2 on, every scale grows new species.', W / 2, y + 6);
    ctx.fillText('Eat one to catch it. Catch all three in a scale for a prize.', W / 2, y + 26);
  }
  for (const { e, idx, x, y } of L.items) {
    const sel = focus === ui.length, w = L.cw - 6, h = L.ch - 6, x1 = x + 3, y1 = y + 3;
    ctx.fillStyle = sel ? 'rgba(255,255,255,.08)' : 'rgba(255,255,255,.025)'; ctx.fillRect(x1, y1, w, h);
    if (sel) { ctx.fillStyle = '#fff'; ctx.fillRect(x1, y1 + h - 2, w, 2); }
    if (e.caught && e.g.rare) { ctx.strokeStyle = rgba(GOLD, .7); ctx.lineWidth = 1; ctx.strokeRect(x1 + .5, y1 + .5, w - 1, h - 1); }
    ctx.fillStyle = rgba(tierOf(e.g).col, e.caught ? .9 : .3); ctx.fillRect(x1, y1, 3, 14);
    caption(tierOf(e.g).name + (e.loop > 2 ? ` ${e.loop}×` : ''), x1 + 8, y1 + 9, e.caught ? .45 : .2, 7, 'left');
    if (e.caught && e.g.rare) { ctx.fillStyle = rgba(GOLD, 1); ctx.font = `500 7px ${SANS}`; ctx.textAlign = 'right'; ctx.fillText('RARE', x1 + w - 6, y1 + 9); }
    const [gen, ep] = e.g.name.split(' '), ny = y1 + h - (LAND ? 24 : 28);
    ctx.textAlign = 'center';
    if (e.caught) {
      ctx.fillStyle = '#fff'; ctx.font = `500 ${LAND ? 9 : 10}px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '1.5px';
      ctx.fillText(gen, x1 + w / 2, ny);
      ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.font = `600 ${LAND ? 8 : 9}px ${SANS}`; ctx.fillText(ep, x1 + w / 2, ny + 13);
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
    } else caption('? ? ?', x1 + w / 2, ny + 6, .25, 9);
    ui.push({ x: x1, y: y1, w, h, act: () => { specimen = idx; go('specimen'); focus = 1; } });
  }
  const fy = H - L.bot + (LAND ? 10 : 30);
  if (L.pages > 1) caption(`PAGE ${bookPage + 1} / ${L.pages}`, W / 2, fy - 12, .4, 8);
  bookNav(fy, () => { bookPage = Math.max(0, bookPage - 1); focus = 0; }, () => { bookPage = Math.min(L.pages - 1, bookPage + 1); focus = 0; }, bookPage > 0, bookPage < L.pages - 1, () => go(menuFrom));
}
function specLayout() {
  const list = bookList(book); specimen = clamp(specimen, 0, Math.max(0, list.length - 1));
  const r = LAND ? Math.min(H * .27, W * .17) : Math.min(W * .3, H * .2);
  return { list, e: list[specimen], r, x: LAND ? W * .34 : W / 2, y: LAND ? H * .46 : H * .34 };
}
function renderSpecimen() {
  const L = specLayout(), e = L.e; if (!e) { go('book'); return; }
  const g = e.g, tx = LAND ? W * .68 : W / 2, ty = LAND ? L.y - 40 : H * .34 + L.r * 1.45 + 24;
  ctx.textBaseline = 'middle';
  if (e.caught && g.rare) tag('RARE', tx, ty - 34, 9);
  ctx.save(); ctx.textAlign = 'center'; ctx.font = `300 ${Math.min(LAND ? 26 : 28, W * .062)}px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '4px';
  ctx.fillStyle = rgba(e.caught ? g.col : COL.wht, e.caught ? 1 : .4); ctx.fillText(e.caught ? g.name : '? ? ?', tx + 2, ty); ctx.restore();
  const lines = [
    `${tierOf(g).name}  ·  ${tierOf(g).scale}  ·  LOOP ${e.loop}`,
    `${PLAN_WORD[g.plan]}  ·  ${g.limb.toUpperCase()} LIMBS${g.sats ? '  ·  SILICA' : ''}`,
    e.caught ? `CAUGHT  ${new Date(e.caught).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase()}` : 'SEEN  ·  EAT ONE TO CATCH IT',
  ];
  lines.forEach((t, i) => caption(t, tx, ty + 30 + i * 20, i === 2 && !e.caught ? .35 : .6, 9));
  caption(`${specimen + 1} / ${L.list.length}`, tx, ty + 30 + lines.length * 20 + 8, .3, 8);
  const fy = H - (LAND ? 48 : 70);
  bookNav(fy, () => { specimen = Math.max(0, specimen - 1); }, () => { specimen = Math.min(L.list.length - 1, specimen + 1); }, specimen > 0, specimen < L.list.length - 1,
    () => { bookPage = Math.floor(specimen / bookLayout().per); go('book'); });
}

// ------------------------------------------------------------------ menus
let ui = [], focus = 0, inGameMenu = false, menuFrom = 'title';
function pause() { if (state !== 'play') return; state = 'paused'; inGameMenu = true; focus = 0; js_release(); }
function js_release() { ms.id = as.id = null; ms.dx = ms.dy = as.dx = as.dy = 0; mouseFire = false; }
function go(st) { state = st; focus = 0; }
// the run card ignores input for a moment, so a thumb still tapping from play doesn't skip it
const cardLock = () => state === 'over' && runCard && performance.now() - runCard.wall < 800;
function uiTap(x, y) { if (cardLock() || finaleTap()) return; for (const b of ui) if (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) { Mus.init(); b.act(); return; } }
function menuKey(k) {
  if (finaleTap()) return;   // (any key skips the ending ahead)
  const n = ui.length; if (!n || cardLock()) return;
  if (k === 'arrowdown' || k === 's' || k === 'arrowright' || k === 'd') focus = (focus + 1) % n;
  else if (k === 'arrowup' || k === 'w' || k === 'arrowleft' || k === 'a') focus = (focus - 1 + n) % n;
  else if (k === 'enter' || k === ' ') { Mus.init(); ui[focus] && ui[focus].act(); flushShare(); }
  else if (k === 'escape') { if (state === 'paused') { state = 'play'; } else if (state === 'settings' || state === 'levels' || state === 'howto' || state === 'book') go(menuFrom); else if (state === 'specimen') go('book'); else if (state === 'over') go('title'); }
}
function btn(label, cx, y, act, opts = {}) {
  const i = ui.length, sel = focus === i, size = (opts.size || 15) * (opts.size ? 1 : UIS), sp = Math.round(size * .26);
  ctx.font = `500 ${size}px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = `${sp}px`;
  const tw = ctx.measureText(label).width, w = Math.max(opts.w || 0, tw + 40), h = size + (opts.pad ?? 26), x = cx - w / 2;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = opts.dim ? 'rgba(255,255,255,.2)' : sel ? '#fff' : 'rgba(255,255,255,.6)';
  ctx.fillText(label, cx + sp / 2, y + h / 2 + 1);
  if (sel && !opts.dim) {   // specimen style: an arrow points at the chosen item
    const c = opts.col || menuCol(); ctx.letterSpacing !== undefined && (ctx.letterSpacing = '0px');
    ctx.strokeStyle = rgba(mix(c, [255, 255, 255], .25), 1); ctx.lineWidth = 1.4; ctx.lineCap = 'round';
    const ax = cx - tw / 2 - 14, ay = y + h / 2 + .5; ctx.beginPath(); ctx.moveTo(ax - 13, ay); ctx.lineTo(ax, ay); ctx.moveTo(ax - 4, ay - 4); ctx.lineTo(ax, ay); ctx.lineTo(ax - 4, ay + 4); ctx.stroke();
  }
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
  ui.push({ x, y, w, h, act: opts.dim ? () => {} : act });
  return y + h + (opts.gap ?? (LAND ? 2 : 6));
}
function title(text, y, size, col = menuCol(), opts = {}) {
  ctx.save();
  const sp = Math.round(size * .3);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `300 ${size}px ${SANS}`;
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = `${sp}px`;
  const x = (opts.x ?? W / 2) + sp / 2;
  ctx.shadowColor = rgba(col, .55); ctx.shadowBlur = size * .5;   // a soft glow in the scale's colour
  ctx.fillStyle = '#fff'; ctx.fillText(text, x, y);
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
  ctx.restore();
}
// the one-line pitch under the logo: caps, letter-spaced; splits in two when it doesn't fit
const VERBS = [['EAT', [255, 74, 58]], ['FIGHT', [255, 160, 64]], ['GROW', [77, 255, 122]], ['HUNT', [90, 140, 255]]];
function tagline(y, cx = W / 2) {
  ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.font = `500 10px ${SANS}`; const sp = 1.6; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = `${sp}px`;
  const gap = 15, dot = 13, ws = VERBS.map(([t]) => ctx.measureText(t).width), tot = ws.reduce((a, b) => a + b, 0) + VERBS.length * dot + gap * (VERBS.length - 1);
  let x = cx - tot / 2;
  VERBS.forEach(([t, c], i) => {
    ctx.shadowColor = rgba(c, 1); ctx.shadowBlur = 8; ctx.fillStyle = rgba(c, 1); ctx.beginPath(); ctx.arc(x + 3, y, 3, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = 'rgba(255,255,255,.88)'; ctx.fillText(t, x + dot, y + .5);
    x += dot + ws[i] + gap;
  });
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
  ctx.restore();
}
// the title as one stack: the hero, the wordmark, the verbs, the list. Phone: centred top to bottom;
// sideways and desktop: the hero on the left, the text column on the right
const canContinue = run => run && (run.tier > 0 || run.loop > 1 || run.score > 0 || run.lives < LIVES);
function titleLayout() {
  const run = loadRun(), n = canContinue(run) ? 8 : 7;
  if (LAND) {
    const s = Math.min(H * .33, W * .2), ws = Math.min(66, H * .1, W * .055), size = clamp(Math.round(H * .017), 12, 16), pad = H < 480 ? 20 : 26, itemH = size + pad;
    const wordY = H / 2 - (ws + 20 + 34 + n * itemH) / 2 + ws / 2, tagY = wordY + ws * .5 + 22;
    return { run, px: W * .3, py: H * .5, s, tx: W * .68, ws, size, pad, wordY, tagY, menuY: tagY + 30, land: true, capY: H * .5 + s * 1.02 };
  }
  const s = Math.min(W * .3, H * .14), ws = Math.min(44, W * .105), size = 13, pad = 26, itemH = size + pad;
  const cap = 34;   // upright, the hero's readout gets its own line between the plate and the wordmark
  const stack = 2 * s + 26 + cap + ws + 22 + 36 + n * itemH, top = Math.max(36, (H - stack) / 2 + H * .02);
  const py = top + s, wordY = py + s + 26 + cap + ws / 2, tagY = wordY + ws * .5 + 22;
  return { run, px: W / 2, py, s, tx: W / 2, ws, size, pad, wordY, tagY, menuY: tagY + 32, land: false, capY: py + s + 8 };
}
// the DAILY item: today's date, or where today's run got to
function dailyLabel() {
  const d = today(), r = loadDailyRun(d), T2 = r && TIERS[r.tier];
  return r ? `DAILY · ${T2 ? T2.name : 'BEYOND'}${r.loop > 1 && T2 ? ' ' + r.loop + '×' : ''}` : `DAILY · ${d.label}`;
}
// bottom left of the title, opposite BEST: today's best and the streak, once there are any
function dailyCorner() {
  const st = dailyStats(); if (!st.best && !st.streak) return;
  const parts = []; if (st.best) parts.push(`TODAY ${st.best}`); if (st.streak) parts.push(`STREAK ${st.streak}`);
  ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.font = `600 10px ${MONO}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(parts.join('  ·  '), 16, H - 18);
}
// the title wears the colour of the scale on its plate (src/title.js); the other menus cycle through them
const menuCol = () => (state === 'title' || !inGameMenu) && state !== 'paused' ? TIERS[state === 'title' ? heroScale(T) : Math.floor(T / 5) % NT].col : TIERS[tier].col;
// behind the menus (world surface): on the title the POWERS OF TEN dust and plate (src/title.js); behind the
// other menus, drifting dust in the scale's tint and one faint form cycling through the scales
function menuWorld() {
  const ci = Math.floor(T / 5) % NT, u = (T % 5) / 5, TI = TIERS[ci], nx = (ci + 1) % NT;
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; R.LW = R.PXK; A = 1;
  if (state === 'title') { const TL = titleLayout(); drawDust(ctx, TL, T, W, H); drawHero(ctx, TL, T); ctx.restore(); return; }
  // parallax dust in the level's tint
  for (let i = 0; i < 140; i++) {
    const z = (i % 7) / 7, sp = 4 + z * 14;
    const x = ((i * 137.5 + T * sp) % (W + 40)) - 20, y = ((i * 89.3 + Math.sin(T * .3 + i) * 6) % H);
    ctx.fillStyle = rgba(mix(TI.col, [255, 255, 255], .35), .08 + z * .3); ctx.fillRect(x, y, 1 + z * 1.8, 1 + z * 1.8);
  }
  // the form for this scale, large and slow; at the end it swells and the next one grows in
  const fx = W / 2, R2 = Math.min(W, H) * .27, cy = H * .36, k = u > .78 ? ease((u - .78) / .22) : 0;
  const glow = ctx.createRadialGradient(fx, cy, 0, fx, cy, R2 * 2.2);
  glow.addColorStop(0, rgba(TI.col, .12)); glow.addColorStop(1, rgba(TI.col, 0));
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(fx, cy, R2 * 2.2, 0, TAU); ctx.fill();
  const fa = .2;   // behind a menu's list it stays faint, so the text reads
  drawForm(FORMS[ci], fx, cy, R2 * (1 + k * 1.6), T * .6, -PI / 2 + T * .25, ci, fa * (1 - k));
  if (k > 0) drawForm(FORMS[nx], fx, cy, R2 * (.25 + .75 * k), T * .6, -PI / 2 + T * .25, nx, fa * k);
  ctx.restore();
}
// ---- run card (game over): a portrait of the creature you became (lineage, 2026-12-02), wearing what you ate,
// its name, the scales you passed (the 14 forms, reached ones lit), the lineage strip of every species that left a
// trait, then time, score, best. Sideways and desktop: portrait left, the rest in a column on the right.
// Phones upright: portrait on top, the forms in two rows of 7.
function cardLayout() {
  const wide = LAND || W >= 640;
  if (wide) {
    const pr = Math.min(H * .175, W * .11), cx = W * .69, span = Math.min(W * .54, 560), per = NT, cell = span / per, fr = Math.min(cell * .3, 13);
    const fy0 = H * .27, forms = Array.from({ length: NT }, (_, i) => ({ x: cx - span / 2 + cell * (i + .5), y: fy0, r: fr }));
    return { wide, px: W * .26, py: H * .43, pr, cx, span, per, rows: 1, cell, forms, titleY: H * .11, reachY: fy0 + fr + 18,
      linY: H * .5, statsY: H * .69, btnY: H * .88 };
  }
  const pr = Math.min(W * .16, H * .08), span = Math.min(W - 40, 400), per = 7, cell = span / per, fr = Math.min(cell * .3, 16), rowH = cell * 1.05, fy0 = H * .47;
  const forms = Array.from({ length: NT }, (_, i) => ({ x: W / 2 - span / 2 + cell * (i % per + .5), y: fy0 + ((i / per) | 0) * rowH, r: fr }));
  return { wide, px: W / 2, py: H * .225, pr, cx: W / 2, span, per, rows: 2, cell, forms, titleY: H * .055, reachY: fy0 + rowH + fr + 22,
    linY: H * .655, statsY: H * .75, btnY: H * .86 };
}
const reached = i => runCard.loop > 1 || (i <= runCard.tier && (!runCard.sprint || i >= runCard.sprint.from));   // (a sprint lights only its own scales)
// the species behind a trait (kept in memory; after Continue, from the specimen book, which stores every genome)
const trGenome = tr => tr.g || (entryOf(book, tr) || {}).g || null;
function linStrip(L, rc) {   // the lineage strip: one icon per species that left a trait, the ones still worn lit
  const log = rc.lin.log, n = Math.min(log.length, L.wide ? 14 : 9), step = Math.min(L.span / Math.max(n, 1), L.wide ? 38 : 40), r = Math.min(step * .34, 12);
  return log.slice(-n).map((tr, i) => ({ tr, x: L.cx - (n - 1) * step / 2 + i * step, y: L.linY, r, worn: rc.lin.traits.includes(tr) }));
}
function runCardWorld() {
  const L = cardLayout(), rc = runCard, age = T - rc.t0, TI = TIERS[rc.tier];
  ctx.save(); ctx.globalCompositeOperation = 'lighter'; ctx.lineCap = 'round'; R.LW = R.PXK; A = 1;
  for (let i = 0; i < 120; i++) {   // slow dust in the last scale's tint
    const z = (i % 7) / 7, x = ((i * 137.5 + T * (3 + z * 9)) % (W + 40)) - 20, y = (i * 89.3) % H;
    ctx.fillStyle = rgba(mix(TI.col, COL.wht, .35), .06 + z * .22); ctx.fillRect(x, y, 1 + z * 1.6, 1 + z * 1.6);
  }
  // the portrait: you, large, wearing your lineage; the traits grow back one by one as the card opens
  if (!rc.pt) rc.pt = rc.lin.traits.map((tr, i) => Object.assign({}, tr, { born: rc.t0 + .7 + i * .28 }));
  const pin = ease(clamp(age / .7, 0, 1)), pr = L.pr * (.85 + .15 * pin), ph = -PI / 2 + .35 * Math.sin(T * .35);
  const gl = ctx.createRadialGradient(L.px, L.py, 0, L.px, L.py, pr * 2.6);
  gl.addColorStop(0, rgba(TI.col, .2 * pin)); gl.addColorStop(1, rgba(TI.col, 0));
  ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(L.px, L.py, pr * 2.6, 0, TAU); ctx.fill();
  ctx.strokeStyle = rgba(COL.wht, .14 * pin); ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(L.px, L.py, pr * 1.9, 0, TAU); ctx.stroke();   // the specimen plate
  for (let k = 0; k < 4; k++) { const a = k * PI / 2 + PI / 4, c = Math.cos(a), s = Math.sin(a); ctx.beginPath(); ctx.moveTo(L.px + c * pr * 1.8, L.py + s * pr * 1.8); ctx.lineTo(L.px + c * pr * 2.05, L.py + s * pr * 2.05); ctx.stroke(); }
  asHero(rc.tier, () => drawForm(FORMS[rc.tier], L.px, L.py, pr, T * .6, ph, 0, pin));
  R.LW = R.PXK; drawTraits(rc.pt, L.px, L.py, pr, T * .6, ph, pin, T);
  // the track through each row; the part you travelled is brighter
  for (let r = 0; r < L.rows; r++) {
    const a = L.forms[r * L.per], b = L.forms[Math.min(NT, (r + 1) * L.per) - 1];
    ctx.strokeStyle = rgba(COL.wht, .1); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    let last = -1; for (let i = r * L.per; i < Math.min(NT, (r + 1) * L.per); i++) if (reached(i)) last = i;
    if (last >= r * L.per) { const e = L.forms[last], k = clamp((age - .2) / (.06 * NT), 0, 1); ctx.strokeStyle = rgba(COL.wht, .4); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(lerp(a.x, e.x, k), e.y); ctx.stroke(); }
  }
  L.forms.forEach((f, i) => {
    const on = reached(i) ? clamp((age - .25 - i * .06) / .3, 0, 1) : 0;
    if (on > 0) {
      const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 2.4);
      g.addColorStop(0, rgba(TIERS[i].col, .22 * on)); g.addColorStop(1, rgba(TIERS[i].col, 0));
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 2.4, 0, TAU); ctx.fill();
    }
    drawForm(FORMS[i], f.x, f.y, f.r * (on > 0 ? 1 : .8), T * .6, -PI / 2, i, on > 0 ? lerp(.1, 1, on) : .1);
  });
  // where the run ended
  const e = L.forms[Math.min(rc.tier, NT - 1)], k = clamp((age - .25 - Math.min(rc.tier, NT - 1) * .06 - .3) / .4, 0, 1);   // past GALAXY: the ring sits on the last one
  if (k > 0) { ctx.strokeStyle = rgba(COL.wht, (.55 + .25 * Math.sin(T * 3)) * k); ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(e.x, e.y, e.r * (1.5 + .3 * (1 - k)), 0, TAU); ctx.stroke(); }
  // the lineage strip
  linStrip(L, rc).forEach((c, i) => {
    const on = clamp((age - .7 - i * .08) / .3, 0, 1), g = trGenome(c.tr); if (on <= 0) return;
    if (g) drawSpecies(g, c.x, c.y, c.r, T * .6, -PI / 2, i, on * (c.worn ? 1 : .35));
    else { ctx.fillStyle = rgba(c.tr.col, .8 * on); ctx.beginPath(); ctx.arc(c.x, c.y, 3, 0, TAU); ctx.fill(); }
  });
  ctx.restore();
}
function renderRunCard() {
  const L = cardLayout(), rc = runCard, TI = TIERS[rc.tier], cx = L.cx, age = T - rc.t0, lin = rc.lin;
  title(rc.sprint ? (rc.clear ? 'SPRINT CLEAR' : 'SPRINT OVER') : 'RUN OVER', L.titleY, Math.min(L.wide ? 34 : 40, W * .09) * UIS, TI.col, { x: cx });
  ctx.textBaseline = 'middle';
  // the portrait's label: its name, and what it was when the run ended
  const na = clamp((age - .5) / .5, 0, 1), ny = L.py + L.pr * 1.9 + (L.wide ? 22 : 18);
  ctx.save(); ctx.globalAlpha = na; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = `italic 300 ${L.wide ? 17 : 15}px ${SANS}`;
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '2px';
  ctx.fillText(rc.name, L.px + 1, ny); if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
  caption(lin.traits.length ? `${TI.name}  ·  ${lin.traits.length} TRAIT${lin.traits.length > 1 ? 'S' : ''} WORN` : `${TI.name}  ·  NOTHING WORN`, L.px, ny + 20, .45, 9);
  ctx.restore();
  if (rc.daily) caption(`DAILY  #${rc.daily.n}  ·  ${rc.daily.long}`, cx, L.titleY + (LAND ? 30 : 36) * UIS, .55, LAND ? 9 : 10);
  if (rc.sprint) caption(`SPRINT  #${rc.sprint.n}  ·  ${TIERS[rc.sprint.from].name} TO ${TIERS[rc.sprint.to - 1].name}  ·  ${Math.min(SPRINT_N, rc.tier - rc.sprint.from + (rc.clear ? 1 : 0))} OF ${SPRINT_N}`, cx, L.titleY + (LAND ? 30 : 36) * UIS, .55, LAND ? 9 : 10);
  const bestL = rc.daily || rc.sprint ? 'TODAY' : 'BEST';
  caption(`REACHED  ${TI.name}  ·  ${TI.scale}${rc.loop > 1 ? `  ·  LOOP ${rc.loop}` : ''}`, cx, L.reachY, .7, LAND ? 9 : 10);
  if (rc.assist) tag('ASSIST ' + AX.ASSIST_NAMES[rc.assist], W - 74, 24, 8);   // played with assist: same scoring, said out loud (top-right: the lineage card has no room under REACHED)
  // the lineage strip's caption: how much you ate
  const kinds = lin.log.length, ap = lin.apex;
  caption(`ATE ${lin.ate}  ·  ${kinds} SPECIES${ap ? `  ·  ${ap} APEX${ap > 1 ? 'ES' : ''}` : ''}`, cx, L.linY + (L.wide ? 26 : 28), .5, 9);
  caption('WHAT YOU ATE', cx, L.linY - (L.wide ? 28 : 30), .35, 8);
  if (!kinds) caption('NO SPECIES EATEN', cx, L.linY, .25, 9);
  else if (kinds > linStrip(L, rc).length) caption(`+${kinds - linStrip(L, rc).length}`, cx - L.span / 2 - 4, L.linY, .35, 9, 'right');
  const count = Math.min(1, age / .9), sc = rc.score * ease(count);
  const dx = Math.min(L.wide ? 150 : 100, L.span * .34), y = L.statsY;
  caption('TIME', cx - dx, y - 20, .45, 9); caption('SCORE', cx, y - 20, .45, 9); caption(bestL, cx + dx, y - 20, .45, 9);
  ctx.fillStyle = '#fff'; ctx.font = `300 ${L.wide ? 34 : 30}px ${SANS}`; numText(fmtN(sc), cx, y + 8);
  ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = `300 ${L.wide ? 20 : 18}px ${SANS}`;
  numText(fmtT(rc.time), cx - dx, y + 8); numText(fmtN(Math.max(rc.best, rc.score)), cx + dx, y + 8);
  if (rc.newBest && count >= 1) tag('NEW BEST', cx + dx, y + 32);
  const mo = { w: 170, size: 13, gap: 4, col: COL.wht };
  if (rc.daily) { dailyButtons(L, mo); if (!L.wide) caption('SCALAR', L.px, H - 22, .28, 9); return; }
  if (rc.sprint) { btn('AGAIN', cx - 96, L.btnY, startSprint, mo); btn('MENU', cx + 96, L.btnY, () => go('title'), mo); if (!L.wide) caption('SCALAR', L.px, H - 22, .28, 9); return; }
  if (rc.resume) {   // CONTINUE first (it takes the focus), then NEW RUN and MENU
    if (L.wide) { const bw = { ...mo, w: Math.min(170, dx * .95) }; caption('3 LIVES  ·  SCORE FROM 0', cx - dx, L.btnY - 4, .35, 8); btn('CONTINUE', cx - dx, L.btnY, continueSpent, bw); btn('NEW RUN', cx, L.btnY, () => start(0), bw); btn('MENU', cx + dx, L.btnY, () => go('title'), bw); }   // under TIME / SCORE / BEST
    else { const y = btn('CONTINUE', cx, L.btnY - 46, continueSpent, mo); caption('3 LIVES  ·  SCORE FROM 0', cx, y - 4, .35, 8); btn('NEW RUN', cx - 96, L.btnY + 4, () => start(0), mo); btn('MENU', cx + 96, L.btnY + 4, () => go('title'), mo); }
  } else { btn('NEW RUN', cx - 96, L.btnY, () => start(0), mo); btn('MENU', cx + 96, L.btnY, () => go('title'), mo); }
  if (!L.wide) caption('SCALAR', L.px, H - 22, .28, 9);
}
// a daily run's card: SHARE (asks; the release opens the share sheet), AGAIN (today's seed again), MENU
function dailyButtons(L, mo) {
  const cx = W / 2, share = () => { shareWant = true; };
  let y;
  if (LAND) { const dx = Math.min(200, W * .24); btn('SHARE', cx - dx, L.btnY, share, mo); btn('AGAIN', cx, L.btnY, startDaily, mo); y = btn('MENU', cx + dx, L.btnY, () => go('title'), mo); }
  else { y = btn('SHARE', cx, L.btnY, share, mo); y = btn('AGAIN', cx, y, startDaily, mo); y = btn('MENU', cx, y, () => go('title'), mo); }
  if (shareMsg && T - shareMsg.t < 3) caption(shareMsg.m, cx, y + 8, .55 * Math.min(1, (3 - (T - shareMsg.t)) * 2), 9);
}
// overlay part of the backdrop: dim the game behind a pause menu, or the small scale readout
function menuBackdrop(overGame) {
  if (overGame) { ctx.fillStyle = 'rgba(0,0,0,.72)'; ctx.fillRect(0, 0, W, H); return; }
  if (state === 'book' || state === 'specimen' || state === 'title') return;
  const TI = TIERS[Math.floor(T / 5) % NT];
  ctx.fillStyle = rgba(TI.col, .55); ctx.font = `600 10px ${MONO}`; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '3px';
  ctx.fillText(`${TI.name}  ${TI.scale}`, 16, H - 18);
  if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
}
function renderMenus(overGame = false) {
  ui = [];
  if (state === 'over') { renderRunCard(); if (focus >= ui.length) focus = 0; return; }
  menuBackdrop(overGame && state !== 'title');
  const cx = W / 2, big = LAND ? Math.min(90, H * .2) : Math.min(110, W * .165);
  if (state === 'title') {
    inGameMenu = false; menuFrom = 'title';
    const TL = titleLayout(), tx = TL.tx, run = TL.run, canCont = canContinue(run);
    const mo = { w: LAND ? 280 : 220, size: TL.size, gap: 0, pad: TL.pad };
    heroText(ctx, TL, T, caption, SANS);
    title('SCALAR', TL.wordY, TL.ws, menuCol(), { x: tx });
    tagline(TL.tagY, tx);
    let y = TL.menuY;
    if (canCont) y = btn(`CONTINUE · ${(TIERS[run.tier] || { name: 'BEYOND' }).name}${run.loop > 1 ? ' ' + run.loop + '×' : ''}`, tx, y, continueRun, mo);
    y = btn(canCont ? 'NEW GAME' : 'PLAY', tx, y, () => start(0), mo);
    y = btn(dailyLabel(), tx, y, startDaily, mo);
    y = btn(sprintBest(today().key) ? `SPRINT · TODAY ${sprintBest(today().key)}` : `SPRINT · ${SPRINT_N} SCALES`, tx, y, startSprint, mo);
    const nCaught = bookStats(book).caught, spLabel = nCaught ? `SPECIES · ${nCaught}` : 'SPECIES', openBook = () => { bookPage = 0; go('book'); };
    y = btn('LEVELS', tx, y, () => go('levels'), mo);
    y = btn(spLabel, tx, y, openBook, mo);
    y = btn('SETTINGS', tx, y, () => go('settings'), mo);
    y = btn('HOW TO PLAY', tx, y, () => go('howto'), mo);
    if (best) { ctx.fillStyle = 'rgba(255,255,255,.35)'; ctx.font = `600 10px ${MONO}`; ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic'; ctx.fillText(`BEST ${best}`, W - 16, H - 18); }
    dailyCorner();
  } else if (state === 'mutate') {
    const tY = LAND ? H * .13 : H * .2;
    title('EVOLVE', tY, Math.min(44, W * .09) * UIS, TIERS[tier].col);
    ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.font = `600 ${11 * UIS + 1}px ${MONO}`; ctx.textAlign = 'center'; ctx.fillText('choose one mutation', W / 2, tY + 30 * UIS);
    const across = LAND || W > 700, cw = across ? Math.min(240, (W - 60) / 3) : Math.min(320, W - 48), ch = across ? 120 * UIS + 20 : 82;
    mutChoices.forEach((k, i) => {
      const x = across ? W / 2 - (cw * 3 + 24) / 2 + i * (cw + 12) : W / 2 - cw / 2, y = across ? tY + 50 * UIS : tY + 52 + i * (ch + 12), sel = focus === ui.length, c = TIERS[tier].col;
      ctx.fillStyle = sel ? rgba(c, .16) : 'rgba(255,255,255,.04)'; ctx.fillRect(x, y, cw, ch);
      ctx.strokeStyle = rgba(c, sel ? 1 : .45); ctx.lineWidth = sel ? 2 : 1; ctx.strokeRect(x + .5, y + .5, cw - 1, ch - 1);
      ctx.textAlign = 'left'; ctx.textBaseline = 'top'; ctx.fillStyle = '#fff'; ctx.font = `500 ${15 * UIS + 2}px ${SANS}`;
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '3px'; ctx.fillText(MUTS[k][0], x + 16, y + 16); if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
      ctx.fillStyle = 'rgba(255,255,255,.6)'; ctx.font = `${12 * UIS + 1}px ${MONO}`; ctx.fillText(MUTS[k][1], x + 16, y + 42 * UIS + 4, cw - 28);
      if (mu(k)) { ctx.fillStyle = rgba(c, 1); ctx.textAlign = 'right'; ctx.font = `700 11px ${MONO}`; ctx.fillText(`LV ${mu(k) + 1}`, x + cw - 12, y + 18); }
      ctx.textBaseline = 'middle';
      ui.push({ x, y, w: cw, h: ch, act: () => chooseMut(k) });
    });
  } else if (state === 'paused') {
    menuFrom = 'paused';
    const pT = LAND ? H * .18 : H * .3;
    title('PAUSED', pT, Math.min(48, W * .1) * UIS);
    let y = pT + 50 * UIS;
    y = btn('RESUME', cx, y, () => { state = 'play'; }, { w: 240 });
    y = btn('RESTART LEVEL', cx, y, () => restartLevel(), { w: 240 });
    y = btn('SETTINGS', cx, y, () => go('settings'), { w: 240 });
    y = btn('QUIT TO TITLE', cx, y, () => { saveBest(); saveRun(); inGameMenu = false; go('title'); }, { w: 240 });
  } else if (state === 'settings') renderSettings(); else if (state === 'levels') {
    title('LEVELS', LAND ? H * .1 : H * .14, Math.min(40, W * .085) * UIS);
    ctx.textBaseline = 'middle'; caption('PRACTICE  ·  NO LIVES  ·  NO BEST', W / 2, LAND ? H * .1 + 20 : H * .14 + 26, .4, 9);
    const cols = W < 560 ? 2 : LAND ? 4 : 3, cw = Math.min(220, (W - 40) / cols), ch = LAND ? 40 : 44, x0 = W / 2 - cols * cw / 2;
    let y0 = LAND ? H * .1 + 30 : H * .14 + 40;
    for (let i = 0; i < NT; i++) {
      const c = i % cols, r = (i / cols) | 0, x = x0 + c * cw, y = y0 + r * (ch + 6), open = i <= unlocked, sel = focus === ui.length;
      ctx.fillStyle = sel ? 'rgba(255,255,255,.07)' : 'rgba(255,255,255,.025)'; ctx.fillRect(x + 4, y, cw - 8, ch);
      ctx.fillStyle = open ? rgba(TIERS[i].col, 1) : 'rgba(255,255,255,.12)'; ctx.fillRect(x + 4, y, 3, ch);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillStyle = open ? '#fff' : 'rgba(255,255,255,.25)'; ctx.font = `500 13px ${SANS}`;
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '3px';
      ctx.fillText(open ? TIERS[i].name : '— — —', x + 16, y + ch / 2 - 6);
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
      ctx.fillStyle = open ? 'rgba(255,255,255,.4)' : 'rgba(255,255,255,.15)'; ctx.font = `10px ${MONO}`; ctx.fillText(TIERS[i].scale, x + 16, y + ch / 2 + 9);
      ui.push({ x: x + 4, y, w: cw - 8, h: ch, act: open ? () => start(i, 1, 0, [], {}, { practice: true }) : () => {} });
    }
    btn('BACK', cx, y0 + Math.ceil(NT / cols) * (ch + 6) + 16, () => go('title'), { w: 220 });
  } else if (state === 'book') renderBook();
  else if (state === 'specimen') renderSpecimen();
  else if (state === 'howto') {
    title('HOW TO PLAY', LAND ? H * .1 : H * .16, Math.min(36, W * .075) * UIS);
    const lines = [...(SET.thumb ? [['ONE THUMB', 'steer anywhere · fires ahead when it would hit'], ['TAP', 'dash · the button by the stick uses a boost']]
      : [['LEFT STICK', 'move'], ['RIGHT STICK', 'aim & fire · shots cost a little mass'], ['MIDDLE', 'dash · use a stored boost']]), ['CONTROLLER', 'sticks move & aim · RT fire · A dash · X boost · Start pause'],
      ['SMALLER · BIGGER', 'smaller is food · bigger hunts you until you outgrow it'], ['DASH', 'bites from further off · dash into a weak point to bite it'], ['TOP LINE', 'fill it: a feast, then the apex'], ['ORBS', 'a mutation, or keep the law of the scale you left']];
    let y = LAND ? H * .1 + 34 : H * .16 + 48; const lx = W / 2 - Math.min(170, W * .42);
    const step = LAND ? 31 : 40;
    ctx.textBaseline = 'middle';
    for (const [k, v] of lines) {
      ctx.textAlign = 'left'; ctx.fillStyle = '#fff'; ctx.font = `500 11px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '3px'; ctx.fillText(k, lx, y);
      if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px'; ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.font = `12px ${MONO}`; ctx.fillText(v, lx, y + 16);
      y += step;
    }
    btn('BACK', cx, y + 10, () => go(menuFrom === 'paused' ? 'paused' : 'title'), { w: 220 });
  }
  if (focus >= ui.length) focus = 0;
}

// SETTINGS: sound & screen, then play & access (src/access.js). Sideways and desktop: two columns; upright: one.
// The line at the bottom says what the chosen row does (on a touch screen, the row last tapped).
const SET_HINT = {
  thumb: ['TWO STICKS: LEFT MOVES · RIGHT AIMS AND FIRES', 'ONE THUMB: STEER ANYWHERE · FIRES AHEAD WHEN IT WOULD HIT · TAP TO DASH'],
  side: ['WHICH SIDE THE MOVE STICK LIVES ON'],
  marks: ['THREATS ARE SHOWN BY COLOUR ONLY', 'TEETH ON WHAT CAN EAT YOU · DASHES ON WHAT YOU CAN EAT'],
  assist: ['THE GAME AS MADE', 'SOFTER HITS · SLOWER LUNGES AND SHOTS · LONGER RECOVERY · MARKED ON THE RUN CARD', 'MUCH SOFTER HITS · MUCH SLOWER LUNGES AND SHOTS · MARKED ON THE RUN CARD'],
};
let setHint = null;
function renderSettings() {
  const two = LAND || W >= 720, sT = LAND ? H * .1 : H * .16, cw = two ? Math.min(300, W * .34) : Math.min(300, W - 64), gx = two ? cw / 2 + 36 : 0;
  title('SETTINGS', sT, Math.min(40, W * .085) * UIS);
  const head = (t, x, y) => { ctx.textBaseline = 'middle'; caption(t, x - cw / 2, y, .35, 9, 'left'); return y + 12; };
  const row = (label, val, x, y, act, hint, steps) => {
    const i = ui.length, sel = focus === i, size = 15 * UIS, h = size + 26, x0 = x - cw / 2, x1 = x + cw / 2, my = y + h / 2 + 1;
    if (sel) setHint = hint;
    ctx.font = `500 ${size}px ${SANS}`; ctx.textBaseline = 'middle'; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = `${Math.round(size * .26)}px`;
    ctx.fillStyle = sel ? '#fff' : 'rgba(255,255,255,.6)'; ctx.textAlign = 'left'; ctx.fillText(label, x0, my);
    ctx.textAlign = 'right'; ctx.fillStyle = sel ? '#fff' : 'rgba(255,255,255,.45)'; ctx.fillText(val, x1 - (steps !== undefined ? 30 : 0), my);
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
    if (steps !== undefined) for (let k = 0; k < 2; k++) { const bx = x1 - 16 + k * 9, bh = 6 + k * 5; ctx.fillStyle = k < steps ? (sel ? '#fff' : 'rgba(255,255,255,.7)') : 'rgba(255,255,255,.16)'; ctx.fillRect(bx, my + 6 - bh, 5, bh); }   // a little 3-step slider
    if (sel) { ctx.strokeStyle = rgba(mix(menuCol(), [255, 255, 255], .25), 1); ctx.lineWidth = 1.4; ctx.lineCap = 'round'; const ax = x0 - 12; ctx.beginPath(); ctx.moveTo(ax - 13, my); ctx.lineTo(ax, my); ctx.moveTo(ax - 4, my - 4); ctx.lineTo(ax, my); ctx.lineTo(ax - 4, my + 4); ctx.stroke(); }
    ctx.strokeStyle = 'rgba(255,255,255,.07)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x0, y + h + .5); ctx.lineTo(x1, y + h + .5); ctx.stroke();
    ui.push({ x: x0 - 20, y, w: cw + 40, h, act: () => { act(); saveSet(); focus = i; setHint = hint; } });
    return y + h + (LAND ? 0 : 4);
  };
  const tog = (label, key, x, y, after) => row(label, SET[key] ? 'ON' : 'OFF', x, y, () => { SET[key] = !SET[key]; after && after(); }, null);
  const y0 = sT + 34 * UIS;
  let y = head('SOUND & SCREEN', W / 2 - gx, y0);
  y = tog('MUSIC', 'music', W / 2 - gx, y, () => Mus.setMusic(SET.music));
  y = tog('SOUND FX', 'sfx', W / 2 - gx, y, () => Mus.setSfx(SET.sfx));
  y = tog('SCREEN SHAKE', 'shake', W / 2 - gx, y);
  y = tog('GLOW', 'glow', W / 2 - gx, y);
  y = tog('PIXELS', 'pixel', W / 2 - gx, y, () => gfx.pixelMode(SET.pixel && !PIX_OFF));
  if (SET.pixel && !gfx.gl) y = row('LOOK TOOL', 'OPEN', W / 2 - gx, y, () => showTune(true), null);   // (src/tune.js)
  const yL = y;
  y = head('PLAY & ACCESS', W / 2 + gx, two ? y0 : y + 10);
  const px = W / 2 + gx;
  y = row('CONTROLS', SET.thumb ? 'ONE THUMB' : 'TWO STICKS', px, y, () => { SET.thumb = !SET.thumb; js_release(); }, SET_HINT.thumb[SET.thumb ? 1 : 0]);
  y = row(SET.thumb ? 'STICK' : 'STICKS', SET.thumb ? (SET.swap ? 'RIGHT' : 'LEFT') : (SET.swap ? 'AIM LEFT' : 'AIM RIGHT'), px, y, () => { SET.swap = !SET.swap; js_release(); if (ms) { ms.cx = mH(); as.cx = aH(); } }, SET_HINT.side[0]);
  y = row('DANGER MARKS', SET.marks ? 'ON' : 'OFF', px, y, () => { SET.marks = !SET.marks; }, SET_HINT.marks[SET.marks ? 1 : 0]);
  y = row('ASSIST', AX.ASSIST_NAMES[SET.assist], px, y, () => { SET.assist = (SET.assist + 1) % 3; }, SET_HINT.assist[SET.assist], SET.assist);
  y = Math.max(y, yL);
  const by = btn('BACK', W / 2, y + (LAND ? 6 : 14), () => go(menuFrom), { w: 200 });
  // what the chosen row does
  if (setHint) {   // one line, or two halves at a ' · ' when it doesn't fit
    const sz = LAND ? 8 : 9, yh = Math.min(H - (LAND ? 14 : 24), by + 10); ctx.textBaseline = 'middle';
    ctx.font = `500 ${sz}px ${SANS}`; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = `${Math.round(sz * .32)}px`;
    const wide = ctx.measureText(setHint).width > W - 32; if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px';
    if (!wide) caption(setHint, W / 2, yh, .5, sz);
    else { const p = setHint.split(' · '), k = Math.ceil(p.length / 2); caption(p.slice(0, k).join(' · '), W / 2, yh - 7, .5, sz); caption(p.slice(k).join(' · '), W / 2, yh + 8, .5, sz); }
  }
  if (focus >= ui.length) setHint = null;
}

// ------------------------------------------------------------------ main loop
// ------------------------------------------------------------------ scale zoom
// (2026-12-02, Bob: make the move between scales one continuous zoom-out, the game's signature moment.)
// Eat the apex and the camera keeps pulling back: the arena you conquered shrinks to a speck, the speck is a bite
// of food in the next scale, and you carry on there as the small newcomer, in control before the zoom settles.
// The level-end card is a quiet caption during the pull-back and EVOLVE's three mutations are orbs in the new
// scale that you swim into (MUTS underneath). Everything is drawn in the new scale's coordinates: the old arena
// lives inside the speck, scaled by SPECK_R / ARENA (`speck.snap`, a snapshot taken as the zoom starts).
// GALAXY keeps its own hand-off into the generated scales (levelClear → offerMutations → levelUp).
const ZOOM_T = 3.4, ZOOM_LIVE = .62, SPECK_R = 12, PULL = .22, ZOOM_C = .18;
// A bigger jump in the scale's label gets a longer, deeper zoom (2026-12-10): every zoom used to be the same 96× in 3.4 s,
// whether the label went up ten times (ATOM to PROTEIN) or a million million (STAR to GALAXY). dn = the jump in powers of ten.
const zoomT = dn => clamp(3 + .22 * dn, 3.2, 5.4), speckR = dn => clamp(13 - .9 * dn, 6, SPECK_R);
const zoomable = () => tier !== NT - 1;
const zoomU = () => zoom ? clamp(zoom.t / zoom.T, 0, 1) : 1;
const zoomE = u => (1 - ZOOM_C) * u * u * (3 - 2 * u) + ZOOM_C * u;   // log-zoom progress: starts at the pull-back's speed
// while the apex is swallowed the camera already drifts out (render leaves VS alone)
function pullBack(rdt) { VS *= Math.exp(-rdt * PULL); }
function zoomStart() {
  const ti = tier, TI = TIERS[ti];
  const snap = { ti, col: TI.col, name: TI.name, ang: 0, c0x: cam.x, c0y: cam.y, P: { x: P.x, y: P.y, r: P.r, h: P.h },
    en: enemies.filter(e => !e.dead).map(e => ({ x: e.x, y: e.y, r: e.r, h: e.h, seed: e.seed, sp: e.sp, edible: P.r > e.r * 1.08 })),
    food: foods.filter(f => !f.dead).map(f => ({ x: f.x, y: f.y, r: f.r, seed: f.seed })),
    pc: pieces.map(p => ({ type: p.type, x: p.x, y: p.y, r: p.r, seed: p.seed })),
    al: allies.map(a => ({ x: a.x, y: a.y, h: a.h })), hz: hazards.slice(), dust, streaks, parts, rings };
  const card = { style: apexStat ? apexStat.style : [], name: apexStat ? apexStat.name + '  EATEN' : TI.name + '  CLEAR', gain: score - levelScore + 1000 * loop, fight: apexStat ? apexStat.t : 0, time: runT - scaleT0, from: TI.scale };
  const n0 = expOf(TI.scale), n1 = TIERS[ti + 1] ? expOf(TIERS[ti + 1].scale) : null, dn = n0 !== null && n1 !== null ? Math.max(1, n1 - n0) : 2;
  const vs0 = VS, sr = speckR(dn), k = sr / ARENA;
  // what levelUp does, without the ghosts and the morph (the zoom is the transition)
  score += 1000 * loop; saveBest(); scaleT0 = runT;
  tier++;
  levelScore = score; saveRun(); if (tier > unlocked && tier < NT && !noSave) { unlocked = tier; try { localStorage.setItem('scalar_unlock', String(unlocked)); } catch (e) {} }
  setupTier(true);
  // Outgrow your world (2026-12-10): you stay on screen the whole way. The old you rides out of the shrinking arena,
  // growing, until the arena is the speck beside you; then you turn into the new form (zoomCam, drawTraveller, zoomHero).
  // It used to leave the old you behind as a dot inside the speck while a new you faded in somewhere else.
  const gap = Math.max(8, H * .24 / K - P.r - sr);   // the speck ends up H × .24 below you once the camera settles
  speck = { x: P.x, y: P.y + P.r + sr + gap, r: sr, snap, t: 0 };
  zoom = { t: 0, T: zoomT(dn), dn, n0: n1 === null ? null : n0, k, sr, gap, z0: vs0 / k, px: P.x, py: P.y, pr: P.r, sx: speck.x, sy: speck.y,
    from: { ti, x: snap.P.x, y: snap.P.y, r: snap.P.r, h: snap.P.h }, ox: (snap.c0x - snap.P.x) * k, oy: (snap.c0y - snap.P.y) * k,
    tr: { x: 0, y: 0, r: 1, h: 0 }, card, to: TIERS[tier].scale };
  zoomCam();
  orbs = []; ghosts = []; ghostT = 0; morph = null; bannerT = 0; banDue = true; banT = 0;
  Mus.rise();
}
// the camera: zoom (log space) from the old view down to the new scale's. It stays on you: the old you (zoom.tr, the
// traveller) leaves where it stood in the old arena and grows to the new scale's starting size by the time you get control
// (ZOOM_LIVE), while the arena shrinks to the speck under it. The speck keeps clear of you while you are still big on
// screen and sinks to its resting place as the view settles.
function zoomCam() {
  const Z = zoom, u = zoomU(), e = zoomE(u), v = clamp(u / ZOOM_LIVE, 0, 1), g = ease(v), tr = Z.tr, lz = Math.log(Z.z0), lk = Math.log(K);
  VS = Math.exp(lerp(lz, lk, e));
  if (v < 1) {
    // your size on screen: from what it was to what the new scale's start is at the moment you get control, easing into
    // the pull-back that follows (a Hermite curve in log space, at half the slope that waits for it: you swell by about a
    // tenth more than that on the way, never the 2.7× of growing straight to the new size)
    const eL = zoomE(ZOOM_LIVE), r0 = Math.log(Z.from.r * Z.k * Z.z0), r1 = Math.log(Z.pr) + lerp(lz, lk, eL);
    const m1 = (lk - lz) * ((1 - ZOOM_C) * 6 * ZOOM_LIVE * (1 - ZOOM_LIVE) + ZOOM_C) * ZOOM_LIVE * .5, v2 = v * v, v3 = v2 * v;
    tr.r = Math.exp(r0 + (r1 - r0) * (3 * v2 - 2 * v3) + m1 * (v3 - v2)) / VS;
    tr.h = Z.from.h + angDiff(P.h, Z.from.h) * g;
  } else { tr.r = P.r; tr.h = P.h; }
  // the speck: under you, clear of you by the same stretch of screen all the way, at rest H × .24 below where you start
  const d = (v < 1 ? tr.r : Z.pr) + Z.sr + Z.gap * K / VS, sx = Z.px, sy = Z.py + d;
  Z.sx = sx; Z.sy = sy; if (speck) { speck.x = sx; speck.y = sy; }
  if (v < 1) { tr.x = lerp(sx + Z.from.x * Z.k, Z.px, g); tr.y = lerp(sy + Z.from.y * Z.k, Z.py, g); } else { tr.x = P.x; tr.y = P.y; }
  // on you, leaning toward the speck while both are big so neither leaves the frame (your body reaches past its radius), then home on you
  const dx = sx - tr.x, dy = sy - tr.y, D = Math.hypot(dx, dy) || 1, lean = Math.min(D * clamp((D + Z.sr - tr.r * 1.35) / (2 * D), 0, .5), d * .5) * ease(clamp(v * 2, 0, 1)) / D;
  const o = 1 - ease(clamp(v * 2, 0, 1)), b = ease(clamp((u - ZOOM_LIVE) / (1 - ZOOM_LIVE), 0, 1));
  cam.x = lerp(tr.x + dx * lean + Z.ox * o, P.x + (cam.lx || 0), b);
  cam.y = lerp(tr.y + dy * lean + Z.oy * o, P.y + (cam.ly || 0), b);
}
// how much of you is the new form yet (0 = the old you, 1 = the new): it turns once you have control
const zoomHero = () => zoom ? ease(clamp((zoomU() - ZOOM_LIVE) / (1 - ZOOM_LIVE - .06), 0, 1)) : 1;
// the old you through the zoom, drawn in the new scale's coordinates (render, after the speck)
function drawTraveller(pA) {
  const f = zoom.from, t = zoom.tr, a = pA * (1 - zoomHero()); if (a < .01) return;
  const g = ctx.createRadialGradient(t.x, t.y, 0, t.x, t.y, t.r * 2.4), hc = heroCol(f.ti); g.addColorStop(0, rgba(hc, .18 * a)); g.addColorStop(1, rgba(hc, 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(t.x, t.y, t.r * 2.4, 0, TAU); ctx.fill();
  asHero(f.ti, () => drawForm(FORMS[f.ti], t.x, t.y, t.r, T, t.h, 0, a));
  drawTraits(LIN.traits, t.x, t.y, t.r, T, t.h, a, T);
}
// the first part of the zoom holds the new scale still; returns true while it does
function zoomHold(rdt) {
  zoom.t += rdt;
  const s = speck && speck.snap;   // null once you've eaten the speck before the zoom ends
  if (s) {
    for (const p of s.parts) { p.x += p.vx * rdt; p.y += p.vy * rdt; p.vx *= .94; p.vy *= .94; p.life -= rdt; }
    s.parts = s.parts.filter(p => p.life > 0); s.rings = s.rings.filter(r => (r.t += rdt) < r.dur);
  }
  if (zoom.t >= zoom.T) { zoom = null; return false; }
  if (zoom.t / zoom.T < ZOOM_LIVE) { zoomCam(); return true; }
  return false;
}
// every frame of normal play while any of it is around: camera, the speck (food), the orbs (mutations)
function zoomLive(dt) {
  if (zoom) {
    const u = zoomU();
    if (!zoom.orbs && u >= ZOOM_LIVE) { zoom.orbs = true; placeOrbs(); }
    if (u >= .8) banT += dt;
    zoomCam();
  }
  // the new scale's name and law wait until the orbs are picked (or ignored for a while), so the two don't overlap
  if (banDue && zoomU() >= .8 && bannerT <= 0 && (!orbs.some(o => !o.gone) || banT > 9)) { banDue = false; banner = 'w:' + tier; bannerT = 2.4; }
  if (speck) {
    speck.t += dt;
    if (!zoom) { speck.snap.ang += dt * .15; speck.x += Math.cos(speck.t * .5) * 5 * dt; speck.y += Math.sin(speck.t * .37) * 5 * dt; }
    if (zoomU() > .9 && Math.hypot(P.x - speck.x, P.y - speck.y) < P.r + speck.r * .6) eatSpeck();
  }
  for (const o of orbs) {
    o.born = Math.min(1, o.born + dt * 1.4);
    if (o.gone) { o.fade -= dt * 2.2; continue; }
    const d = Math.hypot(P.x - o.x, P.y - o.y), far = Math.max(W, H) * .62 / VS;
    if (d > far) { o.x += (P.x - o.x) / d * 90 * dt; o.y += (P.y - o.y) / d * 90 * dt; }   // they never get lost
    if (o.born > .6 && d < P.r + o.r * .7) takeOrb(o);
  }
  if (orbs.length) orbs = orbs.filter(o => !o.gone || o.fade > 0);
}
function eatSpeck() {
  const s = speck; speck = null;
  feed(.3); score += 100 * (tier + 1) * loop; Mus.eat(.3); shake = Math.max(shake, .3); buzz(.2, .4, 80);
  burst(s.x, s.y, s.snap.col, 26, 240, .6); burst(s.x, s.y, COL.wht, 10, 160, .4);
  rings.push({ x: P.x, y: P.y, r: P.r, t: 0, dur: .8, col: s.snap.col });
}
// EVOLVE in the world: three orbs in an arc above you, the same draw as offerMutations
function placeOrbs() {
  const keys = Object.keys(MUTS).filter(k => !(k === 'escort' && allyCount() >= 5));
  for (let i = keys.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [keys[i], keys[j]] = [keys[j], keys[i]]; }
  // in a shallow arc above you, clear of the sticks and buttons (screen fractions, at the new scale's zoom)
  const at = [[-.21, -.17], [0, -.25], [.21, -.17]];
  const law = TIERS[tier - 1] && TIERS[tier - 1].law;   // laws as loot: the law of the scale you just left, kept for the run
  if (law && LOOT.includes(law) && !kept.includes(law)) keys.splice(1, 0, 'law:' + law);
  orbs = keys.slice(0, 3).map((k, i) => ({ k, x: P.x + at[i][0] * W / K, y: P.y + at[i][1] * H / K, r: 24, born: 0, seed: i * 2.1 }));
}
function takeOrb(o) {
  const k = o.k;
  if (k.startsWith('law:')) {   // a law to keep: it works from now on, the oldest goes past KEEP_MAX
    const lk = k.slice(4); kept = kept.filter(x => x !== lk); kept.push(lk); if (kept.length > KEEP_MAX) kept.shift(); ruleLaws(RG);
    Mus.build(); Mus.power(); for (const q of orbs) { q.gone = true; q.fade = 1; } o.took = true;
    burst(o.x, o.y, COL.wht, 34, 280, .6); rings.push({ x: P.x, y: P.y, r: P.r, t: 0, dur: .9, col: COL.wht, blast: 120 });
    banner = 's:KEPT  ·  ' + lawOf(lk).name; bannerT = 2.4; shake = Math.max(shake, .3); evoT = 5; saveRun(); return;
  }
  muts[k] = mu(k) + 1; Mus.build(); Mus.power();
  if (k === 'cell' && inv.length < 3 + mu('cell')) { inv.push(Object.keys(BOOSTS)[Math.random() * Object.keys(BOOSTS).length | 0]); usePulse = .6; }
  if (k === 'escort') makeAllies();
  for (const q of orbs) { q.gone = true; q.fade = 1; } o.took = true;
  burst(o.x, o.y, mix(TIERS[tier].col, COL.wht, .4), 30, 260, .6); rings.push({ x: P.x, y: P.y, r: P.r, t: 0, dur: .9, col: COL.wht });
  banner = 's:EVOLVED  ·  ' + MUTS[k][0]; bannerT = 2.4; shake = Math.max(shake, .3); evoT = 5;   // (the hunters gain a little too: HUNTERS +n lights up under the lives)
  saveRun();
}
// ---- drawing (world: inside render's camera transform)
function drawSpeck() {
  const s = speck.snap, k = speck.r / ARENA, so = VS * k, sr = ARENA * so, a = A, c = s.col, u = zoomU(), STI = TIERS[s.ti];
  ctx.save(); ctx.translate(speck.x, speck.y); if (s.ang) ctx.rotate(s.ang); ctx.scale(k, k);
  const LW = R.LW; R.LW = 1 / so;
  const ox = (cam.x - speck.x) / k, oy = (cam.y - speck.y) / k, vx = (W / 2 + 40) / so, vy = (H / 2 + 40) / so;
  const inV = (x, y, r) => sr < Math.max(W, H) || (Math.abs(x - ox) < vx + r && Math.abs(y - oy) < vy + r);
  const dot = (x, y, px, col, al) => { const d = px / so; ctx.fillStyle = rgba(col, al); ctx.fillRect(x - d / 2, y - d / 2, d, d); };
  // small: the whole world glows as one speck of light
  if (sr < 90) {
    const q = 1 - sr / 90, g = ctx.createRadialGradient(0, 0, 0, 0, 0, ARENA * 2.2);
    g.addColorStop(0, rgba(mix(c, COL.wht, .4), .45 * a * q)); g.addColorStop(.45, rgba(c, .12 * a * q)); g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, ARENA * 2.2, 0, TAU); ctx.fill();
  }
  // the old background (dust, currents, terrain) thins out as it pulls away
  const bgA = a * clamp(1 - u / .35, 0, 1);
  if (bgA > .01) {
    for (const d of s.dust) {
      const pf = .25 + d.z * .75, x = d.x + s.c0x * (1 - pf), y = d.y + s.c0y * (1 - pf), q = d.s * (1.4 - d.z) * R.LW * 1.6;
      if (!inV(x, y, 0)) continue;
      ctx.fillStyle = rgba(mix(c, COL.wht, .3), (.12 + d.z * .35) * bgA); ctx.fillRect(x - q / 2, y - q / 2, q, q);
    }
    ctx.strokeStyle = rgba(c, .22 * bgA); ctx.lineWidth = 1.2 * R.LW; ctx.beginPath();
    for (const q of s.streaks) { if (q.px === undefined) continue; const dx = q.x - q.px, dy = q.y - q.py; ctx.moveTo(q.x, q.y); ctx.lineTo(q.x - dx * 6, q.y - dy * 6); }
    ctx.stroke();
    for (const h of s.hz) {
      ctx.strokeStyle = rgba(h.col, .5 * bgA); ctx.lineWidth = 1.5 * R.LW; ctx.beginPath();
      if (h.kind === 'zap' || h.kind === 'wall') { ctx.moveTo(h.x1, h.y1); ctx.lineTo(h.x2, h.y2); } else if (inV(h.x, h.y, h.r)) ctx.arc(h.x, h.y, h.r, 0, TAU);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = rgba(c, .6 * a); ctx.lineWidth = 1.5 * R.LW; ctx.beginPath(); ctx.arc(0, 0, ARENA, 0, TAU); ctx.stroke();
  if (sr > 25) {
    for (const f of s.food) { if (!inV(f.x, f.y, f.r)) continue; const pr = f.r * so; if (pr > 3.5) drawFood(s.ti, f.x, f.y, f.r, T, f.seed, STI.food, a); else dot(f.x, f.y, Math.max(1, pr * 1.3), STI.food, .7 * a); }
    for (const p of s.pc) { if (!inV(p.x, p.y, p.r)) continue; const pr = p.r * so; if (pr > 4) drawPiece(p.type, p.x, p.y, p.r, T, p.seed, a * .5); else dot(p.x, p.y, Math.max(1, pr), COL.wht, .4 * a); }
  }
  for (const e of s.en) {
    if (!inV(e.x, e.y, e.r)) continue;
    const pr = e.r * so, ec = e.edible ? c : COL.danger;
    if (pr > 5) (e.sp ? drawSpecies : drawForm)(e.sp || enemyForm(s.ti), e.x, e.y, e.r, T, e.h, e.seed, a * (e.edible ? .55 : 1));
    else if (pr > 2) { ctx.strokeStyle = rgba(ec, .8 * a); ctx.lineWidth = 1.2 * R.LW; ctx.beginPath(); ctx.arc(e.x, e.y, e.r, 0, TAU); ctx.stroke(); }
    else dot(e.x, e.y, 1.6, ec, .8 * a);
  }
  for (const al of s.al) { const pr = s.P.r * .36 * so; if (pr > 4) asHero(s.ti, () => drawForm(FORMS[s.ti], al.x, al.y, s.P.r * .36, T, al.h, 1, a * .85)); else if (sr > 25) dot(al.x, al.y, 1.2, c, .7 * a); }
  // (you are not in it: you rode out, drawTraveller)
  if (sr > 60) {
    for (const p of s.parts) { const q = p.life / p.max; ctx.strokeStyle = rgba(p.col, q * a); ctx.lineWidth = 1.6 * R.LW; ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * .05, p.y - p.vy * .05); ctx.stroke(); }
    for (const r of s.rings) { if (r.t < 0) continue; const q = r.t / r.dur; ctx.strokeStyle = rgba(r.col, (1 - q) * a); ctx.lineWidth = 2.5 * R.LW * (1 - q * .6); ctx.beginPath(); ctx.arc(r.x, r.y, r.r + ease(q) * (r.blast || 220), 0, TAU); ctx.stroke(); }
  }
  ctx.restore(); R.LW = LW;
}
// a small line glyph per mutation, in a box of radius g
function mutGlyph(k, x, y, g) {
  ctx.beginPath();
  if (k.startsWith('law:')) { ctx.moveTo(x + g * .22, y); ctx.arc(x, y, g * .22, 0, TAU); for (let i = 0; i < 6; i++) { const a = i * PI / 3 + T * .5; ctx.moveTo(x + Math.cos(a) * g * .48, y + Math.sin(a) * g * .48); ctx.lineTo(x + Math.cos(a) * g * .9, y + Math.sin(a) * g * .9); } ctx.stroke(); return; }
  const L = (x1, y1, x2, y2) => { ctx.moveTo(x + x1 * g, y + y1 * g); ctx.lineTo(x + x2 * g, y + y2 * g); };
  if (k === 'swift') { L(-.7, -.6, -.1, 0); L(-.1, 0, -.7, .6); L(0, -.6, .6, 0); L(.6, 0, 0, .6); }
  else if (k === 'maw') { ctx.arc(x, y, g * .8, .7, TAU - .7); ctx.moveTo(x + g * .2, y); ctx.arc(x + g * .05, y, g * .15, 0, TAU); }
  else if (k === 'skin') { for (const rr of [.85, .5]) for (let i = 0; i <= 6; i++) { const a = i * TAU / 6 + PI / 6; i ? ctx.lineTo(x + Math.cos(a) * g * rr, y + Math.sin(a) * g * rr) : ctx.moveTo(x + Math.cos(a) * g * rr, y + Math.sin(a) * g * rr); } }
  else if (k === 'trig') { ctx.moveTo(x + g * .55, y); ctx.arc(x, y, g * .55, 0, TAU); L(0, -.95, 0, -.3); L(0, .95, 0, .3); L(-.95, 0, -.3, 0); L(.95, 0, .3, 0); }
  else if (k === 'split') { L(-.8, 0, -.1, 0); L(-.1, 0, .8, -.6); L(-.1, 0, .8, 0); L(-.1, 0, .8, .6); }
  else if (k === 'dense') { ctx.moveTo(x + g * .85, y); ctx.arc(x, y, g * .85, 0, TAU); for (const rr of [.4, .25, .1]) { ctx.moveTo(x + g * rr, y); ctx.arc(x, y, g * rr, 0, TAU); } }
  else if (k === 'forage') { ctx.moveTo(x - g * .7, y + g * .7); ctx.quadraticCurveTo(x - g * .6, y - g * .6, x + g * .7, y - g * .7); ctx.quadraticCurveTo(x + g * .6, y + g * .6, x - g * .7, y + g * .7); L(-.7, .7, .3, -.3); }
  else if (k === 'cell') { L(-.6, -.5, .6, -.5); L(.6, -.5, .6, .6); L(.6, .6, -.6, .6); L(-.6, .6, -.6, -.5); L(-.25, -.5, -.25, -.75); L(.25, -.5, .25, -.75); L(-.25, -.75, .25, -.75); L(0, -.2, 0, .3); L(-.25, .05, .25, .05); }
  else if (k === 'reflex') { L(.2, -.9, -.35, .05); L(-.35, .05, .2, .05); L(.2, .05, -.2, .9); }
  else if (k === 'escort') { ctx.moveTo(x + g * .3, y); ctx.arc(x, y, g * .3, 0, TAU); for (const a of [T * 1.4, T * 1.4 + PI]) { const ex = x + Math.cos(a) * g * .8, ey = y + Math.sin(a) * g * .8; ctx.moveTo(ex + g * .16, ey); ctx.arc(ex, ey, g * .16, 0, TAU); } }
  ctx.stroke();
}
function drawOrbs() {
  const c = mix(TIERS[tier].col, COL.wht, .35);
  for (const o of orbs) {
    const a = A * ease(o.born) * (o.gone ? Math.max(0, o.fade) : 1), r = o.r * (o.took ? 1 + (1 - o.fade) * 1.4 : 1) * (1 + .05 * Math.sin(T * 3 + o.seed));
    const x = o.x + Math.sin(T * .8 + o.seed) * 4, y = o.y + Math.cos(T * .9 + o.seed) * 4;
    if (a < .01) continue;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.2); g.addColorStop(0, rgba(c, .22 * a)); g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r * 2.2, 0, TAU); ctx.fill();
    ctx.strokeStyle = rgba(COL.wht, .9 * a); ctx.lineWidth = 1.6 * R.LW; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
    ctx.setLineDash([5 * R.LW, 6 * R.LW]); ctx.lineDashOffset = -T * 24 * R.LW;
    ctx.strokeStyle = rgba(c, .7 * a); ctx.lineWidth = 1.2 * R.LW; ctx.beginPath(); ctx.arc(x, y, r * 1.38, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
    if (o.k.startsWith('law:')) { ctx.strokeStyle = rgba(COL.wht, .8 * a); ctx.lineWidth = 1.2 * R.LW; ctx.beginPath(); ctx.arc(x, y, r * 1.7, 0, TAU); ctx.stroke(); }   // a law wears a second ring
    ctx.strokeStyle = rgba(COL.wht, a); ctx.lineWidth = 1.5 * R.LW; ctx.lineJoin = 'round'; mutGlyph(o.k, x, y, r * .5);
  }
}
// ---- overlay: the caption during the pull-back, the scale readout, labels on the speck and the orbs
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹', supN = n => (n < 0 ? '⁻' : '') + String(Math.abs(n)).split('').map(d => SUP[+d]).join('');
const expOf = s => { const m = /^10([⁻]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+)/.exec(s || ''); if (!m) return null; let n = 0; for (const ch of m[1]) if (ch !== '⁻') n = n * 10 + SUP.indexOf(ch); return m[1][0] === '⁻' ? -n : n; };
// Sideways the readout, the ruler and the caption stand in a column on the left: you are in the middle of the screen now
// (they used to be centred at the top, where only the fading old arena was). Upright they stay centred above you.
const zoomCol = () => LAND ? clamp(W * .2, 150, 260) : W / 2;
const zoomSlide = () => zoom && LAND ? ease(clamp(zoomU() / .1, 0, 1)) * ease(clamp((.8 - zoomU()) / .12, 0, 1)) : 0;   // the ruler: 0 at the bottom, 1 in the column
function renderZoomHUD() {
  const u = zoomU(), c = zoom.card, cx = zoomCol();
  if (u >= .8) renderHUD(); else drawControls();
  scaleBar();
  ctx.save(); ctx.textBaseline = 'middle';
  // what the scale earned, quietly, while it pulls away
  const ca = clamp(Math.min((u - .06) / .1, (.74 - u) / .1), 0, 1);
  if (ca > 0) {
    const y0 = LAND ? 118 : 130;   // under the readout
    ctx.globalAlpha = ca;
    caption(c.name, cx, y0 - 27, .75, 10);
    ctx.fillStyle = '#fff'; ctx.font = `300 ${LAND ? 28 : 32}px ${SANS}`;
    numText('+' + fmtN(c.gain * ease(clamp((u - .06) / .3, 0, 1))), cx, y0);
    const times = c.fight ? `FIGHT ${fmtT(c.fight)}   ·   SCALE ${fmtT(c.time)}` : `SCALE ${fmtT(c.time)}`;
    let y = y0 + 25;
    if (LAND) { caption(times, cx, y, .5, 9); caption(`TOTAL ${fmtN(score)}`, cx, y += 14, .5, 9); }
    else caption(`${times}   ·   TOTAL ${fmtN(score)}`, cx, y, .5, 9);
    // the style lines (styleScore): two to a line
    for (let i = 0, st = c.style || []; i < st.length; i += 2) caption(st.slice(i, i + 2).map(([k, v]) => `${k}  +${fmtN(v)}`).join('     '), cx, y += i ? 14 : 17, .85, 9);
  }
  // powers of ten: the scale readout climbs with the zoom
  const n0 = expOf(c.from), n1 = expOf(zoom.to), ra = clamp(Math.min((u - .04) / .1, ((LAND ? .8 : .92) - u) / .08), 0, 1);
  if (n0 !== null && n1 !== null && ra > 0) {
    const n = zoom.n0 !== null ? n0 + zoomStep() : Math.round(lerp(n0, n1, zoomE(u)));   // (in step with the scale bar)
    ctx.globalAlpha = ra; ctx.fillStyle = '#fff'; ctx.font = `200 ${LAND ? 22 : 26}px ${SANS}`; ctx.textAlign = 'center';
    ctx.shadowColor = rgba(TIERS[tier].col, .9); ctx.shadowBlur = 10;
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '3px';
    ctx.fillText('10' + supN(n) + ' m', cx + 1.5, LAND ? 40 : 60);
    if (ctx.letterSpacing !== undefined) ctx.letterSpacing = '0px'; ctx.shadowBlur = 0;
  }
  ctx.restore();
}
function zoomLabels() {
  ctx.save(); ctx.textBaseline = 'middle';
  if (speck && zoomU() > .85) {   // the speck is the world you just left
    const [sx, sy] = toScr(speck.x, speck.y);
    ctx.globalAlpha = clamp((zoomU() - .85) / .15, 0, 1) * clamp(4 - speck.t / 3, .45, 1);
    caption(speck.snap.name, sx, sy + speck.r * VS + 14, .5, 8);
  }
  let top = null;
  for (const o of orbs) {
    const [sx, sy] = toScr(o.x, o.y), rr = o.r * 1.38 * VS, a = ease(o.born) * (o.gone ? Math.max(0, o.fade) : 1);
    if (a < .01) continue;
    if (!top || sy < top[1]) top = [sx, sy - rr];
    const lw = o.k.startsWith('law:') && lawOf(o.k.slice(4)), name = lw ? 'KEEP  ' + lw.name : MUTS[o.k][0], line = lw ? lw.line : MUTS[o.k][1].toUpperCase();
    ctx.globalAlpha = a; caption(name, sx, sy + rr + 13, .95, 9);
    caption(line, sx, sy + rr + 27, .5, 7);
    if (lw && !o.gone) caption('LAW  ·  FOR THE RUN', sx, sy - rr - 10, .7, 7);
    else if (!lw && mu(o.k) && !o.gone) caption(`LV ${mu(o.k) + 1}`, sx, sy - rr - 10, .6, 7);
  }
  if (top && orbs.some(o => !o.gone) && bannerT <= 0) { ctx.globalAlpha = .55 + .15 * Math.sin(T * 3); caption('EVOLVE  ·  SWIM INTO ONE', top[0], top[1] - 14, .8, 8); }
  ctx.restore();
}

let last = performance.now(), timeScale = 1;   // timeScale: slow motion for frame captures (__scalar.slowmo)
let tuneTS = 1; initTune({ freeze: on => { if (on) { tuneTS = timeScale; timeScale = 0; } else timeScale = tuneTS || 1; } });   // the LOOK tool's FREEZE
const perf = { u: 0, r: 0, n: 0 };
// Canvas 2D fallback (Bob's iPhone): when frames run slow (boss fights are the heaviest), draw the world at
// a lower resolution, a step at a time, and climb back when there is room. A step up that turns out too slow
// becomes the ceiling until the next scale. Measured on the rAF interval, so it includes the browser's drawing.
const WS_STEPS = [1, .87, .75, .64];
function adaptRes(ms, now) {
  if (gfx.gl || pixOn || state !== 'play' || ms > 100) return;   // (a long gap is the app in the background, not a slow frame)
  wsAcc += ms; wsN++;
  if (wsAcc < 1000) return;
  const avg = wsAcc / wsN; wsAcc = wsN = 0;
  if (avg > 21 && wsI < WS_STEPS.length - 1) {
    if (now - wsUpAt < 3000) wsCap = wsI + 1;   // the last step up didn't hold
    wsI++; wsGood = 0; gfx.setWorldScale(WS_STEPS[wsI]);
  } else if (avg < 18) {
    if ((wsGood += 1000) >= 6000 && wsI > wsCap) { wsI--; wsGood = 0; wsUpAt = now; gfx.setWorldScale(WS_STEPS[wsI]); }
  } else wsGood = 0;
}
function frame(now) {
  requestAnimationFrame(frame);   // first, so one bad frame can never stop the game
  adaptRes(now - last, now);
  const dt = clamp((now - last) / 1000, 0, 1 / 30) * timeScale; last = now;
  try { padInput(dt); } catch (e) { console.error(e); }   // a controller glitch must never stop the game
  const t0 = performance.now(); update(dt); const t1 = performance.now();
  try { render(); } catch (e) { if (!gfx.fail(e)) console.error(e); }
  const t2 = performance.now();
  perf.u += t1 - t0; perf.r += t2 - t1; perf.n++;
}
requestAnimationFrame(frame);
// leaving the app mid-run (home screen, app switcher) still keeps the best score
addEventListener('pagehide', () => { if (state === 'play' || state === 'paused') saveBest(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && (state === 'play' || state === 'paused')) saveBest(); });
// playtest helper: ?tier=n (0-13) starts a practice run at that scale, ?loop=n optional. It leaves the saved run, best and unlocks alone.
{ const q = new URLSearchParams(location.search), t = q.get('tier');
  if (t !== null && /^\d+$/.test(t) && +t < 1000) start(+t, Math.max(+t >= NT ? 2 : 1, Math.floor(+q.get('loop')) || 1), 0, [], {}, { practice: true, playtest: true, seed: +q.get('seed') || 0 }); }   // past 13: a generated scale (&seed=n picks the run seed)
// read-only hooks for automated tests
window.__scalar = { zoom: () => zoom ? +zoomU().toFixed(2) : null, orbs: () => orbs.filter(o => !o.gone).map(o => o.k), speck: () => !!speck, toSpeck: () => { if (speck) { P.x = speck.x; P.y = speck.y; } return !!speck; },
  takeOrb: i => { const o = orbs.filter(o => !o.gone)[i || 0]; if (o) { P.x = o.x; P.y = o.y; } return !!o; },   // test hooks: the zoom between scales
  step: s => { for (let i = 0, n = Math.round(s * 60); i < n; i++) update(1 / 60); },   // test hook: advance game time by s seconds (frame captures, with slowmo(0))
  cam: () => { camSnap = true; },   // test hook: the view jumps to its target zoom on the next frame (frame captures)
  clock: t => { if (t !== undefined) T = t; return T; },   // test hook: set the clock (title frame strips, with slowmo(0))
  daily: () => ({ today: today(), stats: dailyStats(), run: loadDailyRun(), on: daily && daily.key, seed: runSeed, card: runCard && runCard.text, gen: (ensureScale(NT + 2), TIERS.slice(NT, NT + 3).map(t => `${t.name} ${t.boss} ${t.law || '-'}`)) }), startDaily: () => startDaily(), shareCard: () => runCard && runCard.cv ? runCard.cv.toDataURL('image/png') : null, over: () => { lives = 1; loseLife(); }, open: st => go(st), lin: (n = 6, seed = 7) => { LIN = newLineage(); for (let i = 0; i < n; i++) gainTrait(LIN, makeSpecies(hash(seed, i), Math.min(tier + (i % 3), TIERS.length - 2)), timeScale < .5 ? T - 9 : T + i * .2); return LIN.traits.map(t => t.limb + ':' + t.slot); }, linInfo: () => ({ n: LIN.traits.length, log: LIN.log.length, ate: LIN.ate, apex: LIN.apex, slots: LIN.traits.map(t => t.limb + ':' + t.slot) }), gulps: () => gulps.map(g => +(g.t / g.dur).toFixed(2)), slowmo: v => { timeScale = v; }, eatNear: () => { const e = enemies.find(e => !e.dead && e.sp) || enemies.find(e => !e.dead); if (!e) return false; e.x = P.x + P.r * 2.8; e.y = P.y - P.r * 1.4; e.r = P.r * .75; eatEnemy(e); return true; }, // test hook: eat one from a set spot
  eatSp: () => { const e = enemies.find(e => e.sp && !e.dead && !isCaught(book, e.sp)); if (e) eatEnemy(e); return !!e; }, // test hook: eat the next uncaught species
  dbg: () => ({ keyT: +keyT.toFixed(2), surge: +surgeT.toFixed(1), inv: inv.slice(), omen: omen && { n: omen.n, pass: !!omen.pass, at: omenAt() }, feast: +feast.toFixed(1), feastN, kept: kept.slice(), hunt: P ? { bigger: biggerNow(), min: HUNT_MIN(), bold: +bold().toFixed(2), evo: evo() } : null, sprint: sprint && `${sprint.from}-${sprint.to}`, style: apexStat && apexStat.style, en: enemies.length, food: foods.length, parts: parts.length, allies: allies.length, haz: hazards.length, pieces: pieces.length, bb: bBullets.length, fx: fx.length, shots: shots.length, rings: rings.length, gulps: gulps.length, boss: boss ? boss.kind + ':' + boss.ph : null, spit: enemies.filter(e => e.minion && !e.dead).length, spores: ACTS.S.spores.length, arrive: +arriveW.toFixed(2), VS: +VS.toFixed(3), follow: P ? +(K * clamp((R0 / P.r) ** .62, .26, 1)).toFixed(3) : 0, pr: P ? +(P.r * VS).toFixed(1) : 0, br: boss ? +(boss.r * VS).toFixed(1) : 0, ev: EV.cur ? EV.cur.k + ':' + EV.cur.t.toFixed(1) : null, evNext: +EV.next.toFixed(1), apex: boss ? { m: +boss.mass.toFixed(1), floor: +boss.floor.toFixed(1), prey: boss.prey, you: +P.mass.toFixed(1) } : null }),
  keyAt: u => { if (u == null) { keyHold = false; return; } keyRec = keyRec || recipe.slice(); keyT = KEY_T * (1 - u); keyHold = true; },   // test hook: hold the header's key animation at u (0..1; null lets it go)
  forge: () => { held = recipe.map(type => ({ type, a: 0 })); return recipe.length; },   // test hook: hold the whole recipe (it builds on the next frame)
  event: k => { if (state === 'play' && P) startEvent(G, EV, k); return EV.cur ? EV.cur.k : null; },   // test hook: start an event now (bloom / migration / shadow)
  finale: t => { if (state !== 'finale' && P) startFinale(); if (fin && t !== undefined) fin.t = t; return fin ? { t: +fin.t.toFixed(2), ready: fin.t >= FIN.READY } : null; },   // test hook: start the ending (or jump its clock to t)
  breakApex: () => { if (boss) for (const p of boss.pts) hitWeak(p, 999, P.x, P.y); return !!boss; },   // test hook: break every weak point (it shrinks to its smallest)
  hurt: () => { if (P) { P.inv = 0; hit({ x: P.x + 10, y: P.y }); } },   // test hook: take a hit
  // test hook for the screen effects: 'ripple' (a big one just ahead of you), 'lens' (you beside a black-hole storm
  // or the biggest hunter in a gravity scale); returns what it did
  fxSet: l => gfx.setFx(l),   // test hook: 'all', [] or a list (see FXQ in src/engine/gl.js)
  fxTest: k => {
    if (k === 'ripple') { ripple(P.x + 140, P.y - 20, 260, 22, 1.2); return 'ripple'; }
    if (k === 'lens') {
      const h = hazards.find(h => h.kind === 'pull' && h.core); if (h) { P.x = h.x - h.r * .7; P.y = h.y + h.r * .2; P.vx = P.vy = 0; cam.x = h.x - h.r * .35; cam.y = h.y; return 'storm'; }
      const e = enemies.filter(e => !e.dead).sort((a, b) => b.r - a.r)[0]; if (e) { P.x = e.x - e.r * 3.5; P.y = e.y; cam.x = e.x - e.r * 1.8; cam.y = e.y; return 'hunter'; }
    }
    return null;
  },
  pixLook: o => { Object.assign(PXO, o); gfx.pixelLook(false); render(); return { ...PXO }; },   // test: try other pixel looks on a frozen frame
  bolts: (n = 6, sp = 160) => { for (let i = 0; i < n; i++) { const a = i * TAU / n, d = P.r * 2.6 + 40, h = a + PI * .6; bBullets.push({ x: P.x + Math.cos(a) * d, y: P.y + Math.sin(a) * d, vx: Math.cos(h) * sp, vy: Math.sin(h) * sp, r: Math.max(6, P.r * .22), life: 6 }); } for (let i = 0; i < 2; i++) ACTS.S.spores.push({ x: P.x + (i ? 1 : -1) * (P.r * 4 + 60), y: P.y - P.r * 2, vx: (i ? -1 : 1) * sp * .6, vy: sp * .3, r: Math.max(7, P.r * .3), life: 4, spore: true, seed: i * 5 }); return bBullets.length; },   // stage enemy shots round you (frame captures)
  enMo: () => enemies.slice(0, 4).map(e => { const sw = e.sw || 0; return +((e.bank || 0) + sw * .22 * Math.sin(e.rp || 0)).toFixed(4); }),   // each enemy's roll this frame (the magic pass's twitch check)
  pixel: on => { SET.pixel = !!on; gfx.pixelMode(SET.pixel && !PIX_OFF); render(); return pixOn; },   // crisp pixels on/off (not saved)
  get renderer() { return gfx.gl ? 'webgl2' : 'canvas2d'; }, note: () => gfx.note, perf: () => { const o = { update: +(perf.u / perf.n).toFixed(2), render: +(perf.r / perf.n).toFixed(2) }; perf.u = perf.r = perf.n = 0; return o; }, info: () => ({ ws: gfx.gl ? 1 : gfx.ws, spEnemies: enemies.filter(e => e.sp).length, stick: { id: ms.id, dx: Math.round(ms.dx), dy: Math.round(ms.dy) }, dash: P ? +P.dash.toFixed(2) : 0, inv: inv.slice(), btn: { DX, BX, DY, BY, DR }, species: species.map(g => g.name), book: bookStats(book), state, tier, loop, score, best, lives, practice, finale: fin ? +fin.t.toFixed(2) : null, finaleSeen: finaleSeen(), time: +runT.toFixed(1), clear: clearT > 0, mass: P ? P.mass : 0, keys: forged, locks: LOCKS(), locked: !!P && locked(), enemies: enemies.length, foods: foods.length }) };

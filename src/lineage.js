// Lineage (2026-12-02, Bob: "your creature becomes your story"). Eating a generated species for the first time in a
// run leaves a trait on you: a mirrored pair of its limb, in its colour, at an anatomical slot (TRAIT_SLOT in
// species.js). Claws become jaws, spines a crest on the back, plumes horns, leaves / fronds / paddles fins,
// tendrils a trailing tail, a ray's wings broad fins, a jelly's tentacles a tail; a rare one gilds its tips.
// SLOTS (6) at most: once they are full a new trait grows over the oldest of the slots it likes, so you keep changing; the
// whole history stays in `log` for the end-of-run portrait. Saved with the run (saveRun), so Continue restores it.
import { TRAIT_SLOT } from './render/species.js';

export const MAX_TRAITS = 6;
const PREF = { claw: ['jaw', 'back', 'hip'], spine: ['back', 'horn', 'hip'], plume: ['horn', 'back', 'fin'], tendril: ['tail', 'horn', 'hip'],
  leaf: ['fin', 'hip', 'tail'], frond: ['fin', 'hip', 'tail'], paddle: ['fin', 'hip', 'jaw'], wing: ['fin', 'hip', 'tail'] };
const SLOTS = Object.keys(TRAIT_SLOT);

export const newLineage = () => ({ traits: [], log: [], ate: 0, apex: 0, got: {} });

// a species genome -> the trait it leaves
export function traitOf(g) {
  const limb = g.plan === 'manta' ? 'wing' : g.plan === 'jelly' ? 'tendril' : g.limb;
  return { limb, col: g.col.map(v => v | 0), tipc: g.tipc.map(v => v | 0), tip: g.tip, rare: !!g.rare, name: g.name, plan: g.plan, ti: g.ti, seed: g.seed };
}
// wear a new trait (only the first time this run you eat that species); returns the trait or null
export function gainTrait(L, g, now) {
  if (L.got[g.seed]) return null;
  L.got[g.seed] = 1;
  const tr = traitOf(g), pref = PREF[tr.limb] || SLOTS, used = new Set(L.traits.map(t => t.slot));
  // a free slot it likes, else any free slot, else (all full) the oldest of the slots it likes: the change moves round you
  const age = sl => L.log.indexOf(L.traits.find(t => t.slot === sl));
  tr.slot = pref.find(s => !used.has(s)) || (L.traits.length < MAX_TRAITS ? SLOTS.find(s => !used.has(s)) : pref.slice().sort((p, q) => age(p) - age(q))[0]);
  const i = L.traits.findIndex(t => t.slot === tr.slot);
  if (i >= 0) L.traits.splice(i, 1);   // it grows over what was there
  Object.defineProperty(tr, 'g', { value: g });   // the genome, for the portrait's strip (not saved: the book has it)
  tr.born = now; L.traits.push(tr); L.log.push(tr);
  return tr;
}
// what goes in the save: small, plain numbers and names (born times are dropped: restored traits are fully grown)
export const packLineage = L => ({ t: L.traits.map(strip), l: L.log.map(strip), a: L.ate, x: L.apex });
const strip = ({ born, ...tr }) => tr;
export function unpackLineage(o) {
  const L = newLineage(); if (!o) return L;
  const log = Array.isArray(o.l) ? o.l : [];
  L.log = log; L.traits = (Array.isArray(o.t) ? o.t : []).map(tr => log.find(q => q.seed === tr.seed && q.slot === tr.slot) || tr);
  L.ate = o.a | 0; L.apex = o.x | 0; for (const tr of log) L.got[tr.seed] = 1;
  return L;
}

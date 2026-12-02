// The specimen book: every generated species you have seen or caught, kept on the device across
// runs. Each entry stores the whole genome, so the book can draw it again exactly as it was.
const KEY = 'scalar_species';
export function loadBook() {
  try { const b = JSON.parse(localStorage.getItem(KEY) || 'null'); if (b && b.v === 1 && Array.isArray(b.list)) return b; } catch (e) {}
  return { v: 1, list: [] };
}
function saveBook(b) { try { localStorage.setItem(KEY, JSON.stringify(b)); } catch (e) {} }
export const entryOf = (b, g) => b.list.find(e => e.g.seed === g.seed);
export const isCaught = (b, g) => { const e = entryOf(b, g); return !!(e && e.caught); };
// seen (caught = false) or caught; returns { e, fresh } where fresh = caught just now for the first time
export function record(b, g, loop, caught) {
  let e = entryOf(b, g), changed = false;
  if (!e) { e = { g, loop, seen: Date.now(), caught: 0 }; b.list.push(e); changed = true; }
  const fresh = caught && !e.caught;
  if (fresh) { e.caught = Date.now(); changed = true; }
  if (changed) saveBook(b);
  return { e, fresh };
}
// book order: by scale, then loop, then when it was first seen
export const sorted = b => b.list.slice().sort((p, q) => p.g.ti - q.g.ti || p.loop - q.loop || p.seen - q.seen);
export const stats = b => ({ caught: b.list.filter(e => e.caught).length, seen: b.list.length, rare: b.list.filter(e => e.caught && e.g.rare).length });

/**
 * Whether this tab wants the boat: ?boat=2 the painted boat (site/js/boat2/, 2026-11-30), ?boat=1 the first, CSS boat
 * (site/js/boat/boat.js), ?boat=0 the map; the choice is kept for the tab as the world's is (site/js/world/flag.js).
 * Never on by default: the map stays the front (Ortis, 2026-11-18).
 *
 * Never on a phone (Ortis, 2026-11-22: « remove the boat option from the phone version only »): a phone that opens a
 * ?boat= link gets the map, and the choice is not remembered there, so the same tab widened to a desktop still can.
 */
const KEY = 'gt.boat';
const VERSIONS = ['0', '1', '2'];

/** Which front this tab wants: 0 the map, 1 the first boat, 2 the painted boat. */
export function boatVersion({ search = '', storage = null, phone = false } = {}) {
  if (phone) return 0;
  const v = new URLSearchParams(search).get('boat');
  const asked = VERSIONS.includes(v);
  try { if (asked) storage?.setItem(KEY, v); } catch { /* private mode: this page only */ }
  if (asked) return Number(v);
  try { const s = storage?.getItem(KEY); return s === '1' || s === '2' ? Number(s) : 0; } catch { return 0; }
}

/** Whether this tab wants a boat at all (either one). */
export function boatWanted(opts = {}) {
  return boatVersion(opts) > 0;
}

/**
 * Whether this tab wants the boat: ?boat=2 the painted boat (site/js/boat2/, 2026-11-30), ?boat=0 the map; the choice
 * is kept for the tab as the world's is (site/js/world/flag.js). ?boat=1 was the first, CSS boat until 2026-12-07, when
 * Ortis archived it (« archive the first boat »; archive/first-boat-2026-12-07/): a link or a tab that still asks for it
 * boards the painted boat, which is the boat now.
 * Never on by default: the map stays the front (Ortis, 2026-11-18).
 *
 * Never on a phone (Ortis, 2026-11-22: « remove the boat option from the phone version only »): a phone that opens a
 * ?boat= link gets the map, and the choice is not remembered there, so the same tab widened to a desktop still can.
 */
const KEY = 'gt.boat';
const VERSIONS = ['0', '1', '2'];

/** Which front this tab wants: 0 the map, 2 the painted boat (asked as 1 or 2). */
export function boatVersion({ search = '', storage = null, phone = false } = {}) {
  if (phone) return 0;
  const raw = new URLSearchParams(search).get('boat');
  const asked = VERSIONS.includes(raw);
  const v = raw === '1' ? '2' : raw;
  try { if (asked) storage?.setItem(KEY, v); } catch { /* private mode: this page only */ }
  if (asked) return Number(v);
  try { const s = storage?.getItem(KEY); return s === '1' || s === '2' ? 2 : 0; } catch { return 0; }
}

/** Whether this tab wants the boat at all. */
export function boatWanted(opts = {}) {
  return boatVersion(opts) > 0;
}

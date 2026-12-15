/**
 * Which tracks are one recording — the same file, or two files of one song under two titles (a Behold backup copy,
 * a remastered album beside its original). The rule and its measures are scripts/repeats.mjs's, moved here on
 * 2026-12-15 so the programme can keep a song from coming round within hours of itself (programme.js
 * `keepApart`) by the same rule the weekly warning uses. repeats.mjs re-exports all of it.
 *
 * « The same song »:
 *   - the same artist, or one of the two without one (« Unknown artist »: the backup's copies carry no tags);
 *   - and either the same title once case, width, punctuation and anything in brackets are set aside, or one
 *     inside the other, with lengths within 0.2 s (« 空間と時間 (ep version) » / « (ep album version) »);
 *   - or titles made mostly of the same letters, with lengths within 0.05 s (« fallacious will and desire » /
 *     « fallacious willpower », « ミチナの飲み物 » / « A3 ミチナで飲む »).
 */

/** Lengths within this for titles that are the same; within NEAR_S for titles that are only alike. */
export const TOLERANCE_S = 0.2;
export const NEAR_S = 0.05;

/** A title or an artist with case, width, accents' composition and everything but letters and digits set aside. */
export const fold = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

const unbracket = (s) => String(s ?? '').replace(/[([{（【［][^)\]}）】］]*[)\]}）】］]/g, ' ');
const UNKNOWN = new Set(['', 'unknownartist', 'unknown', 'various', 'variousartists']);

/** Sørensen–Dice: the share of pieces in common, counted with repeats. */
function dice(xs, ys) {
  if (!xs.length || !ys.length) return 0;
  const count = new Map();
  for (const c of xs) count.set(c, (count.get(c) || 0) + 1);
  let common = 0;
  for (const c of ys) { const n = count.get(c); if (n) { common++; count.set(c, n - 1); } }
  return (2 * common) / (xs.length + ys.length);
}
const pairs = (s) => { const c = [...s]; return c.slice(1).map((x, i) => c[i] + x); };
const latinMostly = (s) => { const c = [...s]; return c.filter((x) => /[a-z]/.test(x)).length * 2 >= c.length; };
/** The title before its first « - » or « | »: « Space Jazz | Jazzy Beats | 1 Hour Playlist » is « Space Jazz ». */
const head = (t) => String(t ?? '').split(/\s[-|–—]\s/).map((x) => x.trim()).find(Boolean) || String(t ?? '');

/**
 * How two titles compare: 'same' (equal, or one inside the other, brackets aside), 'alike', or null. Alike, for
 * a title mostly in Latin letters: the same letter pairs in its head (« fallacious will and desire » /
 * « fallacious willpower »). For one mostly in other scripts, where a character is a word: half the
 * characters in common (« ミチナの飲み物 » / « A3 ミチナで飲む »).
 */
export function titleMatch(a, b) {
  const x = fold(unbracket(a)) || fold(a);
  const y = fold(unbracket(b)) || fold(b);
  if (!x || !y) return null;
  if (x === y || x.includes(y) || y.includes(x)) return 'same';
  if (latinMostly(x) && latinMostly(y)) {
    const hx = fold(unbracket(head(a))) || x;
    const hy = fold(unbracket(head(b))) || y;
    return dice(pairs(hx), pairs(hy)) >= 0.6 ? 'alike' : null;
  }
  return dice([...x], [...y]) >= 0.5 ? 'alike' : null;
}

/** Same artist, or one of the two has none worth the name. */
export const sameArtist = (a, b) => { const x = fold(a); const y = fold(b); return x === y || UNKNOWN.has(x) || UNKNOWN.has(y); };

/** Two tracks that are one recording, by the rule above. */
export function sameRecording(a, b, { tolerance = TOLERANCE_S, near = NEAR_S } = {}) {
  if (!Number.isFinite(a.duration) || !Number.isFinite(b.duration) || !sameArtist(a.artist, b.artist)) return false;
  const d = Math.abs(a.duration - b.duration);
  if (d > tolerance) return false;
  const m = titleMatch(a.title, b.title);
  return m === 'same' || (m === 'alike' && d <= near);
}

/**
 * Which tracks are one recording: a map from track id to a group id (the first track's). A track alone is
 * its own group.
 */
export function recordings(library, opts = {}) {
  const tolerance = opts.tolerance ?? TOLERANCE_S;
  const group = new Map(library.map((t) => [t.id, t.id]));
  const root = (id) => { let r = id; while (group.get(r) !== r) r = group.get(r); return r; };
  // Sorted by length, each track is compared only with those a fraction of a second longer: a few comparisons each.
  const list = library.filter((t) => Number.isFinite(t.duration)).sort((a, b) => a.duration - b.duration);
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length && list[j].duration - list[i].duration <= tolerance; j++) {
      if (sameRecording(list[i], list[j], opts)) {
        const a = root(list[i].id);
        const b = root(list[j].id);
        if (a !== b) group.set(b, a);
      }
    }
  }
  return new Map([...group.keys()].map((id) => [id, root(id)]));
}


# The first boat, archived (2026-12-07)

Ortis, 2026-12-07: « Archive the first boat. » The painted boat (`site/js/boat2/`, `?boat=2`, since 2026-11-30) is the
boat; the first one — CSS 3D planes over a canvas lake, built 2026-11-18 behind `?boat=1` (BACKLOG F1, F3) — froze
8.8 s on start on his laptop and then drew almost nothing, and froze a Chrome tab on 2026-12-01 (BACKLOG P4).

| Here | Was |
|---|---|
| `boat.js` | `site/js/boat/boat.js` — the renderer: the CSS camera, the planes, the panel laid on its thing, Stop time, the lever |
| `boat.css` | `site/css/boat.css` |
| `smoke-checks.mjs.txt` | its checks in `scripts/smoke/world.mjs`: Stop time, the near clipping, the pages on their things, the lever, the phone clicked, the night |

**What stayed in the site, on purpose:** `site/js/boat/scene.js` (the painted boat reads its sky on the station's
clock, the lever's positions and `quadMatrix` from it, and `tests/site-boat.test.js` still checks it) and
`site/js/boat/flag.js` (the tab's choice of front). `?boat=1` — an old link, or a tab that remembered the first boat —
now boards the painted boat (`flag.js`, `tests/site-boat2.test.js`).

To bring it back: move the two files to where they were, restore the `else if (wantBoat)` branch in `site/js/main.js`
and the `'1'` case in `flag.js` (git history, the commit that made this folder), and paste the checks back into
`scripts/smoke/world.mjs`. Nothing here is run or served.

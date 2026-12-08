# The walkable boat, from the blockout to its two looks

What the walk (`site/js/boat2/walk.js`) draws when you step off a stop: `site/assets/boat3/boat-vaporwave.glb` and
`site/assets/boat3/boat-retro.glb`. Both are made here, by Blender, from `blockout.glb` — the « Deck and Cabin » plan
the 360° paintings were painted from (metres, bow towards −Z, its 17 things named `01 Radio …` to `17 Map …`).

```bash
pip install --break-system-packages bpy        # Blender as a Python module (5.x; wants a matching Python)
python3 scripts/boat3d/tiles.py /tmp/boat-tiles                       # the seamless tiles, a few seconds
python3 scripts/boat3d/build.py scripts/boat3d/blockout.glb /tmp/boat-tiles site/assets/boat3 --size=2048 --samples=48
```

About ten minutes on two cores, nearly all of it Cycles baking the light. `--size=1024 --samples=8` gives a rough pair in
a minute, to look at before the real bake. Nothing here runs on the tower or in the browser: Blender is a tool for
making the files, like ffmpeg for the audio fixtures.

## What `build.py` does

1. **Fixes what did not hold up in 3D.** The hammock was a sheet in the air: it has a thickness, a spreader bar at each
   end and two ropes from each bar up to a collar on its post. The awning has a thickness. The pendant lamp's cord
   reaches the ceiling. The deck and the cabin floor were the hull's own top face: they are a floor of their own. Both
   paintings have a chrome railing round the gunwale: the model has one now (it also stops the walk at the edge). The
   hull's underside, always under water, and a rug doubled under the other are gone.
2. **Gives every surface a role and every role a material per look**, from the live paintings' palettes —
   vaporwave: marble floors and walls, chrome posts and frames, a peach hammock, a white desk, pink-white canvas;
   retro: walnut planks, cream walls, dark-wood frames, a white hammock, a cream desk, chrome posts. The red lacquer
   cabinet, the brass, the books (their own colours, with gilt bands on the spines), the rug, the teal cushion are in
   both. The table of roles is `ROLES` at the top; a colour changed there changes the model at the next build.
3. **Lays two UV sets**: the first in metres for the tiles (box-projected, the wood's grain along each piece's length;
   a rug and a book's spine get their picture once), the second a lightmap atlas shared by every object, the walls and
   decks given more of it than the books and the railing's tubes.
4. **Bakes each look's light** into that atlas with Cycles — vaporwave's low pink dusk sun and violet sky, retro's high
   warm sun and pale sky, the lanterns and the lamp — and writes each `.glb` with its lightmap as the occlusion texture
   on the second UV set, stored as `(light / 2) ^ (1 / 2.2)` (the walk decodes it). Materials keep role names
   (`floor`, `chrome`, `book-44` …); the laptop's screen and the departures board are `LIVE_screen` and `LIVE_board`,
   which is how the walk finds where to draw them live.

`tiles.py` draws the tiles: marble, walnut planks, wood grain, plaster, canvas, the hammock's weave, brushed metal,
lacquer, cloth, paper, a rug, a book's spine. Each is periodic by construction, so it repeats without a seam.

## The scenery all round, and the paintings on the boat (2026-12-08)

The models are the fallback. While you walk, `walk.js` paints the boat from the four stops' own paintings
(`site/assets/boat/<stop>-<look>.jpg`): every surface a stop can see takes its colour from that stop's painting,
projected from where it was painted (a depth cube per stop, rendered in the browser from the model, says what each
stop sees; the stop nearest you counts most). So standing at a stop is its painting exactly, and walking keeps the
paintings' colours, shading and detail. Only what no stop can see keeps the Blender material above.

Past the boat, the walk draws `site/assets/boat3/sky-<look>.jpg`, the look's scenery with no boat in it, all round:

```bash
python3 scripts/boat3d/sky.py     # from lake-vaporwave.jpg and lake-retro.jpg, here
```

`lake-<look>.jpg` are clean pictures of the lake made by Magnific from the look's « lake » painting
(`outside-<look>.jpg`, the boat taken out). `sky.py` lays one over the half ahead of the bow, its mirror (the sun painted
out) behind, and carries the sky up to the top. The lake itself is drawn by the walk in each painting's manner (a mint
neon grid; still teal water mirroring the scenery); at a stop it is the stop's painting of it (its water mask).

The railing and the hammock's ropes are roles of their own (`rail`, `rope`): the paintings do not have them where the
model does, so the walk draws them as modelled and the stops see past them.

## Changing the boat in Blender by hand

Open `blockout.glb` (or one of the looks) in Blender, change it, export glTF binary. Keep: the things' node names (the
number at the start is what the walk reads), metres, bow towards −Z, and the two material names `LIVE_screen` and
`LIVE_board`. A hand-made model with no second UV set still walks: the walk falls back to its own light for it.

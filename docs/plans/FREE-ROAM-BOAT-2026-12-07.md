# The boat, walked freely: WASD and the mouse (study, 2026-12-07)

Ortis, 2026-12-07: « understand how we can make the boat … the person use WASD and the mouse to look around on the
boat freely, with free moving camera and stuff, if the assets we made are compatible for this kind of 3D Blender-ish
integration. Let me know what do we need to make that. »

No code was changed for this. What follows is what the boat is made of today, what free movement needs, and the
ways to get there, cheapest first.

## What the painted boat is made of

| Asset | Where | Good for free movement? |
|---|---|---|
| Eight 360° paintings, 1408 × 704 (four stops × two looks) + two outside views | `site/assets/boat/*.jpg` | **No.** A 360° picture is exact from the one point it was painted from. The camera turns there and never moves (boat2.js says so). Step one metre off the stop and nothing has depth: no parallax, objects do not pass in front of each other, the floor does not move under you |
| The cut-outs: a drawer, the cabinet's doors, the lever… painting pixels laid on known planes | `site/js/boat2/world.js` `RIGS` | Partly: they are flat cards, right from the stop, wrong from the side |
| The live surfaces: the laptop's screen, the split-flap board, the clock, the cassettes, the newspapers | canvases drawn in `boat2.js` / `paint.js` | **Yes.** A canvas becomes a texture on any mesh, wherever it is seen from |
| The blockout: the whole boat in metres, the 17 things named `01 Radio` … `17 Map` | `Radio Tower\Claude outputs\boat-pack-2026-12-01\3d-blender\radio-tower-boat-layout-B.glb` (2 MB; a boat-only file too) | **Yes, as geometry.** Right scale, right layout, opens in Blender. But flat colours: the painted look is not on it |
| A walkable blockout with WASD already | `Radio Tower\Claude outputs\boat-layouts-2026-11-30\boat-b.html` (three.js r128 from a CDN) | **Yes, as a prototype.** It walks, swaps to the paintings at the four stops, and a click on a thing shows it |

So the layout and the live parts are ready. The look is not: the paintings cannot become a world you walk in. The
choice to make is how the walkable boat gets its look.

## The four ways to the look

1. **Painted 3D, stops kept (recommended to start).** Walk the blockout with a shader in each style: vaporwave's
   gradient sky, grid lines and glow; retro-futurist's flat colours, outlines and grain. Near each of the four stops the
   camera eases onto the stop's eye and the painting fades in over the 3D, exact from there, as today. Uses every asset
   we have; looks less painted between the stops than at them.
2. **The paintings projected onto the blockout.** In Blender, each painting projected from its stop onto the geometry
   and baked into textures. Good near the stops; smeared on surfaces seen at a grazing angle; blank where no stop sees
   (under the desk, behind the cabinet). At 1408 px wide the paintings are already soft up close: a paid Magnific plan
   (2k/4k) would help.
3. **Textured properly in Blender.** Materials and baked light on the blockout: wood, lacquer, brass, the awning;
   Magnific can make the textures (tileable materials, the posters, the J-cards). The most work, the best result, and a
   style that holds from every angle. Someone has to do the Blender part: you, Axel, or Claude scripting Blender.
4. **Gaussian splats / photogrammetry from the paintings.** Not possible: these need dozens of views of a place, we have
   one per stop.

## What the build needs, whichever look

- **A 3D library.** three.js, vendored as one ES module file (about 650 KB, 170 KB compressed), loaded only by the boat,
  no build step. A third front-end dependency: a line in `docs/DECISIONS.md` first, and your yes (BRIEF rule 7 asks
  for one above ~2 MB; this is under it, but it is the biggest piece the site would carry).
- **The model, made web-ready.** The `.glb` cleaned: the 17 things as separate named nodes (already), collision
  shapes for the hull, walls and furniture, textures compressed (KTX2) under ~8 MB for the whole boat.
- **Controls.** Desktop: click to capture the mouse (Pointer Lock), WASD / arrows to walk, Shift to run, Esc to let go,
  E or a click to use the thing in front of you. Phone: the boat stays off on phones (your rule of 2026-11-22). Walking
  stays on the deck: the hull's outline and the furniture as boxes are enough, no physics engine.
- **Using things.** A ray from the eye finds the named thing under the crosshair; it opens its page as today (the
  router does not change), in the panel or on the thing's own screen. The cassettes, the lever, the drawer and the
  cabinet already work this way in `boat2.js` and carry over.
- **The live parts.** The laptop's screen, the board, the clock, the cassettes, the papers: the canvases `boat2.js`
  already draws, as textures on the blockout's meshes.
- **Performance.** Your laptop's Intel Iris Xe draws a boat of this size easily with baked light (one draw call per
  material, no real-time shadows). The self-test's headless Chrome draws it too (it draws the painted boat now).
- **Tests.** The smoke keeps its real clicks: walk to the desk, open the drawer, pick a cassette, read the card.

## What I would need from you

1. Which look: **1** (start now with what exists), **3** (the real thing, needs Blender time), or 1 first, then 3.
2. A yes to three.js as the boat's library.
3. Who does any Blender work, if you pick 2 or 3.
4. Whether walking replaces the four stops, or the stops stay as places the camera settles into.

With 1, a first walkable version on the site behind `?boat=3` is about two sessions: most of it is in `boat-b.html`
and `boat2.js` already.

## His answers (2026-12-07, 08:25)

« Shaders first, Blender afterwards. You can add the .js to the side. For now, it's you working on Blender, otherwise my
friend. The 4 stops, yeah, we should still keep the 4 stops. But we should be able to move away from them with WASD. »

So: way 1 now, way 3 after it (Claude does the Blender part, scripted, unless his friend takes it); three.js yes; the
stops stay and are where the walk begins and ends. Built the same day in the painted boat itself rather than behind
`?boat=3` (`site/js/boat2/walk.js`): see the WORKLOG of 2026-12-07 (morning).

## Next, for the walk

1. ~~The live surfaces on the 3D boat~~ — the laptop and the board, done 2026-12-07 afternoon. The cassettes, the
   clock and the newspapers are still the blockout's flat colours.
2. ~~The pages opening while walking without the jump back~~ — done 2026-12-07 afternoon: held in front of you.
3. ~~Blender (way 3)~~ — done 2026-12-07 night, scripted (`scripts/boat3d/`): a material per role per look from the
   paintings, seamless tiles, each look's light baked, the 17 things kept as named nodes; one `.glb` per look (~4.3 MB),
   swapped by the walk with the look. The objects that did not hold up in 3D fixed in the same script.
4. The cassettes, the clock and the newspapers on the 3D boat: still flat colours (their own textures, or live).

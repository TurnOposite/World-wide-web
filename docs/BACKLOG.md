# Backlog — everything Ortis asked for that is not on the site yet

**Started 2026-11-13** from a review of every request since 2026-10-29 (Ortis: « you should be filing
somewhere all the ideas that are not implemented, all the prompts … have them ready to go. If I mention …
use the usage to work through a problem, then you should be working on these »).

**This is the to-do list.** Claude Code, a cloud agent on GitHub, or a claude.ai chat — whichever opens it:

1. Work in the git clone (`radio-tower-live\` on the laptop, or `TurnOposite/World-wide-web`), never in the old
   `Radio Tower\` folder, which holds the music and the laptop-only bits (its `POINTER.md` says what).
2. When Ortis says to spend usage on the backlog: take the **first open item in « Ready to build »**, one per
   run. `bash scripts/build-test.sh` before and after; never push without his word (he says « push » or
   « fire »). Tick it here with the date and commit, and add the `docs/WORKLOG.md` and `docs/DECISIONS.md` entries.
3. Items marked **needs Ortis** wait for an answer from him. Ask them together, in one message, when he is there.
4. New request, not done in the same session? Add it here, in his words, with the date.
5. Older, ranked engineering items live in [`ROADMAP.md`](./ROADMAP.md) (most of it is Pi-era). The step-by-step
   for the streams, the line and the phone stays in [`plans/PLAN-chat-and-moods.md`](./plans/PLAN-chat-and-moods.md);
   this file points to it and does not repeat it.

Size: **S** = under an hour of work, **M** = a session, **L** = several sessions.

---

## Answered and built on 2026-12-07

Ortis, 2026-12-07 00:44 (WORKLOG and DECISIONS of that night): « fire off B8, B4, B5, P5, W2 », and his answers.

| # | What | State |
|---|---|---|
| U1 | Oracle | **His answer: stay on the Free Tier « until it crashes ».** No Pay As You Go; B1 is dropped. If the server is stopped as idle: start it from the console; `EXIT-ORACLE.md` is the way off |
| B4 | The Livre miroir's last race | **Built** (`mirror-book.js`: the address goes when the reader closes the book) |
| B8 | The line's latest telegram in the phone's mini-player | **Built** |
| B5 | Flaky checks that hide their cause | **Reported**: « the music did not stop » now says what it saw. **Left:** fix the cause the first time it fails |
| P5 | A cassette out of the drawer | **Built**: two bugs found (the drawer was always empty, its slide NaN); a real click checked |
| P4 | The first boat | **Archived** (`archive/first-boat-2026-12-07/`); `?boat=1` boards the painted boat |
| A6 | The laptop's self-test | **His answer: the relevant part on the laptop, the full on GitHub** — BRIEF rule 2 |
| W2 | The tempo slider | **Moved to Ondes the same evening** (« out of place » on the Antenna): the repertoire, six tempo bands, labels, a search, each song's airings over the next 7 days; the slider and the tempo channels off (DECISIONS 2026-12-07 evening). **His call:** a per-listener speed control (drifts off the shared second), and a voice/no-voice column on the sheet. Built before that: Slow · Mid · Fast on the Antenna, 3,233 songs measured. **Left:** the measure reads fast music at half its tempo (drum and bass median 85); a better measure (multi-band, or Essentia on the laptop) rewrites only `server/data/tempo.json`. New songs: `node library/tempo.mjs --lib "..\Radio Tower\music"`, then push |
| N2 | How long the line's log goes back | **His answer: for good, in public** — the room never empties; a message he deletes stays only in the private log (DECISIONS) |
| W4 | Where the uni projects' video lives | **His answer: on the Oracle server.** The rest of W4 (A or B, titles, files) waits |
| F4 | **The boat walked freely** — « make the person use WASD and the mouse to look around on the boat freely … let me know what do we need » | **Answered 08:25: shaders first, Blender after (Claude, or his friend); three.js yes; the stops kept, walked away from with WASD. Built 2026-12-07** (`site/js/boat2/walk.js`). Pages open where you stand and the laptop and board are live on the 3D boat (afternoon). **Left:** the Blender pass |

**Another time, at his word (2026-12-07):** the Atlas media (A2c, A3, A4, A5 — « keep it in mind, look at it some
other time ») and his phone notes on the visuals (W3, R1, R2 — « ask me … some other time »).

## Urgent

| # | What | State | Needs |
|---|---|---|---|
| ~~U1~~ | **Answered 2026-12-07: stay on the Free Tier.** **The Oracle account is on the Free Tier** (screenshots, 2026-11-13: plan type Free Tier, the trial's Universal Credits suspended since 5 Nov). Oracle can stop an Always Free server that looks idle for 7 days — CPU, network and memory all under 20 % — and the tower looks idle (0 listeners, 128 MB of 12 GB). Stopped is not deleted: it can be started again from the console. | Explained to him 2026-11-13; his worry: a budget alert does not stop spending | **needs Ortis**: go Pay As You Go or not. If yes, B1 first or right after |
| U2 | **The same song twice across 05:00.** `scripts/repeats.mjs` on 2026-11-13, 14 days ahead: 13 tracks play in the last hours of a broadcast day and again in the first hour of the next, as close as 12 min (« zanzibar » 17/11 04:40 → 05:00, « Heavy Smoke » 21/11 04:52 → 05:13). Each day is dealt on its own (`buildDay`), and nothing looks at the day before. | **Fixed: B2 fired 2026-12-15**, in effect from 2026-12-17 | Nothing |

## New on 2026-12-08 — the line's arrivals, a clean room, a bigger Antenna, search in Ondes

Ortis, 2026-12-08 (night), dictated: « randomizing the default character with which you tune into the Telegraph chat,
and also randomizing the clothes and colors of that character, depending on … something very random, like the second
you're tuning into the thing … so that even if people don't necessarily make the conscious effort of choosing a
character, the chat still looks different. Also cleaning up everything that was said until now on the public chat,
because it was mostly testing … Making the antenna sub window bigger … There's too much information on that small
screen. … Also free roam between the windows … like a proper zoom in and out picture feature. … build the search tool
for genres and music and albums and stuff in Ondes, and Crates. We have to link those two. … I see that it's at the
bottom, but it needs a better UI that manages to integrate that at the top where there's a lot of space. »

| # | What | State | Size | Where it starts |
|---|---|---|---|---|
| L1 | **A random character on arrival**: whoever tunes in without choosing gets a character *and* a look (clothes, colours) drawn at random, so two people a second apart differ. Still changeable on the reel as now; a choice they saved still wins | **Live 2026-12-09**, `5e6f70b` (« Yes, push »; `cast.js` `arrivalIcon`, the picker's `start`; WORKLOG 2026-12-09) | Nothing |
| L2 | **Empty the public line of everything said so far** (testing) | **Done 2026-12-09**: his answer « wipe only the public log » — the 9 messages (11 Nov – 7 Dec) taken off with the Booth's remove (no mute); the private log keeps them, « restore » still works. No code | — | Nothing |
| L3 | **The Antenna's window bigger** — too much on a small screen. 2026-12-15: « remove the middle part … the Everything Chill Energy … rectangle buttons … push things … to have the telegraph line a little more visible … a cylinder with a black hole in it. Please remove that » | **Fired 2026-12-15** at his word (« you can fire the antenna »): the keys gone (the scale's names are the keys), the tube gone, the window 730 → 820. Smoke pages 86/86, phone + world 69/69 | S–M | `site/js/pages/antenna.js`, the window sizes in `site/css/world.css` (and the boat's Antenna pose, F3 ⑤, if it is to follow) |
| L4 | **Free roam between the windows**: zoom out to see the whole map, pan, zoom into any window — « a proper zoom in and out picture feature ». 2026-12-15: « maybe that's hard to load because that means everything has to be loaded all the way at once … and I don't know how that would work for the phone » | Proposed 2026-12-15 (doc « the site with every logged idea built »): R1 a map button (S–M, every device), R2 free roam on computers with unvisited windows kept as light cards (L), R3 live thumbnails (not advised). **needs Ortis**: R1, R2 or both | L | `site/js/world/camera.js` (the flights already move one plane; P3's note on repaint cost applies). Mock first, his pick (wheel/pinch zoom, drag to pan, how a window is entered) |
| L5 | **Search in Ondes, linked with Crates**: genres, music, albums, artists, labels — one search, the results opening the crate or album in Crates and back. 2026-12-15, after the first mock: « maybe the searching one can be like a fishing game where you input, the rod goes down in the lake and brings up an album, and you open the page … » | Proposed (a plain search); a fishing version to mock | M–L | `site/js/pages/ondes.js` (the repertoire's search, W2, 2026-12-07), `site/js/pages/rooms/crates.js`; the data the Crates already load |
| L6 | **Ondes' search at the top**, not the bottom, where there is room — a better layout for it | Not started. « At the bottom » is the repertoire's search built 2026-12-07 evening (`0cd8f79`, below the guide) | S–M, with L5 | `site/js/pages/ondes.js`, its CSS. One mock with variants, he picks |

## 2026-12-15 evening — his round-3 picks, his answers on them, and what is fired

Ortis, 15:59: « go for A1, a mix of P1 and P3 (the slates from P3 with the ticket to play, then it's played through the
P2 style window) … go for the sonar, with a F1 fishing animation only if the player has selected an avatar … both cases
will end up on the crate individual album looks and download option ». At 21:17, on what was built: fire B2, B3, the
iPhone's music and the listener analytics (« yes, it's approved »); « the sonar for searching the crates is good. And the
little fishing animation is also looking nice »; « it's not buy and download from Bandcamp that I want … since I have the
MP3 file playing on there already … can people download it directly from there? »; « try to have the album cover instead
of just a blue square »; the Archive « looking good … if you're saying tear it, then you need a tear animation … quickly
rip the ticket. And then the thing snaps and we launch it »; on the character select, « I don't know where you're going
with the vinyl for the second step. It's not very clear. Let's start from the beginning »; the « someone tuned in »
notification « so that it also tells me where they are listening from, like a Mac just connected from X country … on
the notification setup that we already have ».

| # | What | State | Needs |
|---|---|---|---|
| ~~R5~~ | The listener log, and the notification with the country in its title (« A Mac just connected from France »); then the stream and the song under it (« the type of device, the country, the stream, and the song, all on the same notify thing ») | Fired 2026-12-15 (fc55a13); the stream and song with the next fire. DB-IP's table loaded on the tower (366,755 ranges) | — |
| L5 | The sonar on Ondes; the pier for a listener with a character; both open the album's crate, its own cover (embedded in the files: 306 of the 322 albums on the tower have one) | **Live 2026-12-15** | — |
| L6 | Downloads straight from the tower: a track, or the album as one zip (`server/lib/downloads.js`) — for what `collections/collection.json` `music.downloads.allow` names. The list is empty: the library is other artists' albums, which the radio plays but does not hand out (DECISIONS 2026-12-15). The rest keep « Find it on Bandcamp » | **Live 2026-12-15** (no album listed yet) | **which albums go on the list** (his own; free or Creative Commons releases) |
| V1 | The Archive's Projection: the slates, the ticket ripped (the stub comes away ragged, the slate snaps, the edit opens), the edit window | **Live 2026-12-15**, the five episodes on the tower (`/srv/radio/videos/whos-in-my-food/`, 1080p, 398 MB) | the parody's file |
| L7 | The turntable, second pass: one step for the character with their outfits beside the record (the character in each), then the name | **Live 2026-12-15** (« make sure it's all live now ») | — |

## New on 2026-12-15 — before posting the link

Ortis, 2026-12-15 (night): « make the character selection in the antenna a bit more clear, because people don't
understand that there's 2 steps … make that interface bigger … getting past the borders of the window, or … the sprites
… hitting a pose », « how to place in the archive the uni projects, Who's in My Food, and the parody of C'est pas sorcier
… under like a video project section », and the Atlas: « my master's director … wanted me to make it more into like an
investigation of trying to track down something … a story going through the website … once [the laptop is] fixed ».
All proposed with mocks in the doc « Radio Tower: the site with every logged idea built » (2026-12-15). His answers the
same night: A for the character select, « develop that one a bit, make it more visually pleasing, and have the feeling
of exploring vinyl »; the video room and the Atlas « need more sauce … more fun to interact with »; « we'll forget about
the Atlas for now ».

| # | What | State | Size | Needs |
|---|---|---|---|---|
| L7 | **The character select, its two steps obvious** — **A chosen**: a select screen breaking out of the window, numbered 1 Character · 2 Look · 3 Name, the chosen one striking a pose (4 frames, 0.45 s). To develop: more visually pleasing, « the feeling of exploring vinyl » (flipping through a crate) | Round 2 of the mock | M | his pick in round 2 |
| V1 | **A shelf in the Archive for the video projects** (W4): Who's in My Food? as a series (the 5 episodes found 2026-12-15 in `Desktop\University\GJC\who'sin my food\Episodes`, 6.9 GB, to re-encode for the web), the C'est pas sorcier parody, the night-skating report, Echo Chamber, Sounds of Time, Emily in Panam; video from the Oracle server. The first mock (a plain shelf) « needs more sauce … more fun to interact with » | Round 2 of the mock | M + uploads | the parody's file and title (not found on the laptop), the others' files |
| A7 | **The Atlas as an investigation** (W5): a case board — places as clues on a red thread, chapters | **Set aside 2026-12-15** (« forget about the atlas for now »; « needs more sauce ») | L | the story, later |
| R4 | **Rename Globe Trotter → Radio Wave** — scoped 2026-12-14; « we'll do the renaming later » | Later | S | the new address; 10 min in Vercel |
| ~~R5~~ | **Where listeners are from** — « establish a log of who's listening from where … stats in peak hours » (2026-12-15), by country | **Built 2026-12-15**: the tower's session log, the Booth's « Listeners », `npm run audience` (`docs/AUDIENCE.md`). Left, his call: a privacy line on the site; Vercel Web Analytics for page visits and referrers | S | — |

## New on 2026-12-06 — the Antenna as a radio set

Ortis, 2026-12-06 (WORKLOG, DECISIONS; maquettes in `Radio Tower\Claude outputs\antenna-switch-2026-12-06\`).

| # | What | State | Needs |
|---|---|---|---|
| R1 | **Radio's stream switch, more obviously a switch** (« it looks like the other stats … keep the minimal look ») — A3, a small tuning band with a peek | **Built 2026-12-06**, fired at his word (« u fire ») | His look on a phone |
| R2 | **The Antenna revamped** (« pretty dull rn I need a whole revamp ») — B1's face plate and knob, three long keys, the line below, a tall thin mast column | **Built 2026-12-06**, fired at his word | His look; the boat panel is checked at 1440 only |
| R3 | **The telegraph line, retro-futurist** — T3's slips with the STOPs in grey, T2's telex for joining | **Built 2026-12-06**, fired at his word; **VT323 added the same night** (« Yes, download it ») | Nothing |

## New on 2026-12-04 — the Atlas by country

Ortis, 2026-12-04 (WORKLOG, and `docs/plans/ATLAS-2026-12-04.md`, which has every step).

| # | What | State | Needs |
|---|---|---|---|
| A1 | Countries that light up and open, 63 trips, Rio, Geneva, New York; one title per window; the Antenna second | **Built 2026-12-04**, published at his word (« Yes, publish if green ») | Nothing |
| A1b | « Try to find more places »: 12 more (75 trips), 155 sights inside 38 cities, a dot per trip on the world, a country names its cities; no line across the Arctic | **Live 2026-12-04**, `4889d8e` (« Yes, publish »), with Chile and wrong facts on Budapest, Stockholm and Dragør, off since A2a | Nothing |
| A2a | The first photos: 170 on 25 places, as Ortis picked them; Chile, Charlevoix, Alexandria and Baie-Saint-Paul off; Budapest, Stockholm and Dragør corrected (69 trips, 26 countries, 140 sights in 35 cities) | **Live 2026-12-04**, `8c46884` (« Yes, publish ») | Nothing: never in Budapest nor Dragør, both off since A2 |
| A2 | The other photos, Marseille to New York: 147 on 33 places, picked by Ortis on the phone. 329 photos on 58 places; 67 trips, 25 countries | **Live 2026-12-05**, `907c645` (« take all the selection to the site live now ») | Nothing |
| A2c | A new selection: 228 photos he has not seen, 154 proposed, on 74 places. 5 new places (Pulau Tengah, Serendah, Ganløse, Lyon, Xai-Xai), first photos for 14 places with an empty card, 15 of Kuala Lumpur, more of 54 others; 94 come from iCloud. What he passed on is never proposed again (`tools/passed.json`, on the laptop). When the picks come back: `from_phone3.py`, then `apply.py … --add`, which adds them to what a place has. Still to do then: widen a place's `years` when an older photo joins it | **Done 2026-12-09**: 187 photos on 71 places, 5 new places (WORKLOG) | Waits for push |
| A3 | Photos that are only in iCloud: 79 of his own, in 19 places (Malaysia, Siem Reap, Florianópolis…; not Budapest nor Stockholm, which are other people's) | Listed, best first | **Ortis downloads** the originals |
| A4 | A line or two per trip; Rio, Geneva, New York | Empty cards | **Ortis's words** |
| A5 | Videos on the cards | Not started | After A2 |
| ~~A6~~ | The laptop runs only the unit tests and the smoke part touched; GitHub runs the full self-test on the branch | **Done 2026-12-07** at his word: BRIEF rule 2 | Nothing |

## New on 2026-12-01 — the painted boat, getting aboard, the start of songs

Ortis, 2026-12-01: « fix why the website is super laggy … especially getting on the boat … the beginning of every
song is not played », and first « the vaporwave and retrofuturist versions … with the interior room » on the site.

| # | What | State | Needs |
|---|---|---|---|
| P1 | **The painted boat on the site** (vaporwave + retro-futurist, option B's deck, door, study and helm), where « Board the boat » leads; the first boat stays at `?boat=1` | **Built 2026-12-01** on `claude/boat-styles-2026-11-30` (WORKLOG 1/12): boarded in the same page, music uninterrupted, 0.85 s; every thing clicked in both looks | **« fire »** (he asked on 30/11 to push both; asked again because P2 changes the player for everyone) |
| P2 | **Songs from their first note** | **Built 2026-12-01**, same branch: next file fetched ahead, switch on a timer at the boundary; two live boundaries started at 0.000 s | « fire », with P1 |
| P3 | **The map's tab changes, smoother**: the camera moves a 5200 × 2600 plane and the browser repaints it at each flight (20–30 fps in headless, few long tasks); the motion blur is an SVG filter over the whole plane | **Built 2026-12-01** on `claude/smooth-flights-2026-12-01` (WORKLOG 1/12, « the map's tab changes, smooth »): not the blur — the grid's drift was written on the map's root every frame and re-styled the whole map; now on `.w-dark` alone. Warm flights ~47 → 56–58 fps, p95 frame gap 43 → 24 ms (headless, this laptop) | **« fire »**; his eye on a visible window. Left: a few 50–80 ms frames in the first flights after a load |
| ~~P4~~ | **Archived 2026-12-07.** **The first boat (`?boat=1`)**: on his laptop it freezes 8.8 s on start and then draws almost nothing; it froze a Chrome tab on 1/12 | Reachable only by its address | **needs Ortis**: keep it, or retire it to `archive/` now the painted boat is the boat |
| ~~P5~~ | **Done 2026-12-07.** **A cassette picked out of the drawer**, by a click, not yet seen working in a browser (the drawer slides out; the check never found a cassette's spot) | Open | S — a smoke check once the spot is found |
| P6 | **The Crates drawer check is flaky** (« in a drawer of folders … the one under the pointer is picked up, its card shown »): it reads the card while it fades in (`card` 0.10, `lift` 7). Once in three on `71bfab4` and on the next commit, 2026-12-01; red on GitHub on `0e4e5fb` too | **Fixed 2026-12-04** on `claude/atlas-2026-12-04`: it waits for the sleeve's own transitions and measures the lift inside the rack | was S — wait for the card's transition to end before reading it, as the cast reel's slide now does (`scripts/smoke/pages.mjs`) |

## New on 2026-11-22 — a batch of updates, two guides, the music and the label sheet

Ortis, 2026-11-22: « remove the boat option from the phone version only, send what files u have so far on the boat
design and integration so I can give u an upgraded version to integrate instead, also remove from phone version the
option to get notified about chats, make a link section in the Spotify playlist page to my Bandcamp, ask me questions
about which lines in the different tabs to entirely remove, determine additions to enhance the boat experience and
propose them to me // make sure all my music in this computer's files is addressed in the website radio and update
the excel file I modified to get the right labels on all the songs », plus « a comprehensible guide for a phone app »
and what Axel needs « to make layout and integrated design changes to the website ».

| # | What | State |
|---|---|---|
| N8 | No boat on a phone (the button hidden, `?boat=1` refused at phone sizes) | **Built** (`b0514d9`, branch `claude/batch-2026-11-22`) — waits for « push » |
| N9 | No chat notifications on a phone (the Booth's bell and iPhone hint hidden at phone sizes) | **Built** (`b0514d9`) — waits for « push » |
| N10 | « Sur Bandcamp » on /playlists: bandcamp.com/turnoposite (collection, Bandcamp playlists, wishlist, following), from `playlists.json` `bandcamp` | **Built** (`b0514d9`, `5ac6293`) — waits for « push »; the words are his to change |
| N11 | The boat's files, for his upgraded version | **Sent** 2026-11-22: `Radio Tower\Claude outputs\boat-files-2026-11-22\` (+ `.zip`) |
| N12 | All the music on the laptop on the radio | **Done** 2026-11-22: 80 tracks filed and published (the RL folder's chanson and classical, bossa nova, singles, two long mixes, the « don't even » zip); the tower 3,217 → 3,297. The rest of the 424 audio files found are recordings, interviews, game sounds, or 5 unknown files in Downloads (his call). The USB key (W12) was not plugged in |
| N13 | The label sheet, every song | **Made** 2026-11-22: `Radio Tower\Claude outputs\labels-2026-11-22\Radio-Tower_labels-and-streams_2026-11-22.xlsx` (539 album rows, 3,297 songs, his 59 words kept; « Right label » with a confidence). **He edits it next**; then `scripts/sheet-to-json.py` + `scripts/streams-from-sheet.mjs` (reads this layout since `5ac6293`) |
| N14 | A phone app | **Guide written**: [`PHONE-APP.md`](./PHONE-APP.md). Needs Ortis: the music-rights question before any store |
| N15 | What Axel needs to change the design | **Written**: [`DESIGN-HANDOFF.md`](./DESIGN-HANDOFF.md) (how) and [`SITE-HISTORY.md`](./SITE-HISTORY.md) (the site's history, what is settled and what is open; 22/11 night, Ortis: « the history of the site, not the history with him »). The message draft and his two GitHub steps: `Radio Tower\Claude outputs\axel-handoff-2026-11-22\`. The Cowork prompt there is superseded |
| W13 | **Lines to remove entirely, tab by tab** | **Done** 2026-11-22 (`0f607d3`), his numbers: R7, O1, A4, A6, B1, T1, T2, T3 |
| N16 | **« The boat is not working »** on his laptop (Intel Iris Xe) | **Fixed** 2026-11-22 (`0f607d3`): the button was caught by the router (now a real load), and planes straddling the camera were drawn up to 380,000 px wide (now a minimum camera distance and near clipping). **Not measured on his screen**: Chrome throttled the background window, so the frame rate is his to check |
| N18 | **His finished label sheet** (« the new labels … great or good, have it higher … AI slop, have it lower … deduce » per artist) | **Built** 2026-11-22: labels on the tower (W1, `server/data/labels.json`, 8 new labels), pace lanes (`server/data/pace.json`), streams rebuilt; sheet v2 with what was applied: `Radio TowerClaude outputslabels-2026-11-22…_v2-applied.xlsx` |
| N17 | Playlists: « On deck » in the player; Bandcamp as the logo linking to his profile with « Check out more playlists and albums on my Bandcamp page! » | **Done** 2026-11-22 (`0f607d3`) |
| F2 | **Additions to the boat** (proposed 2026-11-22, his pick): ① the lake keeps the station's time (dawn at 05:00, night with lanterns lit, stars); ② what's on air as a paper poster by the laptop, swapped at each track; ③ listeners as lanterns on the water; ④ the Antenna's three-position lever for the streams, cables lighting toward the line's digital world (his 18/11 correction); ⑤ ripples and mist that breathe with the bass; ⑥ a lake sound, off by default; ⑦ weather by the calendar (rain some days, snow in winter, the same sky for everyone); ⑧ a small boat crossing on the hour, opening Ondes; ⑨ a still lake on slow laptops | **His picks, 2026-11-22:** ① **built** (`0f607d3`, dawn at 6 not 5, « a lot of stars … the Voie lactée … really pretty and luminous », lanterns in the mountains « nothing that you can really discern »; `?sky=HH:MM`); ④ **built**; ⑤ **built** (« carry over the system that's the background in the other ones », on the lake only, across places). ② ③ **later, keep in mind**: the posters wait until the boat and the site both work. ⑥ ⑦ **no**. ⑧ **something every hour, yes, but more useful than opening Ondes** — three proposals, **waiting for his pick** (he asked on 22/11 evening to keep them here): **(a)** a small crate boat crosses with an « album of the hour » from his crates, a link to its Bandcamp page and when it next airs; **(b)** a bottle drifts by with the latest message from the telegraph line, opening the line; **(c)** at night only, a shooting star that, clicked, switches to a surprise stream or playlist. Each is the same for everyone at the same minute (the station clock), on the lake only, off on phones like the boat. **2026-11-22 evening:** the objects themselves are clickable now (laptop, phone, machines, scroll, lantern, desk), which was what « the boat button still doesn't work » turned out to be |
| F3 | **The boat, better lived in** (Ortis, 22/11 night, after trying it) — **All six done 24/11 night** (WORKLOG 24/11 night: each page laid onto its thing, the stand, the rugs and the rest, the hammock's rim, the machines along the rail, the paper flat). **done that night:** the windows' content at 0.78 so more fits without scrolling; the curve on the Antenna lever (« a line going out of the main button ») removed. **To do, in his order of mention:** ① window borders worked so each window reads as part of the scene, not pasted on (« really see that the interactable stuff is part of the background »); ② the phone stands in a holder / on a stand on the table, not upright on nothing; ③ more life aboard: furniture, rugs with oriental motifs, small details (« show that a space is being lived in »); **keep the coffee cup**; ④ Stop time: « those weird things » on the sides (the hull flanks seen from above?) cleaned up — he likes the view itself; ⑤ the Antenna's machines and the mast **on the boat**, along the side at 90°, not standing in the water beside it (the Playlists→Antenna camera move is good, keep it); ⑥ Echo: the newspaper **flat on the desk**, the camera not straight above it — water still in view; less readable is fine. | Done 24/11 | L — scene.js geometry + poses (⑤ ⑥ move PLACES and the camera), boat.css; prove with the smoke's eight-screens and lever-reach checks |

## New on 2026-11-16 — the handoff to Claude Code

Ortis, 2026-11-16: « first task for him is code all of the list … with those items as well », then, the same
evening in Claude Code: « build all new infra and push ». The seven below are the « new infra »; the order to take
everything in is the handoff's: N6 → B2 → B1 → N2 (with B7, part of W9) → N1 A → N3 → N4 → B4, B5, B8 → N1 B → N5 →
B6 → N7 → C1's mock → the W items as his answers come.

| # | What (his words where he gave them) | State |
|---|---|---|
| N1 | **« Phone notification for messages in antenna »** | **Built 2026-11-16** (`3a3b792`). A — his phone through ntfy: **off until he does the three steps** in [`NOTIFICATIONS.md`](./NOTIFICATIONS.md). B — « tell me when someone writes » for listeners: on with this code. **Not proven on a real iPhone** |
| N2 | **« More parameters in the chat logs for admin with history beyond what's not kept and restore option »** | **Built 2026-11-16** (`7fadded`): the Booth's « Line » side, the log's fields, restore, un-silence, the export. Left: how many days the log should go back (`TELEGRAPH_LOG_KEEP_DAYS`, today no limit but the size) — his number |
| N3 | **Live status** | **Built 2026-11-16** (`acb0487`): `npm run status`, `commit` in `/api/health`, the Booth's « Status » side |
| N4 | **Phone ↔ desktop comparison** | **Built 2026-11-16** (`08a9c25`): `npm run compare`. What it flags on the phone is W3's list |
| N5 | **Fire from the cloud** | **Built 2026-11-16** (`65bd575`), **not switched on**: he makes the deploy key — [`FIRE-FROM-CLOUD.md`](./FIRE-FROM-CLOUD.md), six steps |
| N6 | **The tooling points at the backlog** | **Done 2026-11-16** (`3ead4f6`) |
| N7 | **A ready exit from Oracle** | **Written 2026-11-16** (`0a78fcb`): [`EXIT-ORACLE.md`](./EXIT-ORACLE.md). Three pieces of work it names (P1 the daily programme in the browser, P2 the Worker chat, P3 the bot's R2 destination) wait for his word |

### Questions for Ortis, together (2026-11-16)

1. **Notifications:** will you do the three ntfy steps (`NOTIFICATIONS.md`)? And on your iPhone: add the site to the
   Home Screen, open it from there, Antenna → « tell me when someone writes » — does a notification arrive, phone locked?
2. **The private chat log:** how many days back? (Today: everything, until two files of 5 MB are full.)
3. **Fire from GitHub:** will you make the deploy key and the secret (`FIRE-FROM-CLOUD.md`)?
4. **Oracle:** Pay As You Go once the cost cap (B1) exists? And from `EXIT-ORACLE.md`: build P1 and P3 now so the
   exit is an afternoon; the whole library on R2 (≈ $0.62 a month) or a 10 GB station for nothing?
5. **The 8 labels** (W1): Slushwave, Funk, Hyperpop, Bossa nova, Hip-hop, Breakcore, Beat tape, Pop — their own, or folded in?
6. **B2** (no song twice across 05:00): the handoff treats your « code all of the list » as a yes. It re-deals the
   day at the moment it starts: which morning?
7. **Atlas** A or B, the new room's name, the uni projects' titles and files (W4–W6); **your phone notes** on /radio and /antenna (W3).

## Ready to build

| # | What | Size | Where it starts |
|---|---|---|---|
| ~~B1~~ | **Dropped 2026-12-07** (no Pay As You Go). **A hard cap on what the tower can cost**, for Pay As You Go: with the server inside the Always Free shapes (2 OCPU, 12 GB, a boot disk under 200 GB), the one charge the tower can run up by itself is outbound traffic past 10 TB a month (≈ $0.0085/GB after it). A watchdog on the server reads the month's bytes sent (`/proc/net/dev` or `vnstat`) and, past ~9 TB, stops serving audio (Caddy answers 503 on `/api/track/*/stream`) until the 1st. Plus an Oracle compartment quota so no paid shape or volume can be created by mistake. | M | `deploy/cloud/` (install.sh writes the timer); Oracle console → Governance → Quotas |
| ~~B2~~ | **Fired 2026-12-15** (« publish the fixes »), in effect from the broadcast day of 2026-12-17 ( real library: 31 days 20 → 0 repeats, 90 days 77 → 1). **No song twice across 05:00** (U2, once he says yes): when dealing day d, keep out of its first 3 hours anything played in the last 3 hours of day d − 1. Day d − 1's tail only depends on its own deal, so this needs no recursion. Ship it so it starts at a day boundary (a `from` date in the rules), or the day already on air re-deals mid-song. `npm run repeats -- --days 14` must then show no « same track » line. | M | `server/lib/programme.js` `buildDay`; `tests/programme.test.js` |
| ~~B3~~ | **Fired with B2 2026-12-15** (twins kept 3 h apart by the same `keepApart`). **The Snowpoint doubles.** Ortis, 2026-11-13: keep them on air (« I love Snowpoint Lounge »), warn him if one plays close to its twin. Built: `scripts/repeats.mjs` and the weekly GitHub run `.github/workflows/repeats.yml` (fails, so GitHub emails him). Left: if the warnings bother him, the programme could keep twins 3 h apart the same way as B2. | S | after B2 |
| ~~B4~~ | **Done 2026-12-07.** **The Livre miroir's last race**: leaving the Archive *with the book open* straight for `/echo/lectures` can end with the book shut (WORKLOG 2026-11-10 night). Fix: drop `#miroir` when the reader closes the book, not when the `close` event arrives. | S | `site/js/ui/mirror-book.js` |
| B5 | **Reported 2026-12-07; the cause waits for a red run.** **Flaky checks that hide their cause**: « …and the music did not stop to show it » prints only the drift when it is `paused` or a swapped `<audio>` that failed (1 red in 4 runs, 2026-11-13); the cloud Booth's « it is a permutation » (1 in 5). Make each report what it saw, then fix at the cause as the 2026-11-11 three were. | S | `scripts/site-smoke.mjs` |
| ~~B6~~ | **Done 2026-11-25** (`5dcd335`, LIGHTER step 3) — ~~Re-aim self-test stage 6 at the site, then remove the Pi-era player~~ in `public/` (~3,300 lines): its tower checks are the site smoke's `tower` part, the player is in `archive/pi-player-2026-11-25/`. | M | `plans/PLAN-chat-and-moods.md` step 0 |
| ~~B7~~ | **Done 2026-11-16 with N2** (`7fadded`) — ~~The telegraph line, harder to flood~~: a room-wide ceiling (say 30 messages a minute, whoever sends them) on top of the per-address budget, and a mute that survives a restart (today a deploy forgives a silenced sender). Only matters once people use the line: 2 messages in total on 2026-11-13. | S | `server/lib/telegraph.js` |
| ~~B8~~ | **Done 2026-12-07.** **The line in the mini-player on a phone** (the last message, one line) — plan step 1d. | S | `site/js/ui/minibar.js` |

## Waiting on Ortis

| # | What he asked (date) | Waiting on |
|---|---|---|
| ~~W1~~ | **Done 2026-11-17** (`dfc1497`, `docs/STREAMS.md`): filled from his sheet by his rule of that day. ~~The two streams' music~~ (2026-11-10) | His word on 8 labels he used that the tower does not have: Slushwave, Funk, Hyperpop, Bossa nova, Hip-hop, Breakcore, Beat tape, Pop — their own, or folded in? Then plan steps 2a → 2b (`plans/LABELS-ortis-2026-11-11.md`) |
| ~~W2~~ | **Built 2026-12-07** (see above; the measure to improve). **A tempo (BPM) slider** (2026-11-10) | W1 first; then BPM measured offline on the laptop (plan 2e, 2f). No track carries a tempo today |
| W3 | **His phone notes** on /radio and /antenna (2026-11-10). On a 375×667 screen Tune in is still 50 px under the fold (plan 1e) | Him, on his own phone. The real-phone checklist in `WORLD.md` has never been run |
| W4 | **His uni projects in the Archive, linked from the Atlas** (2026-11-03): « Who's in My Food? » (5 episodes), the night-skating report, the podcast « Echo Chamber » (poster), « Emily in Panam », « Sounds of Time » | Atlas option A or B (the mock: `Radio Tower\Claude outputs\atlas-projection-mock-2026-11-03.html`), the new room's name (« Projection » proposed), titles, the 3 missing files (classmates), and where 6.8 GB of video lives (not GitHub or Vercel: the Oracle server or Cloudflare R2) |
| W5 | **The Atlas rethought**: bigger, clearer, smoother, with a gallery of his photos from those places (2026-11-03) | Same A/B choice as W4 |
| W6 | **Photos on the world map** (2026-11-03: the Archive's Photos tab went, its address kept, « for the world map later ») | Comes with W5 |
| W7 | **Playlist descriptions**: 25 of 58 written (2026-11-03) | His words for the other 33 (`site/data/playlists.json` `vibe`; the private view `?atelier=1` marks the empty ones) |
| W8 | **The cast, further** (2026-11-11): more looks, a hat or prop, or his own drawings in place of the eight (a published game's characters were asked for and are not used — DECISIONS 2026-11-11) | His drawings, or a yes to more looks (plan 3h). His own pictures for the bank go in `site/assets/telegraph/` (plan 3d) |
| W9 | **A game layer on the line** — time tuned in, reactions to the track, who is on the line (2026-11-10) | Only once people use the line (plan 3c, 3f). Not built with N2 on 2026-11-16: the log now holds what « who is on the line » would need (a per-day sender tag), nothing shows it to listeners |
| W10 | **Snowpoint every 4 days** (≈ 3.3 h a day) and **Behold's 91 songs at the albums' pace** — keep, more, or less? (Vault questions 95, 96) | His answer; one number in `music\channels.json`, then `publish` |
| W11 | **The long mixes cut down** to their best parts in Adobe Audition (2026-11-07) | His directives, mix by mix |
| W12 | **84 untagged files** from the phone, left on the USB key (2026-11-07) | Who they are |

## Concepts — not to push yet

### C1 — The phone's library as a pile of books (Ortis, 2026-11-13)

« On the phone version, the library, you have to kind of scroll to the side to see all the books … We could have
them as a pile, piled up, one on top of the other, but laid horizontally instead of vertically. It could be like a
messy pile, something a bit stylish … all the names, obviously, on the side of the book … wherever you click on
one, the books that are on top of it on the pile kind of go up to allow it to move out of the pile and open. …
a concept that you shouldn't push now because it might be hard. »

- **Where:** the Archive's Bibliothèque on a phone (`site/js/pages/rooms/library.js`, `rooms.css`; today a
  sideways-scrolling bookcase). Desktop keeps the bookcase.
- **What:** every book lying flat, spine out, titles readable on the spines; the stack a little untidy (each book
  offset and turned a degree or two, set by a seeded random so the pile is the same on every visit); the thesis
  and the Livre miroir in it too, or on top.
- **The gesture:** a tap on a spine — the books above it lift together (a few px up, a slight tilt), the chosen
  one slides out sideways and opens (the peek card / the thesis card / the Livre miroir as now); closing slides
  it back and the books above settle. Nothing scrolls sideways; a tall pile scrolls down with the page.
- **Before any code:** one HTML mock with two or three variants of the pile (tidy, messy, two piles), as he likes
  to choose design (`radio-tower-identity` note: one mock, all variants side by side, he picks by name). Then build.
- **Proof:** the site smoke at 390×844: no sideways overflow in the Archive, every book's spine visible, a tap
  on a lower book lifts the ones above and opens it.

---

## Done from this list

| Date | What | Commit |
|---|---|---|
| 2026-11-13 | The telegraph line empties every morning at 05:00 Paris (« make it that chat disappears every 24 hours ») — the room only; the tower's log is kept | (this push) |
| 2026-11-13 | The Livre miroir turns back: from the pond to the introduction (the left page's edge and corner, a tap at its left edge on a phone, ← →) | (this push) |
| 2026-11-13 | `scripts/repeats.mjs` + a weekly GitHub run: the same song twice within 3 hours, Snowpoint twins included | (this push) |
| 2026-11-16 | N6 — the tooling reads this file; `tower-deploy` rewritten for Oracle and fire | `3ead4f6` |
| 2026-11-16 | N2 + B7 — the line's log for the station: more fields, the whole history, restore, un-silence; a ceiling for the room; a silence that survives a restart | `7fadded` |
| 2026-11-16 | N1 — notifications for the line (ntfy for his phone, Web Push for listeners who ask) | `3a3b792` |
| 2026-11-16 | N3 — `npm run status`, the commit in `/api/health`, the Booth's Status side | `acb0487` |
| 2026-11-16 | N4 — `npm run compare`: every route at three sizes on one page, with flags | `08a9c25` |
| 2026-11-16 | N5 — fire from GitHub (built; waits for his deploy key) | `65bd575` |
| 2026-11-16 | N7 — `docs/EXIT-ORACLE.md` | `0a78fcb` |
| 2026-11-22 | N8, N9, N10 — no boat and no chat bell on a phone; his Bandcamp on /playlists | `b0514d9`, `5ac6293` (not pushed) |
| 2026-11-22 | N12, N13 — the laptop's music on the radio (80 tracks); the label sheet of every song | library (no commit); `5ac6293` for the script |
| 2026-11-22 | N14, N15 — `docs/PHONE-APP.md`, `docs/DESIGN-HANDOFF.md` | (this commit) |

## Touch-ups chosen by Ortis, 2026-11-16 (night) — **built 2026-11-17** (`74b3f86`): T1, T2, T4; T3 superseded (« the notifications should only be accessible to me »: the bell is in the Booth)

« Homogenize with the rest of the experience » — his four answers, to build next (one commit, before/after pictures):

| # | What | His choice |
|---|---|---|
| T1 | The Booth desk's Music / Line / Status tabs | **A switch like ZONE \| ECHO** (joined, slanted, the open side filled teal) |
| T2 | The Line side's rows | **Keep the cards.** (Mine to add: the sender's character in each card as on the Antenna, corners squared like the world's panels, the « kept … » hint moved into the note) |
| T3 | « tell me when someone writes » on the Antenna | **A bell button** beside Join (« Tell me » / « On · stop »), and beside change · leave once joined |
| T4 | The Status side | **Three lamps on top** (GitHub · Site · Tower: green same commit, red behind, grey unknown), the sentence under them, then the rows |

Also: the Status side's CSS classes share the `sp-` prefix with the Spotify deck — rename them (`stat-`). The smoke's label checks for the notify link move with T3.
Fire from GitHub: the deploy key pair exists on the laptop (`~\.ssh\radio-tower-github`, made 2026-11-16); steps 3–6 of `FIRE-FROM-CLOUD.md` are his.

## Designs waiting for his look (2026-11-17)

| # | What | Where |
|---|---|---|
| D1 | **The dials behind the side menus**: a cassette reel behind Zone's tags (turns one tooth at each change of page), an engraved 1920s globe behind Echo's (turns 30°) | **His word, 2026-11-18: no** (« soulless », photo-real objects on a pared-back ground; keep the semicircles). **Redrawn flat with MB-01, 2026-11-18** (`a460e13`) |
| D2 | **Fire from GitHub**: the tower half is done (2026-11-17) | his half: the `TOWER_DEPLOY_KEY` secret on GitHub (`docs/FIRE-FROM-CLOUD.md` step 5), then Actions → fire → Run |

## The front menu: the boat and the mood board (2026-11-18)

Two requests the same night, about the same front.

**The boat.** Ortis, 2026-11-18: « Make an elaborate version of the menus following the Persona 5 smooth transition
between different angles through a stop in time of a scene in motion that indicates you will continue it after your
decision … each window is a very smaller part of an ensemble that is not just a 2D plane. The ensemble scenery is an
old Chinese traditional boat floating in the middle of an Asian fjord of what may look like Thailand, but with the most
Chinese code inspiration, and round the mountaintops with a gentle, stable lake background. In the boat is a radio
station. Which plays on a laptop screen, which is what we enter with. Then if you go into playlists, it has the form of
a little phone that's on the table, antenna. You look to the right and there's like a communication device, maybe we do
this in the first person, or someone that's sitting down in that boat in like a hammock … have it for tonight as a
design proposal, and how all of this would work. »

**The mood board.** Then his creative-direction session's brief, [`design/MOODBOARD-globe-trotter.md`](./design/MOODBOARD-globe-trotter.md)
(copied from his Downloads, unchanged): « the creative vision … You decide the implementation. » Persona 5's menu
grammar for Zone, its black/white/red look for Echo, Scott Pilgrim's select screen, the texture of the Bandcamp labels
he follows. « This board is about motion, selection and personality, not a rebuild. »

**How they fit.** The board works on today's map and its items are ready to build now. The boat is a new shell for the
same pages and waits for his answers. Neither blocks the other: what the board builds (the selection, the caption, the
entrances, the empty cover) lives in the menus and the pages and would move into the boat as it is. One real
difference: the boat's prototype took Persona's mechanics only, in ink and mist; the board puts Persona's look on Echo
and its menu mechanics on Zone. That answers the boat's question on how far the Persona nod goes: if the boat is built,
its menus follow the board.

**His correction, the same night, on the Antenna:** « The antenna and the phone, I mean, are two different things. The
antenna and the chat room should live on the side of the boat. It's like a big, maybe another computer, or you can see
the antenna transmitting. Maybe it has like three modes. It's a bunch of machines and servers come together. There's
very few screens or just small ones with the essential stuff written. The three modes of the antenna. Maybe it's like a
cursor that has like the very top position, or 45 degrees to the right and 45 more with the three streams. And then
there's like electric cables coming out of it, and it's a zoom that connects to the digital world where the characters
live and the chat lives. »

| # | What | State | Needs |
|---|---|---|---|
| F1 | **The boat**, as the front menu: the windows become things on a boat on a karst lake (laptop = Radio, where you arrive; the little phone = Playlists; the machines on the boat's side = Antenna: a transmitting mast, servers with few small screens, a selector with three positions (straight up, 45° right, 90° right) for the three streams, and cables whose zoom leads into the digital world where the characters and the line live; the hanging scroll = Ondes; the lantern = Booth; the desk behind you = Echo), and the camera moves between them, stopping the scene while you choose | **Live behind `?boat=1`, 2026-11-18** (« Board the boat » in the map's header; never the default; `?boat=0` back). Before that, the **proposal**: a working prototype (CSS 3D boat and a canvas lake, no library, 60 fps headless at 1440 and 390 wide), concept frames, a build plan and the tests' state, on a private page (https://claude.ai/artifact/UXd4Cfrnzo1a2m9TjuHg7C); copy in `Radio Tower\Claude outputs\boat-station-2026-11-18\`. Proposed order: tests first (`TESTS-REVIEW.md` sections 4 then 3), the 3D camera behind `?boat=1`, the shell, the stop in time, phones, art, the switch | **needs Ortis**: go or not; first person or someone in the hammock; Echo at the stern or a second boat; a sound for the lake or none; a night look |

**Ready to build, from the board**, in its order. Each on its own branch with a preview; nothing reaches `main`
until he writes « push live » (the board's rule; the « site-desk rules » it mentions are not in this repo).

| # | What | Size | Where it starts |
|---|---|---|---|
| MB-01 | **Built 2026-11-18** (`a460e13`). **Selection shard**: one jagged clip-path shape with a hard offset copy in the second colour sits behind the selected tab or item and jumps to the next one (120–180 ms, slight overshoot, a new shape each time); the label grows a little and tilts the other way. Replaces the amber outline on the active tab. Zone's tabs and dial, Echo's tags, the Everything / Chill / Energy filter, Echo's tag chips; arrows move it, focus matches it, reduced motion just shows it | M | `site/js/world/tags.js`, `dials.js`, `site/css/world.css` |
| MB-03 | **Built 2026-11-18**. **Track-change caption**: on the station's track change (not a timer), a skewed name tag and a tilted black polygon slide in from the side, the title scrambles then settles, the cover bleeds in; about 5 s; `aria-live="polite"`; reduced motion: a fade | M | `site/js/player.js`, `site/js/ui/minibar.js` |
| MB-10 | **Built 2026-11-18**. **No blank square on air**: art shown clean when there is some; without art or artist, a generated cassette or CD-ROM label, a barcode from the track id and a camcorder timestamp of its start, and « Artiste inconnu » rather than « Unknown artist ». The track on air at 02:05 on 18/11 had neither | S–M | `site/js/ui/covers.js` |
| MB-05 | **Built 2026-11-18**. **Zone ⇄ Echo channel flip**, ≤ 300 ms: diagonal wipe (cyan to red), a frame or two of RGB tear, static, then the other world; the address changes and back / forward replay it; reduced motion: an instant swap | M | `site/js/world/world.js`, `camera.js` |
| MB-02 | **Built 2026-11-18**, on the Antenna. **Lane select**: the lanes as a cast on a stage (Scott Pilgrim's select screen, drawn from scratch), each lane's card and accent, ▲ ▼ or swipe to cycle, the listeners as lit join slots; one thumb on a phone, never interrupts playback | L | `site/js/ui/channels.js` |
| MB-07 | **Built 2026-11-18**. **A different entrance for each section** (the board's table: Radio drops in, Ondes sweeps on a curve, the Booth slides up like a drawer, the Une stamps in…), each under 320 ms and interruptible | M | `site/js/world/world.js`, the pages |
| MB-04 | **Built 2026-11-18**. **Marquee band**: the active section's name (or the track) repeating slowly behind Zone's panel header; Echo's latest headline as a crawl under the masthead; pauses on hover and focus | S | `site/css/world.css` |
| MB-08 | **Built 2026-11-18**. **Side text on scroll** in Echo's long reads: pull quotes and captions slide in from alternating sides, CSS scroll-driven animation under `@supports`, nothing moves inside a paragraph | S | `site/css/rooms.css`, `site/js/pages/articles.js` |
| MB-09 | **Built 2026-11-18**. **Date badge** on Zone from the station's clock (Paris): big day number, weekday, MATIN / APRÈS-MIDI / SOIR / NUIT with a small Japanese line | S | `site/js/world/world.js` |
| MB-06 | **The Atlas as an overworld**: numbered places on paths, the selected one's name in a banner, a list for small screens and screen readers. Settle together with W5 (the Atlas rethought), which waits on his A or B | L | `site/js/pages/atlas.js` |

Notes for whoever builds these:
- The board's guardrails hold for every item: nothing copied from Persona, Atlus or Scott Pilgrim (logos, art,
  textures, fonts; the repo is public), no rehosted Bandcamp art, body text straight and at least AA, animate only
  `transform`, `opacity` and `clip-path`, playback never paused or desynced, reduced motion everywhere.
- The board suggests GSAP's SplitText and ScrambleText for MB-03. That would be a front-end dependency on a site with no
  build step: a hand-rolled scramble is a few lines; if GSAP is used anyway, a `DECISIONS.md` line first.
- Its four open questions (« Futahero », Japanese lines translated or decorative, which lanes are the cast, UI sounds)
  do not block anything.


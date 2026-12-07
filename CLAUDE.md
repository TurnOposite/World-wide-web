# Radio Tower

A website playing music from a small server. One synced stream — everyone who
opens it hears the same track at the same second, no account required. It
began on a Raspberry Pi; the Pi was retired on 2026-11-10 and its kit is kept,
not run, in [`archive/pi-kit/`](./archive/pi-kit/README.md). The station lives
on the Oracle server and the site on Vercel ([`docs/LIVE.md`](./docs/LIVE.md)).

## Coming back after a break?

**→ [`docs/PICK-UP-AGAIN.md`](./docs/PICK-UP-AGAIN.md)** is one page and assumes
you remember nothing — but it was written 2026-08-28, for the Pi, when the
project went on hold. For the station as it runs today start with
[`docs/LIVE.md`](./docs/LIVE.md); the Pi paths it names are now under
`archive/pi-kit/`.

**New since 2026-09-23:** the tower can be plugged in *anywhere* and come
back online on your own domain by itself (setup hotspot + phone page for a
Wi-Fi it has never seen, a Cloudflare Tunnel token on the SD card, a
watchdog) — **[`archive/pi-kit/pi/anywhere/README.md`](./archive/pi-kit/pi/anywhere/README.md)**
(archived with the Pi kit, 2026-11-10). And the
site has three new rooms — **Library** (essays on a bookshelf, the thesis,
the network-map room), **Photos**, **Crates** — fed by
[`collections/collection.json`](./collections/collection.json).

**Live since 2026-10-08:** the site on Vercel in tower mode, the music on the
Oracle server at `https://129-151-227-129.sslip.io` —
**[`docs/LIVE.md`](./docs/LIVE.md)** (one channel, the daily programme since
2026-10-14; rate limits on the public API).

**New since 2026-11-10 — the Antenna: the streams and the telegraph line.**
The window that was Zone's Atlas is the Antenna (`site/js/pages/antenna.js`,
/antenna). It holds the dial — Everything, and two streams, Chill and Energy,
that ship empty and are filled by folders (`STREAMS` in
`server/lib/channels.js`; `folders`, `match: "any"`, `keepEmpty`) — and the
telegraph line, the one chat room (`server/lib/telegraph.js`,
`site/js/ui/telegraph.js`; icons in `site/assets/telegraph/`). It is the
first thing listeners write to the tower: read the 2026-11-10 entry of
`docs/DECISIONS.md` before touching it, and
[`docs/plans/PLAN-chat-and-moods.md`](./docs/plans/PLAN-chat-and-moods.md)
for what is next.

**→ The to-do list is [`docs/BACKLOG.md`](./docs/BACKLOG.md)** (since 2026-11-13):
every request of Ortis's not on the site yet, what each waits on, and the
order to take them in when he says to spend usage on it. Read it before
choosing what to work on; add to it what you leave undone.

**New since 2026-11-16 — the handoff's seven items (N1–N7).** The tower's log of the line is the station's to
read: `GET /api/telegraph/log`, restore and un-silence behind the key, the Booth's « Line » side
(`site/js/ui/line-admin.js`); each message is logged with the track on air and a per-day sender tag
(`server/lib/telegraph.js` — read its header before touching it). Notifications: an ntfy topic for Ortis's
phone and Web Push for listeners who ask (`server/lib/notify.js`, `server/lib/webpush.js`,
`site/js/ui/push.js`, `site/sw.js`; **[`docs/NOTIFICATIONS.md`](./docs/NOTIFICATIONS.md)**). `npm run status`
and the Booth's « Status » side say whether GitHub, Vercel and the tower are on the same commit
(`/api/health` carries `commit`). `npm run compare` puts every route at three sizes on one page.
`.github/workflows/fire.yml` updates the tower from GitHub once the self-test is green — **off until Ortis makes
the deploy key** ([`docs/FIRE-FROM-CLOUD.md`](./docs/FIRE-FROM-CLOUD.md)). The way off Oracle:
[`docs/EXIT-ORACLE.md`](./docs/EXIT-ORACLE.md) (a plan).

**New since 2026-12-07.** The telegraph line keeps every message, in public, for good (« publicly keep
messages forever »): the room never empties, holds them all, a page reads back with « Earlier on the line »
(`?before=`), and taking one off leaves it only in the private log. Tempo, fed by `server/data/tempo.json`
(measured on the laptop by `node library/tempo.mjs`), is a search on Ondes since that evening: « The repertoire »
(`site/js/ui/repertoire.js`, `GET /api/repertoire`) — six bands, the labels, each song's airings over the next week.
The Antenna's slider is archived and the tempo channels (`TEMPO_BANDS`) are off unless `"tempo": true`. The phone's mini-player
shows the line's latest telegram. The first boat (`?boat=1`) is in `archive/first-boat-2026-12-07/`;
`?boat=1` boards the painted boat.
Walking the painted boat: W A S D at a stop (`site/js/boat2/walk.js`, three.js vendored in `site/vendor/three/`,
a model per look textured in Blender, `site/assets/boat3/boat-<look>.glb`, made by `scripts/boat3d/` — its README),
still near a stop or Esc settles back onto it; the cursor at an edge, a drag (thrown, it coasts) or a click on nothing
(mouse-look) turns the view.

**New since 2026-11-13.** The telegraph line emptied every morning at 05:00
Paris until 2026-12-07 (`TELEGRAPH_RESET=05:00` still does; `dailyReset` in `server/lib/telegraph.js`; the
tower's log is kept). The Livre miroir turns back from the pond to its
introduction. `npm run repeats` (and a weekly GitHub run) warns when the same
song — or two files of one recording — comes round within 3 hours.

**New since 2026-11-11 — the cast.** Joining the telegraph line is a character
select (`site/js/ui/cast.js`): eight characters of the station's own as pixel
grids in code, four looks each; slide to choose who, slide again to change
their clothes. The choice is an icon name (`cast.<character>.<look>`), so the
tower is unchanged; the mini-player shows it on every page. The characters
are original on purpose — `docs/DECISIONS.md`, 2026-11-11.

**New since 2026-10-14 — the daily programme, and colours from the cover.**
The tower no longer shuffles one loop: a day runs from 05:00 Paris time,
favourites daily, the loop every two days, the albums mixed in turn, long
mixes spaced out — `server/lib/programme.js` (`DailyStation`), switched on
by the `programme` block in `channels.json`. The rules, in Ortis's terms:
**[`docs/PROGRAMME.md`](./docs/PROGRAMME.md)**. The site's visuals take
their colours from the cover on air (`public/cover-palette.js`).

**New since 2026-10-13 — the laptop, the nightly update, album zips.** The
self-test runs on Ortis's Windows laptop (LF line endings forced by
`.gitattributes`; no `python3` needed; Chrome/Edge found; **ffmpeg must be on
PATH** for the audio stages). The tower's nightly update goes on air only with
code whose self-test passed on GitHub, and rolls back a commit that does not
answer (`deploy/cloud/update.sh`). The library bot opens Bandcamp album zips
with Node (`library/zip.mjs`, `bot.mjs albums`) and runs from this copy against
`Radio Tower\music` — **[`docs/LIVE.md`](./docs/LIVE.md)**.

**New since 2026-10-07 — channels, the library bot, the cloud tower.** The
station plays several synced channels from one library (Mashup, Long mixes,
one per playlist folder — `server/lib/channels.js`). `library/bot.mjs` keeps
`music/` in the shape of Ortis's Spotify playlists and sends new songs to the
tower (**[`library/README.md`](./library/README.md)**). The tower now lives on
an Oracle Cloud Always Free server — **[`deploy/cloud/README.md`](./deploy/cloud/README.md)**.

**New since 2026-09-26 — the cloud edition.** The station also runs as a
static website with no server: every browser computes the programme with the
same `Station` class, the DJ's reorders live in `site/station/control.json`
in the GitHub repo, and the site adds an Atlas, the Écrits and the Portfolio
around the radio. **[`docs/CLOUD.md`](./docs/CLOUD.md)** is the plan and the
architecture; **[`docs/GO-LIVE.md`](./docs/GO-LIVE.md)** is the one page for
putting it on GitHub Pages. The Pi version is unchanged and still supported.

## Read this first

**→ [`BRIEF.md`](./BRIEF.md) is the standing guide for this project.** It holds the
original request verbatim, the decisions already locked in, the single idea the
architecture rests on, and the rules every contributor follows. Open it before
you write code. Every agent in `.claude/agents/` is told to do the same.

Then skim, in order:

1. [`docs/ARCHITECTURE.md`](./docs/ARCHITECTURE.md) — how the station clock works
2. [`docs/DECISIONS.md`](./docs/DECISIONS.md) — why things are the way they are
3. [`docs/BACKLOG.md`](./docs/BACKLOG.md) — what Ortis asked for that is not built yet, in order;
   [`docs/ROADMAP.md`](./docs/ROADMAP.md) — the older ranked engineering list
4. [`docs/WORKLOG.md`](./docs/WORKLOG.md) — what previous runs already did
5. [`docs/PLANNING.md`](./docs/PLANNING.md) — where this is heading, and whether
   that's still the right way

How the four docs divide up: **DECISIONS** is why the code looks like this,
**WORKLOG** is what each run did, **PLANNING** is the standing-back verdict on
direction, **ROADMAP** is the ranked consequence of all three.

**[`docs/README.md`](./docs/README.md) is the index** — which file answers which
question, and which of two overlapping documents is the current authority. When
you are unsure whether a doc has been superseded, that table is the answer.

## The rule that matters most

Run the self-test before and after every change:

```bash
bash scripts/build-test.sh
```

It boots a real server against generated audio, exercises the HTTP surface,
checks the schedule is deterministic, and drives the player in a real browser.
Green before your change and red after means **your change is wrong**. Do not
weaken a test to make it pass.

**On Ortis's laptop, only the part the change touches** (since 2026-12-07, BRIEF rule 2):
`SITE_SMOKE_ONLY=tower bash scripts/build-test.sh` (parts: `pages`, `world`, `phone`, `dist`, `tower`), or
`npm test` for a change no browser loads. GitHub runs the whole self-test on the branch before `main`.

## Commands

```bash
npm install            # once
npm start              # run the station on :8080
npm run dev            # same, with --watch
npm test               # unit + integration tests
npm run scan           # what does the library look like to the tower?
npm run scan -- --list # …and print every track
npm run healthcheck    # one-screen status of a running station
npm run selftest       # the full build-test.sh
npm run collections    # does collections/collection.json match the files on disk?

npm run layout         # the site's map: where each page's window stands, the past online or not (docs/ATELIER.md)
npm run layout -- swap atlas playlists   # …move, nudge, size, tilt, tag, online, offline, check
npm run past -- snapshot v3 <ref>   # freeze a version of the site under past/
npm run fire -- --dry-run           # publish now: GitHub → Vercel → the Oracle tower (fire.cmd; asks before sending)
npm run status                      # GitHub, Vercel and the tower on one screen: commits, self-test, health, the line (-- --repeats 14)
npm run compare                     # every route at 1440×900, 390×844 and 375×667 on one page, with flags (-- --label before)

npm run site           # the static site on :8090 (add -- --fixtures DIR for local audio; ?atelier=1 to move pages)
npm run site:build     # assemble dist/ (what GitHub Pages serves)
npm run site:smoke     # drive the static site in a real browser (also stage 7 of the self-test)
npm run cloud:check    # is site/station/library.json valid?
npm run cloud:live -- https://NAME.github.io/radio-tower/   # after going live: page, audio, queue — from outside
npm run preview        # the private claude.ai preview → dist-preview/ (test tones, shared-database booth)
npm run preview:smoke  # drive that preview through a stand-in claude.ai host
node scripts/site-card.mjs  # re-draw the link-preview card (site/assets/share-card.jpg) after changing places, origin or palette
```

The static site lives in `site/` and has no bundler either: `scripts/site-build.mjs`
only copies. `site/js/lib/*` are **generated copies** of `server/lib/schedule.js`,
`server/lib/payloads.js`, `public/viz.js` and `public/queue.js` — edit the
source and run `node scripts/site-sync.mjs`; a test fails if they drift.

Changing what is *playing* — as opposed to what the station is — happens in the
booth, which is standalone and needs none of the above:

```bash
cd dj
node dj.mjs status                 # on air, upcoming, what can legally be moved
node dj.mjs doctor                 # is the station even reading the right folder?
node dj.mjs emit "night drive"     # a Spontaneous Emission
node dj.mjs clear                  # back to the station clock
node --test test.mjs               # the booth's own 11 tests
```

Deployment: the site deploys from `main` on Vercel once GitHub's self-test
passes; the tower takes `main` every night (`deploy/cloud/update.sh`), or at
once with `npm run fire` — [`docs/LIVE.md`](./docs/LIVE.md) and
[`docs/ATELIER.md`](./docs/ATELIER.md). The Pi's installer and tunnel scripts
are in `archive/pi-kit/`.

## Conventions

- **ES modules everywhere.** `"type": "module"`. No CommonJS, no transpiler.
- **No build step on the front end.** `public/` is plain HTML/CSS/JS served as-is.
  If you reach for a bundler, you have left the design of this project.
- **Dependencies are a cost.** Two runtime deps today (`express`,
  `music-metadata`). Adding a third needs a line in `docs/DECISIONS.md` saying why.
- **A small machine is the target.** The rule was written for a Pi Zero 2 W
  (512MB RAM, slow USB reads) and is kept as a discipline on the cloud tower:
  no transcoding per request, no second copy of the library in memory.
- **Comments explain *why*, not *what*.** The code says what it does.
- **Never commit audio.** `music/` is gitignored; real libraries live at `MUSIC_DIR`.
- **Append to `docs/DECISIONS.md` and `docs/WORKLOG.md`.** Never rewrite history there.

## Embedded tooling

This project carries its own agents, skills and slash commands in `.claude/`, so
they travel with the folder rather than living in one conversation:

| Kind | Name | Use |
|---|---|---|
| Agent | `tower-planner` | Stands back: reviews what's built against the goal, re-ranks the backlog (and the older roadmap), provisions tooling. No code |
| Agent | `tower-builder` | Picks the next backlog item, implements it, proves it with the self-test |
| Agent | `tower-auditor` | Read-only review: correctness, security, Pi-fitness |
| Agent | `tower-scout` | Researches one bounded question and writes up options; changes no code |
| Agent | `tower-dj` | Changes what is *playing*: reads the MP3s, drives the queue over the Pi bridge, fires a Spontaneous Emission. Changes no code |
| Agent | `tower-roamer` | Keeps the tower online anywhere: known Wi-Fi, unknown Wi-Fi (setup hotspot + phone portal), your domain, the watchdog. Owns `pi/anywhere/` and `pi/wifi/` |
| Agent | `tower-curator` | Decides what the Library / Photos / Crates rooms publish, and makes it safe to publish (student IDs, GPS, faces, raw data). Owns `collections/` |
| Skill | `tower-dj-booth` | Operating the booth in `dj/` — moods, the permutation rule, and how to read a refusal |
| Skill | `tower-selftest` | How to run and read the self-test, and how to fix common failures |
| Skill | `tower-station-clock` | The sync model, with the invariants that must not break |
| Skill | `tower-deploy` | Publishing: GitHub → Vercel → the Oracle tower (`fire`, the nightly update, fire from GitHub), verifying live, the tower's shell |
| Skill | `tower-anywhere` | The go-anywhere kit: boot order, the invariants, the status file, how to prove a change off-Pi |
| Skill | `tower-curate` | The publishing pipeline and privacy rules for the three rooms |
| Skill | `tower-mobile-check` | Proving the player on a phone: what emulation can't settle, the iOS Safari hazards, the physical-device checklist |
| Command | `/tower-status` | Where the project stands right now (`npm run status`) |
| Command | `/tower-work` | Do one full improvement cycle, end to end — the first open item of `docs/BACKLOG.md` |
| Command | `/tower-online` | Is the tower set up to come online anywhere? What works, what only the Pi can prove |
| Command | `/tower-curate` | Add / remove / fix what a room shows — shortlist, scrub, publish |

> The six rows added 2026-09-23 (`tower-roamer`, `tower-curator`,
> `tower-anywhere`, `tower-curate`, `/tower-online`, `/tower-curate`) were
> written from Cowork, which may not write into `.claude/`. Until Ortis runs
> the three copy commands in
> [`archive/pi-kit/claude-tooling-to-install/README.md`](./archive/pi-kit/claude-tooling-to-install/README.md)
> (archived with the Pi kit on 2026-11-10, never installed),
> they live there instead.

The account-level plugins (`engineering`, `desktop-commander`, `wix`, `canva`,
`box`, `pdf-viewer`, `adobe-for-creativity`, `productivity`, `postiz`,
`cowork-plugin-management`) are enabled for every session, so their skills —
`engineering:code-review`, `engineering:testing-strategy`,
`engineering:deploy-checklist`, `engineering:debug`, `engineering:system-design`
— are available here without extra setup. Use them; that is what they are for.
Each agent file ends with the short list of which ones are *its* to reach for;
those lists are the specific instruction, this paragraph is the general one.

## The folders that are not the station

| | |
|---|---|
| `dj/` | **the booth.** Standalone, zero dependencies, its own `CLAUDE.md` and its own permission fence. `cd dj && claude` runs the DJ on its own; it cannot write to `server/`, `public/`, `scripts/`, `tests/`, `docs/` or `music/`. It changes the *programme*, never the station |
| `collections/` | **the rooms' content.** `collection.json` is the only thing that decides what is published; `_review/` and `_incoming/` are working folders the server refuses to serve. Personal material — see the `tower-curate` skill before adding anything |
| `archive/` | kept for reference, never run: `pi-kit/` — the Raspberry Pi's installer, network kit, USB and mix-splitting tools and their tests, moved there on 2026-11-10 (its `README.md` says what was where). Nothing here is referenced by code, and it is not the site's Archive window |

The division: **`tower-builder` changes the station. `tower-dj` changes what it
is playing.** If a DJ session finds something that needs a server change, it
files it and stops — reaching one folder up is the failure mode `dj/`'s
permission fence exists to prevent.

## Working style expected here

Small, complete, verified steps. One coherent improvement per run, tested, with a
dated line in `docs/WORKLOG.md`. A half-finished feature left behind is worse than
no feature. If something is genuinely ambiguous and Ortis is reachable, ask; if he
is not (a scheduled run), pick the most reasonable option, state the assumption in
the worklog, and continue.

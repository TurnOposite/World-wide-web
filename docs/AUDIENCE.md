# Who listens, from where and when

Ortis, 2026-12-15: « establish a log of who's listening from where, to start getting stats in peak hours ».

## Where to read it

- **The Booth → « Listeners »** (behind the station key, like Status): who is on now and from where; over 24 h,
  7 days, 30 days or everything, the number of listeners and sessions, the hours listened, the most at once and
  when, the peak hours (Paris time), the hours of the day as 24 bars, the countries, the devices, the streams, and
  the days one by one. « Download every session (CSV) » gives the whole log for a spreadsheet.
- **`npm run audience`** prints the same in a terminal (`-- --days 30`, `-- --days all`, `-- --csv out.csv`,
  `-- --json`). It finds the tower and the key where `bot.mjs publish` does (`library/tower.json`), or in
  `TOWER_URL` / `TOWER_KEY`.
- **The « someone tuned in » notification** now says where from, in its title (« A Mac just connected from France »), and under it the stream they tuned in to and the song on it at that moment.

## What is counted

A **session** is a run of polls from one browser while it plays: it opens on the first, and ends when the player
has been quiet for 45 s (paused, closed, gone). The player already sends, every 10–15 s, whether it plays and a
random id this browser keeps (`device`) — the same polls the listener count and the notification use. Nothing new
is sent by the site.

One line per session in `audience.jsonl`, beside the tower's library cache (on Oracle:
`/srv/radio/cache/audience.jsonl`, beside `CACHE_FILE`):

```json
{"start":"2026-12-15T20:02:11.000Z","end":"2026-12-15T20:41:30.000Z","minutes":39.3,"country":"FR","device":"iPhone","stream":"all","who":"3fa9c2e10b","own":false}
```

- **country**: from the listener's address, looked up on the tower when the session opens. The address itself is
  not written anywhere. `null` when the table does not know it.
- **who**: a salted hash of the browser's id, so the same listener coming back counts once. The salt
  (`audience-salt`, beside the log) is made once and never leaves the server.
- **device**: the kind only (iPhone, Android phone, Mac, Windows computer…), from the user agent; the user agent
  itself is not kept.
- **own**: the station's own devices (the Booth was unlocked there). Kept in the log, left out of the figures.

Peak hours come from the sessions themselves: each covers the minutes it lasted, so « the average number
listening at 21:00 » is the minutes listened in that hour of the day divided by 60 and by the days in the period.

A restart (fire, the nightly update) closes the sessions under way where they were last heard, so none is lost;
the next poll opens a new one.

## The country table

DB-IP's free « IP to Country Lite », updated monthly, licensed CC BY 4.0. The tower fetches it itself
(`https://download.db-ip.com/free/dbip-country-lite-YYYY-MM.csv.gz`, no account, no key), keeps only the IPv4 rows
in `geoip-country-v4.csv` beside the log, and looks again each day whether a month has passed. IPv4 is enough: the
tower's name, `129-151-227-129.sslip.io`, resolves only to an IPv4 address. The licence asks for a link to
db-ip.com where the results are shown: the Booth's side carries « IP Geolocation by DB-IP ».

## Settings

| Variable | Default | |
|---|---|---|
| `AUDIENCE` | on | `0` turns the log off |
| `AUDIENCE_LOG` | `<cache dir>/audience.jsonl` | `none`: memory only (lost on restart) |
| `AUDIENCE_TZ` | `Europe/Paris` | the clock for hours and dates |
| `GEOIP` | on | `0`: no countries, no download |
| `GEOIP_FILE` | `<cache dir>/geoip-country-v4.csv` | |

## Not done

- **A line on the site saying so.** The site has no privacy notice today. Listeners' addresses are processed to
  find a country and dropped; a sentence somewhere visible (the Booth? the About?) would say it plainly. Ortis's
  call on where and in which words.
- **Visits that do not play.** Only listening is counted. Page visits and which post brought people (« referrers »)
  are what Vercel Web Analytics would add (R5's other option): a switch in Vercel and one script line.

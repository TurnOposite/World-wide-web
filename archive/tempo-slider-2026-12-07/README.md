# The Antenna's tempo slider (2026-12-07, morning to evening)

`tempo.js` was `site/js/ui/tempo.js`: a fader under the Antenna's dial (Any · Slow · Mid · Fast) that tuned the tower's
tempo channels (`TEMPO_BANDS` in `server/lib/channels.js`). Built at the night's « fire off … W2 », live on `bd64212`.

The same evening Ortis found it « really out of place » on a window already crowded, and had read it as a control that
speeds the song up or down. He moved the tempo to Ondes, as information rather than tuning: the repertoire
(`site/js/ui/repertoire.js`), six bands as buttons, a search, the labels, and when each song is on air over the next
week. The channels are off unless `"tempo": true` in channels.json. See `docs/DECISIONS.md`, 2026-12-07 (evening).

Nothing imports this file. Kept rather than deleted.

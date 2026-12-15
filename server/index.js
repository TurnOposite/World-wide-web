/**
 * Radio Tower — entry point.
 *
 * Boots the station: scans the library, builds the clock, serves the player
 * and the API, and keeps rescanning in the background so newly dropped MP3s
 * join the rotation without a restart.
 */
import express from 'express';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createServer } from 'node:http';
import config, { ROOT } from './config.js';
import { scanLibrary } from './lib/library.js';
import { Station } from './lib/schedule.js';
import { ChannelSet, DEFAULT_CHANNEL_SPEC, streamSelection, withStreams, withTempo } from './lib/channels.js';
import { DailyStation, DEFAULT_PROGRAMME, withPace } from './lib/programme.js';
import fs from 'node:fs';
import { Listeners } from './lib/listeners.js';
import { Audience } from './lib/audience.js';
import { GeoIP } from './lib/geoip.js';
import { RateLimiter, rateLimit, isLoopback } from './lib/ratelimit.js';
import { apiRouter } from './routes/api.js';
import { Collections, isPrivatePath } from './lib/collections.js';
import { Telegraph, dailyReset } from './lib/telegraph.js';
import { LineNotifier, ListenAlert, PushStore } from './lib/notify.js';
import { ReplyListener } from './lib/reply.js';
import { readCommit, readRepo } from './lib/commit.js';

const VERSION = '0.1.0';

/** What fills Chill and Energy, from his label sheet (server/data/streams.json, docs/STREAMS.md). */
const STREAM_SELECTION = (() => {
  try {
    return streamSelection(JSON.parse(fs.readFileSync(path.join(ROOT, 'server', 'data', 'streams.json'), 'utf8')));
  } catch (err) {
    console.warn(`[channels] server/data/streams.json: ${err.message} — the streams take only their folders`);
    return streamSelection(null);
  }
})();

/**
 * The channel spec: library/channels.json beside the music if there is one
 * (CHANNELS_FILE overrides where to look), else the default — Mashup, Long
 * mixes, one per crate, Everything. Read once per scan, so editing it takes
 * effect at the next rescan; a broken file falls back to the default rather
 * than taking the station off air.
 */
function readChannelSpec() {
  const file = config.channelsFile;
  try {
    // A tower with a channels.json of its own also carries the two streams, Chill and Energy, unless that
    // file defines them itself or says `"streams": false` (channels.js STREAMS). The default dial stays as it is.
    // …and the tempo slider's bands (channels.js TEMPO_BANDS, 2026-12-07), which stay off the dial and empty — so
    // unlisted — until server/data/tempo.json has measured songs for them.
    if (file && fs.existsSync(file)) return withTempo(withStreams(JSON.parse(fs.readFileSync(file, 'utf8')), STREAM_SELECTION));
  } catch (err) {
    console.warn(`[channels] ${file}: ${err.message} — using the default channels`);
  }
  // The tempo bands come with the default dial too: off the dial, and listed only once songs carry a tempo.
  return withTempo(DEFAULT_CHANNEL_SPEC);
}

/**
 * The tower's own programme. A spec with a `programme` makes it the daily
 * one (server/lib/programme.js, docs/PROGRAMME.md): a broadcast day from
 * 05:00 Paris time, favourites daily, the albums in rotation. Without one,
 * the single shuffled cycle it has always been. Decided once, at start:
 * switching between the two models moves the clock, so it waits for a
 * restart; editing the rules does not — they take over at the next day.
 */
const bootSpec = readChannelSpec();
/** More often / less often, from his label sheet (server/data/pace.json, 2026-11-22): in the code, so a push carries it. */
const PACE = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'server', 'data', 'pace.json'), 'utf8')); } catch { return null; }
})();
const programmeOf = (spec) => {
  const p = spec?.programme === true ? DEFAULT_PROGRAMME : spec?.programme || null;
  return p ? withPace(p, PACE) : null;
};
const stationOpts = { epoch: config.stationEpoch, gapSeconds: config.gapSeconds, name: config.stationName };
const station = programmeOf(bootSpec)
  ? new DailyStation([], { ...stationOpts, programme: programmeOf(bootSpec) })
  : new Station([], stationOpts);

const channels = new ChannelSet({
  spec: bootSpec,
  station: { epoch: config.stationEpoch, gapSeconds: config.gapSeconds, name: config.stationName },
  main: station,
});
const listeners = new Listeners({ ttlMs: config.listenerTtlMs });
const collections = new Collections({ dir: config.collectionsDir });
// The telegraph line: the chat room. Off (null) with TELEGRAPH=0.
// It empties every morning at config.telegraphReset (05:00 Paris), unless TELEGRAPH_RESET=off.
const telegraph = config.telegraph
  ? new Telegraph({ logFile: config.telegraphLog, keep: config.telegraphKeep || Infinity, logMaxBytes: config.telegraphLogMaxBytes, logKeepDays: config.telegraphLogKeepDays, dayStart: dailyReset(config.telegraphReset, config.telegraphResetZone) })
  : null;

// Notifications for the line (server/lib/notify.js): the station's phone through ntfy, listeners who asked
// through Web Push. Nothing is sent unless one of the two is set up; neither can hold a message back.
function makeNotifier() {
  if (!telegraph) return null;
  const pushFile = config.telegraphPushFile || (config.telegraphLog ? path.join(path.dirname(config.telegraphLog), 'telegraph-push.json') : null);
  let push = null;
  if (config.telegraphPush && pushFile) {
    try {
      push = new PushStore({ file: pushFile, keys: config.vapidKeys, subject: config.publicSite || 'https://github.com/TurnOposite/World-wide-web', allowOrigins: config.telegraphPushAllow });
    } catch (err) {
      console.warn(`[notify] listeners' notifications are off: ${err.message}`);
    }
  }
  return new LineNotifier({ ntfyUrl: config.telegraphNotifyUrl, push, siteUrl: config.publicSite, gapMs: config.telegraphNotifyGapSeconds * 1000 });
}
const notifier = makeNotifier();
// « Someone tuned in », to the same phone — independent of the line: it needs only the ntfy topic.
const listenAlert = config.telegraphNotifyUrl && config.listenNotify
  ? new ListenAlert({ ntfyUrl: config.telegraphNotifyUrl, siteUrl: config.publicSite, gapMs: config.telegraphNotifyGapSeconds * 1000, ttlMs: config.listenerTtlMs, cooldownMs: config.listenNotifyCooldownMinutes * 60_000 })
  : null;

// Who listens, from where and when (server/lib/audience.js): a session per device that plays, one line each in the
// log; the country from the address, looked up here (server/lib/geoip.js) and the address dropped.
const geo = config.audience && config.geoip ? new GeoIP({ file: config.geoipFile }) : null;
geo?.ensure({ download: false });
const audience = config.audience
  ? new Audience({ file: config.audienceLog, geo, ttlMs: config.listenerTtlMs, saltFile: config.audienceLog ? path.join(path.dirname(config.audienceLog), 'audience-salt') : null })
  : null;

// Replies from the phone (server/lib/reply.js): what is published on TELEGRAPH_REPLY_URL goes on the line as the
// station's own, under the name and picture of the station's last message there. The station's words notify nobody.
function replyToLine(text) {
  if (!telegraph) return null;
  const last = [...telegraph.messages].reverse().find((m) => m.host);
  const out = telegraph.post({ name: last?.name || config.telegraphReplyName, icon: last?.icon ?? null, text, who: 'reply-topic', host: true });
  if (!out.ok) console.warn(`[reply] not put on the line: ${out.error}`);
  else notifier?.message(out.message);
  return out;
}
const reply = telegraph && config.telegraphReplyUrl
  ? new ReplyListener({ url: config.telegraphReplyUrl, notifyUrl: config.telegraphNotifyUrl, onText: replyToLine })
  : null;
if (notifier && reply?.enabled) notifier.replyUrl = reply.webUrl;

const state = {
  version: VERSION,
  // Which commit this is, and of which repository: read once, from git's own files (server/lib/commit.js).
  commit: readCommit(ROOT),
  repo: readRepo(ROOT),
  startedAt: Date.now(),
  lastScanAt: null,
  lastScanSkipped: [],
  scanning: false,
};

async function rescan({ useCache = true } = {}) {
  if (state.scanning) throw new Error('scan already running');
  state.scanning = true;
  const t0 = Date.now();
  try {
    const result = await scanLibrary({ musicDir: config.musicDir, cacheFile: config.cacheFile, useCache });
    const spec = readChannelSpec();
    if (station instanceof DailyStation) {
      station.setTracks(result.tracks, { programme: programmeOf(spec) || undefined });
    } else {
      station.setTracks(result.tracks);
    }
    if (Boolean(programmeOf(spec)) !== station instanceof DailyStation) {
      console.warn(`[programme] channels.json ${programmeOf(spec) ? 'now has' : 'no longer has'} a programme — that takes effect at the next restart`);
    }
    channels.spec = spec;
    channels.setTracks(result.tracks);
    state.lastScanAt = Date.now();
    state.lastScanSkipped = result.skipped;
    const hours = (result.totalSeconds / 3600).toFixed(1);
    console.log(
      `[library] ${result.tracks.length} tracks (${hours}h) in ${Date.now() - t0}ms` +
        (result.skipped.length ? ` — ${result.skipped.length} skipped` : ''),
    );
    for (const s of result.skipped.slice(0, 5)) console.warn(`[library] skipped ${s.relPath}: ${s.reason}`);
    return result;
  } finally {
    state.scanning = false;
  }
}

/**
 * @param {object} [opts]
 * @param {() => number} [opts.now] the budgets' clock, for tests
 */
export function createApp({ now } = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Behind cloudflared (the Pi) or Caddy (the cloud tower), both on this
  // machine: believe X-Forwarded-For only when it comes from loopback, so a
  // client talking to the port directly cannot pick its own address — which
  // the per-address budget below depends on.
  app.set('trust proxy', 'loopback');

  app.use((req, res, next) => {
    // The player is same-origin, but allowing cross-origin reads means someone
    // can embed the tower in their own page. That is a feature for a radio.
    res.setHeader('Access-Control-Allow-Origin', '*');
    // x-station-key: the booth on the website (another origin) sends the key
    // in that header; without it here, the browser's preflight refuses the
    // reorder before it ever reaches the tower.
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, X-Station-Key');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, OPTIONS');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Accept-Ranges, Content-Length');
    if (req.method === 'OPTIONS') return res.status(204).end();
    next();
  });

  if (config.rateBurst > 0) {
    // `now`: the budgets' clock — a test's, so a slow machine cannot earn requests back mid-burst (2026-11-17).
    const limiter = new RateLimiter({ capacity: config.rateBurst, refillPerSec: config.ratePerSecond > 0 ? config.ratePerSecond : 5, now });
    app.use('/api', rateLimit(limiter, { skip: (req) => isLoopback(req.ip) }));
  }
  app.use('/api', apiRouter({ station, listeners, config, state, rescan, collections, channels, telegraph, notifier, listenAlert, audience, geo, now }));

  // The files behind the University / Photos / Crates pages. Read-only, and
  // narrower than express.static on its own: `_review/` and `_incoming/` are
  // working folders that must never be reachable, and only the listed file
  // types are served at all (see isPrivatePath). `?download=1` turns any of
  // them into a download instead of an inline view.
  app.use('/collections', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (isPrivatePath(req.path)) return res.status(404).json({ error: 'not_found' });
    next();
  });
  app.use(
    '/collections',
    express.static(collections.dir, {
      index: false,
      dotfiles: 'deny',
      fallthrough: true,
      setHeaders: (res, filePath) => {
        // These change rarely and are large; a day is a fair trade against
        // "I replaced a photo and it still shows the old one".
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        if (res.req?.query?.download !== undefined) {
          res.setHeader('Content-Disposition', `attachment; filename="${path.basename(filePath).replace(/"/g, '')}"`);
        }
      },
    }),
  );

  // His films (the Archive's « Projection » room): video files and their stills only, read-only, ranges for seeking.
  // A missing folder serves nothing: the room shows those films as « media offline ».
  app.use('/videos', (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    if (!/^\/[a-z0-9/_.-]+\.(mp4|webm|m4v|jpg|webp)$/i.test(req.path) || req.path.includes('..')) return res.status(404).json({ error: 'not_found' });
    next();
  });
  app.use('/videos', express.static(config.videosDir, {
    index: false, dotfiles: 'deny', fallthrough: true, acceptRanges: true,
    setHeaders: (res) => { res.setHeader('Cache-Control', 'public, max-age=604800'); res.setHeader('X-Content-Type-Options', 'nosniff'); },
  }));
  // A film that is not on the server is a 404, not the site's « not found » page (found 2026-12-15: before the films
  // were uploaded, /videos/… answered with the site's HTML, which a <video> reads as a broken file).
  app.use('/videos', (req, res) => res.status(404).json({ error: 'not_found' }));

  // The cloud tower serves the whole website, tuned to itself (config.siteDir).
  // The build writes one index.html per route, so plain static serving covers
  // every page; anything else gets the site's own 404 page, which boots the
  // router and shows "not found" in the site's clothes.
  if (config.siteDir) {
    const siteCache = (res, filePath) => {
      const isAsset = filePath.split(path.sep).includes('assets');
      res.setHeader('Cache-Control', isAsset ? 'public, max-age=604800' : 'no-cache');
    };
    app.use(express.static(config.siteDir, { setHeaders: siteCache, dotfiles: 'ignore' }));
    app.use((req, res, next) => {
      if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api/')) return next();
      res.status(404).set('Cache-Control', 'no-cache').sendFile(path.join(config.siteDir, '404.html'), (err) => err && next());
    });
  }

  // Without SITE_DIR (a laptop's `npm start`, the tests) this is the tower alone: its API. Until 2026-11-25 it
  // also served the Pi-era player in public/; that player is retired (archive/pi-player-2026-11-25/), the
  // website is the one face, and its cache rule lives in siteCache above (pinned by tests/static-cache.test.js).
  if (!config.siteDir) {
    app.get('/', (req, res) => res.type('text/plain').set('Cache-Control', 'no-cache').send(
      `${config.stationName}: a Radio Tower. Its API is under /api/ (try /api/station).\n`
      + 'The website is served apart: npm run site (it reads this tower with ?tower=), or SITE_DIR=dist after npm run site:build.\n'));
  }

  app.use((req, res) => res.status(404).json({ error: 'not_found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    // A body the parser turned down (too large, not JSON) is the sender's mistake, and says so:
    // on a public write endpoint (the telegraph line) it must not read as the tower failing.
    if (err?.status >= 400 && err.status < 500) {
      return res.status(err.status).json({ error: err.type === 'entity.too.large' ? 'too_large' : 'bad_request', detail: err.message });
    }
    console.error('[error]', err);
    res.status(500).json({ error: 'internal', detail: err.message });
  });

  return app;
}

export { station, channels, listeners, state, rescan, collections, telegraph, notifier, listenAlert, audience, geo, reply, replyToLine };

// A manually-built `file://${resolved}` string does not percent-encode the
// path, but import.meta.url always does — so this comparison silently failed
// whenever the project lived under a directory with a space (or any other
// character requiring escaping) in its name, e.g. "Radio Tower". The server
// would exit(0) immediately with no output and never open the port.
// pathToFileURL() applies the same encoding import.meta.url uses, so the two
// sides compare correctly regardless of the path's contents.
const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  const app = createApp();
  const server = createServer(app);

  // Listen first, scan second. A cold scan of a large library over slow USB
  // can take minutes, and it used to gate `server.listen()` — the site was
  // simply unreachable for that whole window, indistinguishable from a
  // crashed process. Now the port opens immediately and `/api/health` /
  // `/api/station` report a `scanning` warm-up state (see routes/api.js)
  // until the first scan lands and the station has something to play.
  server.listen(config.port, config.host, () => {
    console.log(`\n  ${config.stationName} v${VERSION}`);
    console.log(`  ${config.stationTagline}`);
    console.log(`  listening on http://${config.host}:${config.port}`);
    console.log(`  music: ${config.musicDir}`);
    console.log(`  epoch: ${new Date(config.stationEpoch).toISOString()}`);
    if (station instanceof DailyStation) console.log(`  programme: daily, from ${station.rules.dayStarts} ${station.rules.timeZone} (docs/PROGRAMME.md)`);
    console.log(`  warming up — scanning the library now...\n`);
  });

  // Deliberately not awaited: the scan runs alongside a server that is already
  // accepting connections. Awaiting it here would restore exactly the bug the
  // warm-up state was built to fix.
  rescan().catch((err) => console.error('[library] initial scan failed:', err.message));

  // Only a running tower listens to the reply topic: a test that imports this module opens no stream.
  reply?.start();

  // The country table: fetched now if missing or past a month old, and looked at again each day. The sessions
  // that went quiet are closed (written) each minute.
  if (geo) {
    geo.ensure();
    setInterval(() => geo.ensure(), 86400_000).unref();
  }
  if (audience) setInterval(() => audience.sweep(), 60_000).unref();

  if (config.autoRescanMinutes > 0) {
    setInterval(() => {
      rescan().catch((err) => console.error('[library] rescan failed:', err.message));
    }, config.autoRescanMinutes * 60_000).unref();
  }

  const shutdown = (signal) => {
    console.log(`\n[${signal}] going off air...`);
    // A restart (fire, the nightly update) must not lose the sessions under way: each ends where it was last heard.
    try { audience?.flush(); } catch (err) { console.warn(`[audience] ${err.message}`); }
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

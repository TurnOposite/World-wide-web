import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { originFromEnv } from './lib/origin.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');

/** The website's public address, as `fire` knows it (deploy/fire.json) — where a notification's tap leads. */
function siteFromFire() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'deploy', 'fire.json'), 'utf8')).site || null; } catch { return null; }
}

function envInt(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : fallback;
}

export const config = {
  // Network
  port: envInt('PORT', 8080),
  host: process.env.HOST || '0.0.0.0',

  // Where the MP3s live. On the Pi this is usually an external drive,
  // e.g. /mnt/music or /media/pi/MUSIC.
  musicDir: path.resolve(process.env.MUSIC_DIR || path.join(ROOT, 'music')),

  // His films, for the Archive's « Projection » room (site/data/projection.json names them): served at /videos/,
  // with ranges, so a film seeks without downloading. Beside the music by default: /srv/radio/videos on the server.
  videosDir: path.resolve(process.env.VIDEOS_DIR || path.join(path.dirname(path.resolve(process.env.MUSIC_DIR || path.join(ROOT, 'music'))), 'videos')),

  // The University / Photos / Crates pages: a folder holding collection.json
  // and the files it lists. Missing folder = empty pages, never a crash.
  collectionsDir: path.resolve(process.env.COLLECTIONS_DIR || path.join(ROOT, 'collections')),

  // Where the scanned library cache is written.
  cacheFile: path.resolve(process.env.CACHE_FILE || path.join(ROOT, '.cache', 'library.json')),
  // Which channels to offer (server/lib/channels.js). Lives beside the music
  // by default, so the library carries its own channel list wherever it goes.
  channelsFile: path.resolve(process.env.CHANNELS_FILE || path.join(process.env.MUSIC_DIR || path.join(ROOT, 'music'), 'channels.json')),

  // The station epoch. The whole schedule is derived from this instant,
  // so the position is reproducible across restarts and across machines.
  // Changing it reshuffles history. Keep it fixed once you go live.
  stationEpoch: Date.parse(process.env.STATION_EPOCH || '2026-01-01T00:00:00Z'),

  // Silence inserted between tracks, in seconds.
  gapSeconds: Number(process.env.GAP_SECONDS ?? 0),

  // Station identity, surfaced in the UI and in /api/station.
  stationName: process.env.STATION_NAME || 'Radio Tower',
  stationTagline: process.env.STATION_TAGLINE || 'One signal. Everyone on the same second.',

  // Where the tower broadcasts from (the site's Zone map): STATION_LAT /
  // STATION_LON / STATION_PLACE, optional STATION_TZ. null = not said, and
  // the site uses its own config.json. See server/lib/origin.js.
  stationOrigin: originFromEnv(process.env),

  // How many upcoming tracks /api/station reveals.
  lookahead: envInt('LOOKAHEAD', 5),

  // Queue reordering. Unset STATION_KEY disables the write endpoints
  // entirely — this station is designed to sit on a public tunnel, so an
  // unauthenticated write surface must never be the default. Generate one
  // with: node -e "console.log(crypto.randomUUID())"
  stationKey: process.env.STATION_KEY || null,

  // Receiving music over HTTP (PUT /api/library/file) — how the library bot
  // on the laptop fills a tower in the cloud (library/bot.mjs publish). Off
  // unless ALLOW_UPLOADS=1, and even then only with the station key.
  allowUploads: process.env.ALLOW_UPLOADS === '1',

  // Serve the full website (the site/ edition, built into a folder by
  // scripts/site-build.mjs with SITE_TOWER='') instead of the API alone (the Pi-era
  // player in public/ was retired 2026-11-25). Set by deploy/cloud/install.sh on the cloud tower.
  siteDir: process.env.SITE_DIR ? path.resolve(process.env.SITE_DIR) : null,
  uploadMaxMb: envInt('UPLOAD_MAX_MB', 1024),

  // How far ahead the queue editor can see and rearrange.
  queueWindow: envInt('QUEUE_WINDOW', 12),

  // Slots starting within this many seconds are frozen. Ortis's rule: never
  // disturb the current track, and keep a minute's margin beyond it so a
  // reorder cannot land on something a listener has already begun buffering.
  queueLockSeconds: envInt('QUEUE_LOCK_SECONDS', 60),

  // A listener is considered "tuned in" if it pinged within this window (ms).
  listenerTtlMs: envInt('LISTENER_TTL_MS', 45_000),

  // Who listens, from where and when (server/lib/audience.js, Ortis 2026-12-15): one line per listening session in
  // AUDIENCE_LOG (beside the library cache; `none` = memory only), no addresses kept. AUDIENCE=0 turns it off.
  audience: process.env.AUDIENCE !== '0',
  // The clock the figures are read in (hours of the day, dates): the station's.
  audienceTimeZone: process.env.AUDIENCE_TZ || 'Europe/Paris',
  audienceLog: process.env.AUDIENCE_LOG === 'none'
    ? null
    : path.resolve(process.env.AUDIENCE_LOG || path.join(path.dirname(process.env.CACHE_FILE || path.join(ROOT, '.cache', 'library.json')), 'audience.jsonl')),
  // The country table (server/lib/geoip.js): DB-IP's free monthly table, fetched by the tower itself. GEOIP=0: no
  // countries (and no fetch).
  geoip: process.env.GEOIP !== '0',
  geoipFile: path.resolve(process.env.GEOIP_FILE || path.join(path.dirname(process.env.CACHE_FILE || path.join(ROOT, '.cache', 'library.json')), 'geoip-country-v4.csv')),

  // Per-address budget on /api (server/lib/ratelimit.js, roadmap #14): a
  // burst of RATE_BURST requests, refilled at RATE_PER_SECOND. Generous —
  // a whole classroom behind one address polls well under it — and aimed
  // only at floods. RATE_BURST=0 turns it off. Requests from this machine
  // itself (the healthcheck, the booth on the Pi) never count.
  rateBurst: envInt('RATE_BURST', 300),
  ratePerSecond: Number(process.env.RATE_PER_SECOND ?? 5),

  // The telegraph line (server/lib/telegraph.js): the one chat room, for
  // whoever is tuned in. On unless TELEGRAPH=0. The line is kept in a log
  // beside the scan cache (so a code update never touches it) unless
  // TELEGRAPH_LOG says where, or `none` for memory only.
  telegraph: process.env.TELEGRAPH !== '0',
  // The tempo of each song (library/tempo.mjs, BACKLOG W2): server/data/tempo.json unless TEMPO_FILE says where
  // (the self-test points it at its own fixtures).
  tempoFile: process.env.TEMPO_FILE ? path.resolve(process.env.TEMPO_FILE) : null,
  // The line keeps what was said, in public, for good (Ortis, 2026-12-07: « the chat log should publicly keep
  // messages forever, with the possibility that I decide to delete them … in that case they stay only in the
  // private log »). Until then it emptied every morning (2026-11-13); TELEGRAPH_RESET=05:00 brings that back.
  telegraphReset: process.env.TELEGRAPH_RESET || 'off',
  // How many messages the room holds; 0 = all of them (2026-12-07). A page is sent the newest and asks for older.
  telegraphKeep: Math.max(0, envInt('TELEGRAPH_KEEP', 0)),
  // The log is never set aside past a size any more (it was two files of 5 MB, so the oldest went for good);
  // TELEGRAPH_LOG_MAX_MB brings a cap back.
  telegraphLogMaxBytes: Math.max(0, envInt('TELEGRAPH_LOG_MAX_MB', 0)) * 1048576,
  telegraphResetZone: process.env.TELEGRAPH_RESET_TZ || 'Europe/Paris',
  // How many days the log goes back (Ortis, 2026-11-16: the station reads the whole history behind the key).
  // 0 = no limit in days (and, since 2026-12-07, no size cap either: telegraphLogMaxBytes).
  telegraphLogKeepDays: Math.max(0, envInt('TELEGRAPH_LOG_KEEP_DAYS', 0)),
  telegraphLog: process.env.TELEGRAPH_LOG === 'none'
    ? null
    : path.resolve(process.env.TELEGRAPH_LOG || path.join(path.dirname(process.env.CACHE_FILE || path.join(ROOT, '.cache', 'library.json')), 'telegraph.jsonl')),

  // Notifications for the line (server/lib/notify.js; docs/NOTIFICATIONS.md).
  // A — the station's own phone: an ntfy topic's address. Unset = nothing is sent. The topic's name is a
  //     secret (whoever knows it can read what is sent there): it lives in the tower's environment only.
  telegraphNotifyUrl: process.env.TELEGRAPH_NOTIFY_URL || null,
  // B — listeners who ask (« Tell me when someone writes »): Web Push. On with the line unless TELEGRAPH_PUSH=0.
  //     Subscriptions, and the server's key pair unless VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY give one, are kept
  //     beside the line's log; with TELEGRAPH_LOG=none there is nowhere to keep them, and push is off.
  telegraphPush: process.env.TELEGRAPH_PUSH !== '0',
  telegraphPushFile: process.env.TELEGRAPH_PUSH_FILE ? path.resolve(process.env.TELEGRAPH_PUSH_FILE) : null,
  vapidKeys: process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
    ? { publicKey: process.env.VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY }
    : null,
  // Extra origins a subscription may point at, comma-separated: the self-test's stand-in for a push service.
  // Never set on a real tower — the built-in list (Google, Mozilla, Apple, Microsoft) is the protection.
  telegraphPushAllow: (process.env.TELEGRAPH_PUSH_ALLOW || '').split(',').map((s) => s.trim()).filter(Boolean),
  // At most one notification per this many seconds, each way; what arrives meanwhile goes out together.
  telegraphNotifyGapSeconds: Math.max(0, envInt('TELEGRAPH_NOTIFY_GAP_SECONDS', 60)),
  // « Someone tuned in » (server/lib/notify.js ListenAlert): the same ntfy topic is told when a device that is not
  // the station's own starts playing. On whenever TELEGRAPH_NOTIFY_URL is set, unless LISTEN_NOTIFY=0. The same
  // device is told of once per LISTEN_NOTIFY_COOLDOWN_MINUTES; the gap above holds for these too.
  listenNotify: process.env.LISTEN_NOTIFY !== '0',
  // Replies from the phone (server/lib/reply.js): a second ntfy topic, read by the tower; what is published there
  // goes on the line as the station's. Unset = off. Its name is a secret like the first one's, and must differ from it.
  telegraphReplyUrl: process.env.TELEGRAPH_REPLY_URL || null,
  // The name a reply goes out under when the station has said nothing on the line yet.
  telegraphReplyName: process.env.TELEGRAPH_REPLY_NAME || 'The station',
  listenNotifyCooldownMinutes: Math.max(0, envInt('LISTEN_NOTIFY_COOLDOWN_MINUTES', 30)),
  // The website's own address: where a tap on a notification leads, and who the tower says it is to a push service.
  publicSite: process.env.PUBLIC_SITE || siteFromFire(),

  // Rescan the library automatically every N minutes. 0 disables.
  autoRescanMinutes: envInt('AUTO_RESCAN_MINUTES', 30),

  audioExtensions: ['.mp3', '.m4a', '.aac', '.ogg', '.oga', '.opus', '.flac', '.wav', '.webm'],
};

export default config;

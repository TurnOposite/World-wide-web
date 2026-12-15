import express from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { publicTrack } from '../lib/schedule.js';
import { stationPayload, schedulePayload, repertoirePayload, queuePayload, checkReorder } from '../lib/payloads.js';
import { resolveTrackPath } from '../lib/library.js';
import { sendAudio } from '../lib/stream.js';
import { RateLimiter } from '../lib/ratelimit.js';
import { LIMITS as TELEGRAPH_LIMITS, historyCsv } from '../lib/telegraph.js';
import { toCsv } from '../lib/audience.js';
import { ATTRIBUTION } from '../lib/geoip.js';
import { downloadable, fileNameFor, writeZip } from '../lib/downloads.js';

/**
 * Stream a request body into `file`, at most `max` bytes. Resolves with the
 * byte count once the file is complete *and closed*. Any failure — too large
 * (code 'too_large'), the client gone ('aborted'), a write error — closes the
 * file first and removes it second, then rejects.
 *
 * That order is the point. The handler this replaced removed the file from
 * an 'aborted' listener while the write stream could still be opening it —
 * a race that can bring the file back into the library — and answered an
 * oversized body only through a write-after-destroy error, which depends on
 * the Node version (tests/upload.test.js: green on Windows, red on CI's
 * Linux). Waiting for 'close' holds on every platform.
 */
function receiveBody(req, file, max) {
  return new Promise((resolve, reject) => {
    const out = fs.createWriteStream(file);
    let received = 0;
    let failure = null;
    const fail = (err, code) => {
      if (failure) return;
      failure = Object.assign(err, { code });
      req.unpipe(out);
      out.destroy(); // 'close' follows, wherever the open had got to
    };
    out.on('close', () => {
      if (!failure && out.writableFinished) return resolve(received);
      fsp.rm(file, { force: true }).catch(() => {}).then(() => reject(failure || Object.assign(new Error('the file closed early'), { code: 'write_failed' })));
    });
    out.on('error', (err) => fail(err, 'write_failed'));
    req.on('error', (err) => fail(err, 'aborted'));
    req.on('close', () => { if (!req.complete) fail(new Error('the client went away'), 'aborted'); });
    req.on('data', (chunk) => {
      received += chunk.length;
      if (received > max) fail(new Error(`more than ${max} bytes`), 'too_large');
    });
    req.pipe(out);
  });
}

/**
 * @param {object} ctx
 * @param {import('../lib/schedule.js').Station} ctx.station
 * @param {import('../lib/listeners.js').Listeners} ctx.listeners
 * @param {object} ctx.config
 * @param {object} ctx.state  mutable server state (lastScan, startedAt, ...)
 * @param {Function} ctx.rescan
 */
export function apiRouter(ctx) {
  const { station, listeners, config, state, collections, channels = null, telegraph = null, notifier = null, listenAlert = null, audience = null, geo = null } = ctx;

  /**
   * Which clock a request is asking about. No `channel` — the tower's
   * original single programme, exactly as before channels existed (the
   * Pi's own page and the dj/ booth rely on that). An unknown one — the
   * default channel, reported back in the body so the client can see it.
   * See server/lib/channels.js.
   */
  const pick = (slug) => {
    if (!channels || slug === undefined || slug === null || slug === '') return { st: station, extra: {} };
    const resolved = channels.resolve(String(slug));
    const st = resolved ? channels.get(resolved) : null;
    if (!st) return { st: station, extra: {} };
    const label = channels.list().find((c) => c.slug === resolved)?.label ?? null;
    return { st, extra: { channel: resolved, channelLabel: label } };
  };
  const router = express.Router();
  const keyFailures = new RateLimiter({ capacity: 20, refillPerSec: 1 / 30, maxKeys: 5000, now: ctx.now });

  // --- collections -----------------------------------------------------------
  // The manifest behind /library.html, /photos.html and /crates.html. Read-only
  // and public by design: everything it lists was put there to be seen.
  router.get('/collections', async (req, res, next) => {
    try {
      if (!collections) return res.json({ ok: false, reason: 'collections disabled' });
      res.set('Cache-Control', 'no-cache');
      res.json(await collections.load());
    } catch (err) {
      next(err);
    }
  });

  // --- clock ---------------------------------------------------------------
  // The player calls this a few times at startup to measure round-trip time
  // and correct for a listener whose device clock is wrong. Without it, a
  // phone that is 20s off would join 20s out of sync.
  router.get('/time', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ t: Date.now() });
  });

  router.get('/health', (req, res) => {
    const onAir = station.at(Date.now());
    // The first scan hasn't landed yet: `scanning` is distinct from
    // `no_tracks` (a scan finished and genuinely found nothing) so an
    // operator — or the player — can tell "still warming up" from "empty
    // library, go add some MP3s". Once the first scan lands, lastScanAt is
    // set forever after, so this branch only ever fires during startup.
    const warmingUp = state.scanning && state.lastScanAt === null;
    const status = warmingUp ? 'scanning' : station.isEmpty ? 'no_tracks' : 'on_air';
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: status === 'on_air',
      status,
      uptimeSeconds: Math.round(process.uptime()),
      tracks: station.tracks.length,
      cycleSeconds: Math.round(station.cycleSeconds),
      revision: station.revision,
      nowPlayingId: onAir?.track?.id ?? null,
      listeners: listeners.count(),
      lastScanAt: state.lastScanAt,
      // No musicDir here since 2026-11-17: a path on the tower's disk is not the room's to read (tests/routes.test.js).
      // It is in /api/status, behind the key.
      version: state.version,
      // The commit this code is (null outside a git checkout): what `npm run status` compares with GitHub and Vercel.
      commit: state.commit ?? null,
      node: process.version,
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
    });
  });

  // --- the station ---------------------------------------------------------
  router.get('/channels', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!channels) return res.json({ default: null, channels: [] });
    res.json({ default: channels.defaultSlug, channels: channels.list() });
  });

  router.get('/station', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const now = Date.now();

    if (req.query.listener) listeners.ping(String(req.query.listener));
    const { st, extra } = pick(req.query.channel);
    // « Someone tuned in »: `device` is this browser's lasting id (the listener id is one tab's), `playing=1` while
    // the audio plays, `own=1` on the station's own devices. Never in the answer's way. The notification says the
    // stream they are on and the song on it now (2026-12-15).
    if (listenAlert && req.query.device) {
      try {
        const on = req.query.playing === '1' ? st.at(now) : null;
        const artist = on?.track.artist && on.track.artist !== 'Unknown artist' ? ` — ${on.track.artist}` : '';
        listenAlert.seen(String(req.query.device), {
          playing: req.query.playing === '1', own: req.query.own === '1', ua: req.get('user-agent'), country: geo?.country(req.ip) ?? null,
          stream: extra.channelLabel || 'Everything', song: on ? `${on.track.title}${artist}` : null,
        });
      } catch (err) { console.warn(`[notify] ${err.message}`); }
    }
    // Who listens, from where and when (lib/audience.js): the address is looked up for its country and not kept.
    if (audience && req.query.device) {
      try {
        audience.seen({ device: String(req.query.device), playing: req.query.playing === '1', own: req.query.own === '1', ua: req.get('user-agent'), ip: req.ip, stream: req.query.channel || null });
      } catch (err) { console.warn(`[audience] ${err.message}`); }
    }

    // The body is built in lib/payloads.js so the static site's in-browser
    // station (site/js/engine/cloud.js) serves the identical shape.
    res.json(stationPayload(st, {
      now,
      config,
      listeners: listeners.count(),
      warmingUp: state.scanning && state.lastScanAt === null,
      // The broadcast origin (STATION_LAT/LON/PLACE) — the site's Zone map
      // prefers it over its own config.json. Absent when unset, never guessed.
      extra: config.stationOrigin ? { origin: config.stationOrigin, ...extra } : extra,
    }));
  });

  router.get('/schedule', (req, res) => {
    res.set('Cache-Control', 'no-store');
    // Span limits (48h max, 2h default) live with the body in lib/payloads.js.
    const body = schedulePayload(pick(req.query.channel).st, { now: Date.now(), from: req.query.from, to: req.query.to });
    if (body.error) return res.status(body.status).json({ error: body.error });
    res.json(body);
  });

  // Ondes' repertoire (2026-12-07): every song, its tempo, and when it airs over the next days on this channel. A
  // week is ≈ 2,800 slots and the days are memoised by the programme, so it is cheap — but it is the same for every
  // listener on a channel for a minute, so it is kept that long (and dropped when the library changes).
  const repertoire = new Map();
  router.get('/repertoire', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { st, extra } = pick(req.query.channel);
    const now = Date.now();
    const key = `${extra.channel ?? ''}|${req.query.days ?? ''}|${st.revision}|${Math.floor(now / 60_000)}`;
    let body = repertoire.get(key);
    if (!body) {
      body = repertoirePayload(st, { now, days: req.query.days, tracks: station.tracks });
      if (repertoire.size > 16) repertoire.clear();
      repertoire.set(key, body);
    }
    res.json(body);
  });

  // Which tracks may be downloaded (server/lib/downloads.js): the manifest's music.downloads.allow, nothing by default.
  async function downloadRules() {
    if (!collections) return [];
    try {
      return (await collections.load())?.music?.downloads || [];
    } catch {
      return [];
    }
  }

  router.get('/library', async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const limit = Math.min(500, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
    const offset = Math.max(0, Number.parseInt(req.query.offset, 10) || 0);

    let items = station.tracks;
    if (q) {
      items = items.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          (t.album || '').toLowerCase().includes(q),
      );
    }
    const rules = await downloadRules();
    res.json({
      total: items.length,
      offset,
      limit,
      // `dl: true` on the tracks the Crates may offer as a download.
      items: items.slice(offset, offset + limit).map((t) => (downloadable(rules, t) ? { ...publicTrack(t), dl: true } : publicTrack(t))),
    });
  });

  // --- audio ---------------------------------------------------------------
  router.get('/track/:id/stream', async (req, res) => {
    const track = station.get(req.params.id);
    if (!track) return res.status(404).json({ error: 'unknown_track' });
    let abs;
    try {
      abs = resolveTrackPath(track, config.musicDir);
    } catch (err) {
      return res.status(410).json({ error: 'file_gone', detail: err.message });
    }
    await sendAudio(req, res, abs);
  });

  // --- downloads (server/lib/downloads.js) ------------------------------------
  // One track, or an album as one zip — only what the manifest's allow list names. A refusal says so plainly, so the
  // page can keep the button away rather than offer a download that does not come.
  router.get('/track/:id/download', async (req, res) => {
    const track = station.get(req.params.id);
    if (!track) return res.status(404).json({ error: 'unknown_track' });
    if (!downloadable(await downloadRules(), track)) return res.status(403).json({ error: 'not_downloadable' });
    let abs;
    try {
      abs = resolveTrackPath(track, config.musicDir);
    } catch (err) {
      return res.status(410).json({ error: 'file_gone', detail: err.message });
    }
    res.attachment(fileNameFor(track, path.extname(abs).slice(1) || 'mp3'));
    await sendAudio(req, res, abs, { cacheSeconds: 0 });
  });

  router.get('/album/download', async (req, res) => {
    const ids = [...new Set(String(req.query.ids || '').split(',').map((s) => s.trim()).filter(Boolean))].slice(0, 200);
    const tracks = ids.map((id) => station.get(id));
    if (!ids.length || tracks.some((t) => !t)) return res.status(404).json({ error: 'unknown_track' });
    const rules = await downloadRules();
    if (tracks.some((t) => !downloadable(rules, t))) return res.status(403).json({ error: 'not_downloadable' });
    let files;
    try {
      files = tracks.map((t) => {
        const abs = resolveTrackPath(t, config.musicDir);
        return { abs, name: fileNameFor(t, path.extname(abs).slice(1) || 'mp3') };
      });
    } catch (err) {
      return res.status(410).json({ error: 'file_gone', detail: err.message });
    }
    const albums = [...new Set(tracks.map((t) => t.album).filter(Boolean))];
    const artists = [...new Set(tracks.map((t) => t.artist).filter(Boolean))];
    const title = fileNameFor({ id: 'album', title: albums.length === 1 ? albums[0] : 'tracks', artist: artists.length === 1 ? artists[0] : '' }, 'zip');
    try {
      await writeZip(res, files, {
        onLength: (n) => {
          res.status(200);
          res.set('Content-Type', 'application/zip');
          res.set('Content-Length', String(n));
          res.set('Cache-Control', 'no-store');
          res.attachment(title);
        },
      });
    } catch (err) {
      if (!res.headersSent) res.status(500).json({ error: 'zip_failed', detail: err.message });
      else res.destroy(err);
    }
  });

  router.get('/track/:id/art', async (req, res) => {
    const track = station.get(req.params.id);
    if (!track || !track.hasArt) return res.status(404).end();
    try {
      const abs = resolveTrackPath(track, config.musicDir);
      const { parseFile } = await import('music-metadata');
      const meta = await parseFile(abs, { skipCovers: false });
      const pic = meta.common?.picture?.[0];
      if (!pic) return res.status(404).end();
      res.set('Content-Type', pic.format || 'image/jpeg');
      res.set('Cache-Control', 'public, max-age=86400');
      res.send(Buffer.from(pic.data));
    } catch {
      res.status(404).end();
    }
  });

  // --- the queue -----------------------------------------------------------
  // Reordering is the one place a human gets to overrule the station clock,
  // so it is fenced on three sides:
  //
  //   1. It is a permutation only (enforced in Station.setQueueOrder), so the
  //      programme's total duration cannot change.
  //   2. It requires STATION_KEY. With no key configured the endpoint is
  //      disabled outright rather than open — this station is meant to sit on
  //      a public Cloudflare tunnel, and "off by default" is the only safe
  //      posture for a write endpoint on a public URL.
  //   3. It cannot touch the track on air, nor anything starting within
  //      QUEUE_LOCK_SECONDS. Ortis's rule: never interfere with what is
  //      playing, and leave a minute's margin so a reorder can't land on a
  //      track a listener has already begun buffering.

  /** Constant-time compare so the key can't be recovered by timing the endpoint. */
  function keyMatches(provided) {
    const expected = config.stationKey;
    if (!expected) return false;
    const a = Buffer.from(String(provided ?? ''));
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
  }

  function requireKey(req, res, opts = {}) {
    const {
      disabledError = 'queue_editing_disabled',
      disabledDetail = 'Set STATION_KEY in the environment to enable queue reordering.',
    } = opts;
    if (!config.stationKey) {
      res.status(503).json({ error: disabledError, detail: disabledDetail });
      return false;
    }
    // Guessing the key is the one attack worth budgeting tightly: twenty
    // wrong keys from an address, then one more every half minute. A right
    // key costs nothing, so the DJ is never locked out by their own use.
    const who = req.ip || req.socket?.remoteAddress;
    if (!keyFailures.allows(who)) {
      res.set('Retry-After', '30');
      res.status(429).json({ error: 'too_many_bad_keys', retryAfter: 30 });
      return false;
    }
    const provided = req.get('x-station-key') || req.query.key;
    if (!keyMatches(provided)) {
      keyFailures.take(who);
      res.status(401).json({ error: 'bad_key' });
      return false;
    }
    return true;
  }

  // Is this the station key? The website's booth asks before it opens the music desk (Ortis,
  // 2026-11-01: the queue shows « only when the key is inserted correctly »). Changes nothing; a wrong
  // key costs from the same budget as a wrong key on a write, so it is no cheaper way to guess.
  router.post('/key', express.json(), (req, res) => {
    if (!requireKey(req, res)) return;
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true });
  });

  router.get('/queue', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const { st, extra } = pick(req.query.channel);
    res.json(queuePayload(st, { now: Date.now(), config, editable: Boolean(config.stationKey), extra }));
  });

  router.post('/queue/reorder', express.json({ limit: '32kb' }), (req, res) => {
    if (!requireKey(req, res)) return;
    const { st: station } = pick(req.body?.channel ?? req.query.channel);

    const verdict = checkReorder(station, { now: Date.now(), lockSeconds: config.queueLockSeconds, body: req.body });
    if (!verdict.ok) {
      const { status, ok, ...rest } = verdict;
      return res.status(status).json(rest);
    }

    // Composed with the override in force, never touching what is on air
    // (Station.planQueueOrder; tests/queue-compose.test.js).
    const { cycleIndex, startWithin, ids } = req.body;
    const now = Date.now();
    const plan = station.planQueueOrder({ cycleIndex, startWithin, ids }, { now, lockMs: config.queueLockSeconds * 1000 });
    if (!plan.ok) {
      const detail = plan.error === 'earlier_reorder_on_air'
        ? `An earlier reorder is still playing out; try again after ${new Date(plan.until).toISOString()}.`
        : plan.error === 'other_reorder_waiting'
          ? `An earlier reorder is still waiting to play (until ${new Date(plan.until).toISOString()}). POST /api/queue/clear drops it; or try again after it has played.`
          : 'Refetch /api/queue and try again.';
      return res.status(409).json({ ok: false, error: plan.error, until: plan.until ?? null, detail });
    }
    const result = station.applyQueueOverride(plan.override);
    if (!result.ok) {
      return res.status(409).json({ ...result, detail: 'Refetch /api/queue and try again.' });
    }

    res.json({
      ok: true,
      slots: station.upcoming(Date.now(), config.lookahead),
    });
  });

  router.post('/queue/clear', express.json(), (req, res) => {
    if (!requireKey(req, res)) return;
    const { st: station } = pick(req.body?.channel ?? req.query.channel);
    // What is on air, or inside the fence, keeps its place and plays out.
    const now = Date.now();
    const plan = station.planClearQueueOrder({ now, lockMs: config.queueLockSeconds * 1000 });
    station.applyQueueOverride(plan.override);
    res.json({ ok: true, cleared: plan.changed, full: plan.full, until: plan.until, slots: station.upcoming(now, config.lookahead) });
  });

  // --- the telegraph line ---------------------------------------------------
  // The one chat room (server/lib/telegraph.js). Reading is open, like the
  // rest of the station. Writing needs no key — it is what the room is for —
  // so the fences are in the line itself: plain short text, no links, a
  // budget per address. Sent with the station key, a message is marked as
  // the station's own; taking one off the line always needs the key.
  router.get('/telegraph', (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!telegraph) return res.json({ ok: false, enabled: false, messages: [], removed: [] });
    const since = Number(req.query.since);
    const before = Number(req.query.before);
    // ?before=<id>: what was said before that message (the room keeps everything since 2026-12-07).
    if (req.query.before !== undefined && Number.isFinite(before)) return res.json({ ok: true, enabled: true, ...telegraph.older(before) });
    res.json({
      ok: true,
      enabled: true,
      now: Date.now(),
      limits: { text: TELEGRAPH_LIMITS.text, name: TELEGRAPH_LIMITS.name },
      ...telegraph.since(Number.isFinite(since) ? since : 0),
    });
  });

  router.post('/telegraph', express.json({ limit: '4kb' }), (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!telegraph) return res.status(503).json({ error: 'telegraph_off', detail: 'The telegraph line is switched off on this tower.' });
    // A key that comes along is checked like any other (and a wrong one costs from the same budget):
    // « is this message the station's » must not become a cheaper way to guess the key.
    let host = false;
    if (req.get('x-station-key')) {
      if (!requireKey(req, res)) return;
      host = true;
    }
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    // What was on air when it was said, for the station's log only: the sender's stream if they named it, else the tower's own.
    const air = pick(b.channel).st.at(Date.now())?.track;
    const out = telegraph.post({ name: b.name, icon: b.icon, text: b.text, stream: b.stream, who: req.ip || req.socket?.remoteAddress, host, on: air ? { id: air.id, title: air.title } : null });
    if (!out.ok) {
      const { status, ok, ...rest } = out;
      if (rest.retryAfter) res.set('Retry-After', String(rest.retryAfter));
      return res.status(status).json(rest);
    }
    res.status(201).json(out);
    // After the answer, and never in its way: tell the station's phone, and the listeners who asked.
    try { notifier?.message(out.message, { from: typeof b.push === 'string' ? b.push : null }); } catch (err) { console.warn(`[notify] ${err.message}`); }
  });

  // « Notify this device » (Ortis, 2026-11-16, then 2026-11-17: « the notifications should only be accessible to
  // me »): a browser holding the station key hands over its push subscription. The store's own fences stay: only a
  // real push service's address is accepted (server/lib/webpush.js allowedEndpoint), a ceiling on how many are
  // kept, a small budget per address. Taking one back needs no key: it only ever removes.
  const pushGate = (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!telegraph || !notifier?.push) { res.status(503).json({ error: 'push_off', detail: 'Notifications are switched off on this tower.' }); return false; }
    return true;
  };
  router.post('/telegraph/subscribe', express.json({ limit: '4kb' }), (req, res) => {
    if (!pushGate(req, res)) return;
    if (!requireKey(req, res, { disabledError: 'push_off', disabledDetail: 'Set STATION_KEY: notifications are the station\'s.' })) return;
    const budget = notifier.subscribeBudget.take(req.ip || req.socket?.remoteAddress);
    if (!budget.ok) {
      res.set('Retry-After', String(budget.retryAfter));
      return res.status(429).json({ error: 'slow_down', retryAfter: budget.retryAfter });
    }
    const b = req.body && typeof req.body === 'object' ? req.body : {};
    const out = notifier.push.add({ endpoint: b.endpoint, keys: b.keys });
    if (!out.ok) {
      const { status, ok, ...rest } = out;
      return res.status(status).json(rest);
    }
    res.status(201).json({ ok: true });
  });
  router.post('/telegraph/unsubscribe', express.json({ limit: '4kb' }), (req, res) => {
    if (!pushGate(req, res)) return;
    // The same answer whether or not it was known: this is not a way to ask who is subscribed.
    notifier.push.remove(req.body?.endpoint);
    res.json({ ok: true });
  });

  router.post('/telegraph/remove', express.json({ limit: '1kb' }), (req, res) => {
    if (!telegraph) return res.status(503).json({ error: 'telegraph_off', detail: 'The telegraph line is switched off on this tower.' });
    if (!requireKey(req, res, { disabledError: 'telegraph_moderation_disabled', disabledDetail: 'Set STATION_KEY to take messages off the line.' })) return;
    const out = telegraph.remove(Number(req.body?.id), { mute: req.body?.mute === true });
    if (!out.ok) {
      const { status, ok, ...rest } = out;
      return res.status(status).json(rest);
    }
    res.json(out);
  });

  // The station's view of the line (Ortis, 2026-11-16): everything the log holds — on the line, taken off, or gone
  // when the room emptied — with the track on air and a per-day sender tag; a message can be put back, a silenced
  // sender given the line again. All of it behind the station key: none of this is the room's to read.
  const lineGate = (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!telegraph) { res.status(503).json({ error: 'telegraph_off', detail: 'The telegraph line is switched off on this tower.' }); return false; }
    return requireKey(req, res, { disabledError: 'telegraph_moderation_disabled', disabledDetail: 'Set STATION_KEY to read the line\'s log.' });
  };
  /** A time from the address bar: milliseconds, or a date (YYYY-MM-DD, or anything Date reads); else the fallback. */
  const when = (v, fallback) => {
    if (v === undefined || v === '') return fallback;
    const n = Number(v);
    const t = Number.isFinite(n) ? n : Date.parse(String(v));
    return Number.isFinite(t) ? t : fallback;
  };
  router.get('/telegraph/log', async (req, res, next) => {
    if (!lineGate(req, res)) return;
    try {
      const csv = req.query.format === 'csv';
      const out = await telegraph.history({
        from: when(req.query.from, -Infinity),
        to: when(req.query.to, Infinity),
        q: String(req.query.q ?? '').slice(0, 100),
        name: String(req.query.name ?? '').slice(0, 100),
        // An export is the whole answer, not a page of it.
        limit: csv ? 500 : req.query.limit,
        offset: csv ? 0 : req.query.offset,
      });
      // With Web Push on, the public half of the tower's push key: what the Booth needs to « notify this device ».
      if (!csv) return res.json({ ok: true, now: Date.now(), ...out, push: notifier?.push ? { key: notifier.push.publicKey, devices: notifier.push.size } : null });
      const entries = [...out.entries];
      for (let offset = 500; offset < out.total && offset < 100_000; offset += 500) {
        entries.push(...(await telegraph.history({ from: when(req.query.from, -Infinity), to: when(req.query.to, Infinity), q: String(req.query.q ?? '').slice(0, 100), name: String(req.query.name ?? '').slice(0, 100), limit: 500, offset })).entries);
      }
      res.set('Content-Type', 'text/csv; charset=utf-8');
      res.set('Content-Disposition', `attachment; filename="telegraph-line-${new Date().toISOString().slice(0, 10)}.csv"`);
      res.send(historyCsv(entries));
    } catch (err) { next(err); }
  });

  router.post('/telegraph/restore', express.json({ limit: '1kb' }), async (req, res, next) => {
    if (!lineGate(req, res)) return;
    try {
      const out = await telegraph.restore(Number(req.body?.id));
      if (!out.ok) {
        const { status, ok, ...rest } = out;
        return res.status(status).json(rest);
      }
      res.json(out);
    } catch (err) { next(err); }
  });

  router.post('/telegraph/unmute', express.json({ limit: '1kb' }), (req, res) => {
    if (!lineGate(req, res)) return;
    const out = telegraph.unmute(req.body?.tag);
    if (!out.ok) {
      const { status, ok, ...rest } = out;
      return res.status(status).json(rest);
    }
    res.json(out);
  });

  // --- the station's own status --------------------------------------------
  // What the Booth's « Status » side shows (Ortis reads it on his phone): the commit on air, how long it has
  // been up, who is listening, the line, the notifications, when the day turns. Behind the key: none of it is
  // secret one by one — most is in /api/health — but together it is the operator's view, not a listener's.
  router.get('/status', (req, res) => {
    if (!requireKey(req, res, { disabledError: 'status_disabled', disabledDetail: 'Set STATION_KEY to read the station\'s status.' })) return;
    const now = Date.now();
    const onAir = station.at(now);
    const day = telegraph?.dayStart ? telegraph.dayStart(now) : null;
    res.set('Cache-Control', 'no-store');
    res.json({
      ok: true,
      now,
      commit: state.commit ?? null,
      repo: state.repo ?? null,
      version: state.version,
      node: process.version,
      startedAt: state.startedAt,
      uptimeSeconds: Math.round(process.uptime()),
      memoryMb: Math.round(process.memoryUsage().rss / 1048576),
      status: state.scanning && state.lastScanAt === null ? 'scanning' : station.isEmpty ? 'no_tracks' : 'on_air',
      tracks: station.tracks.length,
      lastScanAt: state.lastScanAt,
      musicDir: config.musicDir,
      listeners: listeners.count(),
      onAir: onAir?.track ? { id: onAir.track.id, title: onAir.track.title, artist: onAir.track.artist } : null,
      line: telegraph
        ? {
          today: telegraph.since(0, 100_000).messages.length,
          silenced: telegraph.muted().length,
          keepDays: telegraph.logKeepDays,
          dayStarted: day,
          // A day is 23 to 25 hours long: 26 hours on is always inside the next one.
          nextReset: day === null ? null : telegraph.dayStart(day + 26 * 3600_000),
        }
        : null,
      notifications: { ortis: Boolean(notifier?.ntfy), listeners: notifier?.push ? notifier.push.size : null, tunedIn: Boolean(listenAlert?.enabled), replies: Boolean(notifier?.replyUrl) },
    });
  });

  // --- who listens ---------------------------------------------------------
  // The station's figures (Booth « Listeners », `npm run audience`): sessions, listeners, hours, by country, by hour
  // of the day (Paris), by device and stream, day by day, and who is on now. Behind the key, like the status.
  // ?days=1|7|30|365|all (default 7), ?own=1 counts the station's own devices too.
  router.get('/audience', (req, res) => {
    if (!requireKey(req, res, { disabledError: 'audience_disabled', disabledDetail: 'Set STATION_KEY to read who listens.' })) return;
    res.set('Cache-Control', 'no-store');
    if (!audience) return res.status(404).json({ error: 'audience_off', detail: 'AUDIENCE=0 on this tower.' });
    const raw = String(req.query.days ?? '7');
    const days = raw === 'all' ? 'all' : Math.min(3660, Math.max(1, Number.parseInt(raw, 10) || 7));
    res.json({
      ok: true,
      ...audience.stats({ days, includeOwn: req.query.own === '1', timeZone: config.audienceTimeZone || 'Europe/Paris' }),
      countriesFrom: geo ? { ...ATTRIBUTION, ready: geo.ready, month: geo.month } : null,
    });
  });

  // The log itself, every session, for a spreadsheet (?format=csv) or as JSON lines.
  router.get('/audience/log', (req, res) => {
    if (!requireKey(req, res, { disabledError: 'audience_disabled', disabledDetail: 'Set STATION_KEY to read who listens.' })) return;
    res.set('Cache-Control', 'no-store');
    if (!audience) return res.status(404).json({ error: 'audience_off' });
    const rows = audience.sessions();
    if (req.query.format === 'csv') {
      res.set('Content-Disposition', 'attachment; filename="radio-tower-listeners.csv"');
      return res.type('text/csv').send(toCsv(rows));
    }
    res.json({ ok: true, sessions: rows });
  });

  // --- operations ----------------------------------------------------------
  // On a station meant to sit on a public URL, an unauthenticated on-demand
  // filesystem walk is a standing invitation to force slow USB reads at will
  // (roadmap #6). Same STATION_KEY, same fail-closed posture as the queue
  // write endpoints above: unset disables the endpoint entirely (503) rather
  // than leaving it open, since AUTO_RESCAN_MINUTES already covers the
  // ordinary "did the library change" case without anyone needing to poke it.
  router.post('/rescan', express.json(), async (req, res) => {
    if (!requireKey(req, res, {
      disabledError: 'rescan_disabled',
      disabledDetail: 'Set STATION_KEY in the environment to enable POST /api/rescan.',
    })) return;
    if (state.scanning) return res.status(409).json({ error: 'scan_in_progress' });
    try {
      const result = await ctx.rescan();
      res.json({ ok: true, tracks: result.tracks.length, skipped: result.skipped.length });
    } catch (err) {
      res.status(500).json({ error: 'scan_failed', detail: err.message });
    }
  });

  // --- the library, from the laptop ---------------------------------------
  // The library bot sends new music here (library/bot.mjs publish): it asks
  // what the tower holds, then PUTs only the difference. Two locks: uploads
  // must be switched on (ALLOW_UPLOADS=1) and the station key must match.
  // A path is accepted only inside MUSIC_DIR, only for audio or the two
  // library files, and lands under a temporary name first, so a cut
  // connection never leaves half a song on air.
  const UPLOAD_NAMES = new Set(['playlists.json', 'channels.json']);
  const uploadGate = (req, res) => {
    if (!config.allowUploads) {
      res.status(503).json({ error: 'uploads_disabled', detail: 'Set ALLOW_UPLOADS=1 (and STATION_KEY) to let the library bot send music here.' });
      return false;
    }
    return requireKey(req, res, { disabledError: 'uploads_disabled', disabledDetail: 'Set STATION_KEY to enable uploads.' });
  };
  const safeLibraryPath = (rel) => {
    const clean = String(rel || '').replaceAll('\\', '/').replace(/^\/+/, '');
    if (!clean || clean.split('/').some((p) => p === '..' || p === '' || p.startsWith('.'))) return null;
    const ext = path.extname(clean).toLowerCase();
    if (!config.audioExtensions.includes(ext) && !(UPLOAD_NAMES.has(clean))) return null;
    const abs = path.resolve(config.musicDir, clean);
    if (!abs.startsWith(path.resolve(config.musicDir) + path.sep)) return null;
    return { clean, abs };
  };

  router.get('/library/manifest', async (req, res) => {
    if (!uploadGate(req, res)) return;
    const out = [];
    const walkAll = async (dir) => {
      let entries;
      try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        if (e.name.startsWith('.')) continue;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) await walkAll(full);
        else if (e.isFile()) {
          const st = await fsp.stat(full).catch(() => null);
          if (st) out.push({ path: path.relative(config.musicDir, full).split(path.sep).join('/'), size: st.size });
        }
      }
    };
    await walkAll(config.musicDir);
    res.set('Cache-Control', 'no-store');
    res.json({ files: out });
  });

  router.put('/library/file', async (req, res) => {
    if (!uploadGate(req, res)) return;
    const target = safeLibraryPath(req.query.path);
    if (!target) return res.status(400).json({ error: 'bad_path', detail: 'Audio files or playlists.json / channels.json, inside the library.' });
    const max = config.uploadMaxMb * 1048576;
    const declared = Number(req.query.size || req.get('content-length') || 0);
    if (declared > max) return res.status(413).json({ error: 'too_large', detail: `Limit is ${config.uploadMaxMb} MB (UPLOAD_MAX_MB).` });
    await fsp.mkdir(path.dirname(target.abs), { recursive: true });
    const tmp = `${target.abs}.upload-${process.pid}-${Date.now()}`;
    let received;
    try {
      received = await receiveBody(req, tmp, max);
    } catch (err) {
      if (err.code === 'aborted' || res.headersSent) return; // nobody left to answer
      if (err.code === 'too_large') {
        // Answer, and stop reading what was never going to be kept.
        res.set('Connection', 'close');
        return res.status(413).json({ error: 'too_large', detail: `Limit is ${config.uploadMaxMb} MB (UPLOAD_MAX_MB).` });
      }
      return res.status(500).json({ error: 'write_failed', detail: err.message });
    }
    if (Number(req.query.size) && received !== Number(req.query.size)) {
      await fsp.rm(tmp, { force: true });
      return res.status(400).json({ error: 'incomplete', detail: `got ${received} of ${req.query.size} bytes` });
    }
    try {
      await fsp.rename(tmp, target.abs);
      res.json({ ok: true, path: target.clean, size: received });
    } catch (err) {
      await fsp.rm(tmp, { force: true });
      res.status(500).json({ error: 'write_failed', detail: err.message });
    }
  });

  return router;
}

export default apiRouter;

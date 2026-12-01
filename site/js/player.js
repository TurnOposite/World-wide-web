/**
 * The radio: join late, stay in step, roll over on the clock.
 *
 * This is public/app.js's player with the page taken out of it, so it can
 * outlive page changes: the router swaps <main>, this keeps the one <audio>
 * element and keeps playing. What it does is unchanged (docs/ARCHITECTURE.md
 * "Joining, and staying joined"):
 *
 *   - the station says *what* is on air and *when it started*;
 *   - we seek to (now − startsAt) and play;
 *   - once a second we compare and hard-seek past 2 s of drift;
 *   - rollover is driven by the clock, never by `ended`.
 *
 * Two things are new. A cloud track can have several sources; if one will not
 * load we try the next, and if none will we say so and come back at the next
 * track — we never "skip ahead", because skipping would put this listener on a
 * different second from everyone else. And the Media Session gets the track,
 * so a phone's lock screen shows what the tower is playing.
 */

const DRIFT_TOLERANCE = 2.0;
/**
 * The start of a song (Ortis, 2026-12-01: « the beginning of every song is not played — it starts 2 or 3 seconds
 * in »). The switch used to wait for the next one-second tick, then for the tower to answer, then for the new file's
 * first bytes (1–2.5 s from the tower), and then seek to where the clock had got to by then: the opening seconds
 * were skipped every time. Now the next file's head is fetched into the browser's cache WARM_AHEAD seconds before
 * (a load from there takes ~40 ms, measured), the switch happens on a timer at the boundary itself, and a switch that
 * lands under TOP_GRACE seconds late plays from the top — within the drift tolerance, which is what it is for.
 */
const WARM_AHEAD = 20;
const TOP_GRACE = 1.5;

/**
 * May this browser's music go through Web Audio (for the visualiser)?
 *
 * Not on a phone or a tablet. Audio routed through an AudioContext is the
 * page's sound, not a media player's: when the screen locks, the system may
 * suspend the context, and the <audio> element goes on "playing" into a
 * silent graph — the music stops in the listener's pocket. Until 2026-11-27
 * iOS 16.4+ was let through on the strength of `navigator.audioSession.type =
 * 'playback'` (still set in tuneIn()); a listener's phone stopped on lock all
 * the same, and a created MediaElementSource can never be undone, so there is
 * no taking it back once the screen is off. A phone therefore plays straight
 * from the <audio> element, untouched, and the visuals idle. Music first:
 * .claude/skills/tower-mobile-check, hazard 3.
 */
export function webAudioIsSafe(nav = globalThis.navigator) {
  if (!nav) return true;
  const ua = nav.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
  const android = /Android/i.test(ua);
  const mobile = Boolean(nav.userAgentData?.mobile) || /Mobi/i.test(ua);
  return !(ios || android || mobile);
}

import { artistOf } from './ui/util.js';

export class Player extends EventTarget {
  /**
   * @param {object} client  from engine/transport.js connect()
   * @param {HTMLAudioElement} audio
   * @param {object} [o]
   * @param {import('./viz/stage.js').Stage} [o.stage]
   */
  constructor(client, audio, { stage = null } = {}) {
    super();
    this.client = client;
    this.audio = audio;
    this.stage = stage;
    this.data = null;         // last /api/station body
    this.playing = false;
    this.drift = null;
    this.status = 'ready';
    this.statusTone = '';
    this._sourceIndex = 0;
    this._sources = [];
    this._unavailableUntil = 0;
    this._refreshing = null;
    this._timers = [];
    this._failStreak = 0;     // tracks in a row that no source would play
    this._edge = 0;           // timer for the next track's first second
    this._warm = null;        // a silent <audio>, never played, that fetches the next file's head into the cache
    this._warmedFor = '';

    try {
      const v = Number(localStorage.getItem('radiotower.volume'));
      audio.volume = Number.isFinite(v) && v > 0 && v <= 1 ? v : 0.8;
    } catch { audio.volume = 0.8; }

    audio.addEventListener('waiting', () => this.playing && this._status('buffering…'));
    audio.addEventListener('playing', () => { this._failStreak = 0; this._status('on air'); });
    audio.addEventListener('error', () => this._onError());
    // `ended` is a hint, not the clock: a stalled buffer fires it late.
    audio.addEventListener('ended', () => this._rollover());

    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.playing) this.refresh().then(() => this.join());
    });

    client.on?.('control', () => this.refresh());
    // A new channel is a new programme: the audio follows it at once, to that
    // channel's track and second (refresh() → join when the track differs).
    client.on?.('channel', () => this.refresh());
    this._setupMediaSession();
  }

  get onAir() { return this.data?.onAir ?? null; }
  get station() { return this.data?.station ?? null; }
  now() { return this.client.now(); }

  /** Seconds into the on-air track, according to the tower. */
  livePosition() {
    const t = this.onAir;
    return t ? (this.now() - t.startsAt) / 1000 : null;
  }

  _status(text, tone = '') {
    this.status = text;
    this.statusTone = tone;
    this.dispatchEvent(new CustomEvent('status', { detail: { text, tone } }));
  }

  async refresh() {
    if (this._refreshing) return this._refreshing;
    this._refreshing = (async () => {
      try {
        const data = await this.client.get('/api/station');
        // An answer about a track we have already left — asked just before the boundary and come back after the
        // switch (_toNext), or from a tower whose clock is a hair behind this one's — is not news: no going back.
        if (data.onAir && this.onAir && data.onAir.endsAt <= this.onAir.startsAt) return;
        const changed = data.onAir?.id !== this.onAir?.id || data.onAir?.startsAt !== this.onAir?.startsAt;
        const hadTrack = Boolean(this.onAir);
        this.data = data;
        if (changed) {
          this._onTrackChange();
          // Whoever noticed the change — the clock at a boundary, a DJ's
          // control document, a tab coming back — the audio follows it here,
          // once. (Only the rollover used to, so a change seen first by
          // another refresh left the old file playing, or silence.)
          if (this.playing && hadTrack) this.join({ force: true });
        }
        this.dispatchEvent(new CustomEvent('station', { detail: data }));
        if (!this.playing && this.status.startsWith('lost')) this._status('ready');
      } catch (err) {
        this._status('lost the tower — retrying', 'bad');
      } finally {
        this._refreshing = null;
      }
    })();
    return this._refreshing;
  }

  _onTrackChange() {
    const t = this.onAir;
    if (!t) return;
    clearTimeout(this._edge);
    this._edge = 0;
    this.stage?.setTrack(t);
    this._sources = this._sourcesOf(t);
    this._sourceIndex = 0;
    this._unavailableUntil = 0;
    this._updateMediaSession();
    this.dispatchEvent(new CustomEvent('track', { detail: t }));
  }

  /** Where a track's file is: the cloud's copies, or the tower's stream address. */
  _sourcesOf(t) {
    const list = this.client.mode === 'cloud' ? this.client.sourcesFor(t.id) : [];
    if (list.length) return list;
    // /api/station gives the address for the track on air only; the next one's is the same with its id
    // (server/lib/payloads.js, `/api/track/<id>/stream`).
    const url = t.streamUrl || this.onAir?.streamUrl?.replace(/\/track\/[^/]+\/stream$/, `/track/${encodeURIComponent(t.id)}/stream`);
    return url ? [new URL(url, this.client.origin || location.href).href] : [];
  }

  /** The slot after the one on air, when the tower has said what it is and it follows on directly. */
  _nextSlot() {
    const t = this.onAir;
    const u = this.data?.upcoming?.[0];
    if (!t || !u?.id || !Number.isFinite(u.startsAt) || !Number.isFinite(u.endsAt)) return null;
    return u.startsAt >= t.endsAt && u.startsAt - t.endsAt < 5000 ? u : null;
  }

  /** Near the end of a track: warm the next file, then arm the switch for its first second. */
  _armNext() {
    const u = this._nextSlot();
    if (!this.playing || !u) return;
    const left = u.startsAt - this.now();
    const key = `${u.id}@${u.startsAt}`;
    if (left < WARM_AHEAD * 1000 && this._warmedFor !== key) {
      this._warmedFor = key;
      const src = this._sourcesOf(u)[0];
      if (src) {
        // never played, never heard: it only makes the browser fetch the head of the file now. Same CORS mode as
        // the real element, or the cache keeps the two requests apart.
        const a = this._warm || (this._warm = new Audio());
        a.preload = 'metadata';
        a.muted = true;
        a.crossOrigin = this.audio.crossOrigin;
        a.src = src;
      }
    }
    if (left < 5000 && !this._edge) {
      this._edge = setTimeout(() => { this._edge = 0; this._toNext(u); }, Math.max(0, left));
    }
  }

  /**
   * The boundary, on time. The programme is a function of time, so the slot the tower named as next is what it will
   * name as on air: switch now, then ask (refresh) — if a DJ moved something meanwhile, refresh() follows the tower.
   */
  _toNext(u) {
    const n = this._nextSlot();
    if (!this.playing || !n || n.id !== u.id || n.startsAt !== u.startsAt) { this.refresh(); return; }
    const now = this.now();
    this.data = {
      ...this.data,
      onAir: { ...n, offset: Math.max(0, (now - n.startsAt) / 1000), remaining: Math.max(0, Math.round((n.endsAt - now) / 1000)), streamUrl: this._sourcesOf(n)[0] },
      upcoming: this.data.upcoming.slice(1),
    };
    this._onTrackChange();
    this.join({ force: true, top: true });
    this.dispatchEvent(new CustomEvent('station', { detail: this.data }));
    this.refresh();
  }

  start() {
    this.refresh();
    this._timers.push(setInterval(() => this._tick(), 1000));
    // A server has news (listeners, library changes); a cloud station only
    // needs recomputing at boundaries, but a cheap refresh keeps "up next"
    // honest if the DJ moved something.
    this._timers.push(setInterval(() => this.refresh(), this.client.mode === 'cloud' ? 10_000 : 15_000));
  }

  _tick() {
    const t = this.onAir;
    if (!t) return;
    const pos = this.livePosition();
    const dur = t.duration;
    this.dispatchEvent(new CustomEvent('tick', { detail: { pos, dur, pct: Math.max(0, Math.min(1, pos / dur)) } }));
    this._armNext();

    // The end: the armed switch takes it (_toNext); without one (the next slot unknown), ask the tower.
    if (pos >= dur - 0.25) {
      if (!this._edge) this._rollover();
      return;
    }
    if (!this.playing || this.audio.paused || this.audio.readyState < 2) return;
    const drift = this.audio.currentTime - pos;
    this.drift = drift;
    this.dispatchEvent(new CustomEvent('drift', { detail: drift }));
    if (Math.abs(drift) > DRIFT_TOLERANCE) {
      this.audio.currentTime = Math.max(0, pos);
      this._status(`re-synced (${drift > 0 ? 'ahead' : 'behind'} ${Math.abs(drift).toFixed(1)}s)`);
    }
  }

  /**
   * The clock says this track is (about to be) over: ask what is on now, and
   * switch only if it really changed. Re-loading the same track 0.2 s before
   * its end — what an unconditional re-join does on the first tick — is a
   * wasted download and an audible blip; a file slightly shorter than its
   * listed duration would otherwise loop `ended` → reload → `ended`.
   */
  _rollover() {
    // refresh() switches the audio itself when the programme really moved.
    return this.refresh();
  }

  /** Point the audio at the on-air track and seek to where the tower is. */
  join({ force = false, top = false } = {}) {
    const t = this.onAir;
    if (!t || !this._sources.length) return;
    if (this.now() < this._unavailableUntil) return;
    const want = this._sources[this._sourceIndex];
    const pos = this.livePosition();
    // (the boundary's timer may fire a few milliseconds before the clock reads the new track's start)
    if (pos == null || pos < (top ? -1 : 0)) return;
    const seek = () => {
      const p = this.livePosition() ?? 0;
      const max = (this.audio.duration || 1e9) - 0.15;
      // A song switched to at its boundary starts at its first note when the file came in under TOP_GRACE late.
      const at = top && p < TOP_GRACE ? 0 : p;
      try { this.audio.currentTime = Math.max(0, Math.min(at, max)); } catch { /* not seekable yet */ }
      if (this.playing) this._play();
    };
    if (force || this.audio.src !== want) {
      this.audio.src = want;
      this.audio.addEventListener('loadedmetadata', seek, { once: true });
      this.audio.load();
    } else {
      seek();
    }
  }

  _onError() {
    if (!this.playing || !this.onAir) return;
    if (this._sourceIndex < this._sources.length - 1) {
      this._sourceIndex++;
      this._status('trying another copy of this track…');
      this.join({ force: true });
      return;
    }
    // Nothing plays it. Stay on the clock: silence until the next track.
    this._unavailableUntil = this.onAir.endsAt;
    this._failStreak++;
    if (this._failStreak >= 2) {
      // Not one bad file: the place the music lives is not answering (on the
      // cloud edition, most likely the Wix plan's monthly bandwidth).
      let host = '';
      try { host = new URL(this._sources[0]).host; } catch { /* relative */ }
      console.warn(`[radio-tower] ${this._failStreak} tracks in a row would not load${host ? ` from ${host}` : ''}. If that is Wix, check the media bandwidth (docs/GO-LIVE.md, "Bandwidth").`);
      this._status('the music is not reachable right now — the station keeps time; try again later', 'bad');
    } else {
      this._status('this track will not load here — back on air at the next one', 'bad');
    }
    this.dispatchEvent(new CustomEvent('unavailable', { detail: this.onAir }));
  }

  /**
   * Tune in. Called from a click: the AudioContext and the first play() must
   * start inside the gesture or iOS keeps them suspended for good
   * (.claude/skills/tower-mobile-check), so nothing awaits before them.
   */
  tuneIn() {
    if (this.playing) return;
    this.playing = true;
    // The tower hears it on the next poll (« someone tuned in », server/lib/notify.js); asked for now, after the
    // play() below — nothing may be awaited before it on a phone.
    this.client.listening = true;
    queueMicrotask(() => this.refresh());
    // Music, not a UI sound: plays with the silent switch on, keeps playing
    // when the screen locks (Safari 16.4+; ignored everywhere else).
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* read-only on some builds */ }
    if (webAudioIsSafe()) this.stage?.attach(this.audio);
    this.stage?.resume();
    this.stage?.setPlaying(true);
    const want = this._sources[this._sourceIndex];
    if (want && this.audio.src !== want) {
      this.audio.src = want;
      this.audio.addEventListener('loadedmetadata', () => this._seekLive(), { once: true });
    } else {
      this._seekLive();
    }
    this._play('your browser blocked playback — press Tune in again');
    this._status('on air');
    this.dispatchEvent(new CustomEvent('playing', { detail: true }));
    if (navigator.mediaSession) navigator.mediaSession.playbackState = 'playing';
    // Skew may have moved since boot; the drift check acts on the new value.
    this.client.syncClock?.();
  }

  /**
   * Every play() goes through here. Only a tap may start sound on a phone: a
   * re-join after the screen was locked, or after a long time in another app,
   * can be refused. Then the honest state is "not playing" and the Tune in
   * button, never a spinner that waits for nothing (tower-mobile-check,
   * hazard 1).
   */
  _play(refusedText = 'tap Tune in to land back where the tower is') {
    const p = this.audio.play();
    p?.catch?.((e) => {
      // AbortError = a newer load replaced this one (a rollover mid-click);
      // NotSupportedError = this copy will not load, which the 'error' event
      // answers by trying the next source. Only a refusal needs the listener.
      if (e?.name !== 'NotAllowedError' || !this.playing) return;
      this.playing = false;
      this.client.listening = false;
      this.stage?.setPlaying(false);
      this._status(refusedText, 'bad');
      this.dispatchEvent(new CustomEvent('playing', { detail: false }));
      if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused';
    });
    return p;
  }

  _seekLive() {
    const p = this.livePosition() ?? 0;
    const max = (this.audio.duration || 1e9) - 0.15;
    try { this.audio.currentTime = Math.max(0, Math.min(p, max)); } catch { /* not seekable yet */ }
  }

  mute() {
    if (!this.playing) return;
    this.playing = false;
    this.client.listening = false;
    clearTimeout(this._edge);
    this._edge = 0;
    this.audio.pause();
    this.stage?.setPlaying(false);
    this._status('the tower kept broadcasting — tune back in to land where it is now');
    this.dispatchEvent(new CustomEvent('playing', { detail: false }));
    if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused';
  }

  toggle() { this.playing ? this.mute() : this.tuneIn(); }

  async resync() {
    await this.client.syncClock?.();
    await this.refresh();
    this.join({ force: true });
    this._status('re-synced');
  }

  setVolume(v) {
    this.audio.volume = Math.max(0, Math.min(1, v));
    try { localStorage.setItem('radiotower.volume', String(this.audio.volume)); } catch { /* ignore */ }
  }

  /* ------------------------------------------------------ media session -- */

  _setupMediaSession() {
    const ms = navigator.mediaSession;
    if (!ms) return;
    try {
      ms.setActionHandler('play', () => this.tuneIn());
      ms.setActionHandler('pause', () => this.mute());
      ms.setActionHandler('stop', () => this.mute());
      // A radio has no seek, no previous, no next: leave them unset so the
      // lock screen does not offer buttons that would do nothing.
      for (const a of ['seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack']) {
        try { ms.setActionHandler(a, null); } catch { /* unsupported action */ }
      }
    } catch { /* older browsers */ }
  }

  _updateMediaSession() {
    const ms = navigator.mediaSession;
    const t = this.onAir;
    if (!ms || !t || !globalThis.MediaMetadata) return;
    try {
      ms.metadata = new MediaMetadata({
        title: t.title,
        artist: artistOf(t),
        album: `${this.station?.name || 'Radio Tower'} — live`,
        artwork: t.artUrl ? [{ src: t.artUrl, sizes: '512x512' }] : [],
      });
    } catch { /* ignore */ }
  }
}

export function fmt(sec) {
  if (!Number.isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
